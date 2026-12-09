import type { ResearchProject } from "./research-group";

export interface ShareableTeachingMethod {
  title: string;
  procedure: string;
  genre: string;
  limits: string;
  citation: string;
}
export type MethodDisposition = "approve" | "return" | "defer";
export interface MethodSelection {
  id: string;
  version: number;
  decision: MethodDisposition;
}
export interface TeachingMethodCandidate {
  id: string;
  version: number;
  method: ShareableTeachingMethod;
  origin: { artifactId: string; reviewId: string; sha256: string; start: number; end: number };
  decisions: { decision: MethodDisposition; at: string }[];
}
export interface PublishedTeachingMethod extends ShareableTeachingMethod {
  id: string;
  version: number;
}

export function decodeShareableMethod(value: unknown): ShareableTeachingMethod {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw Error("方法条目无效。");
  const input = value as Record<string, unknown>;
  const keys = ["title", "procedure", "genre", "limits", "citation"] as const;
  if (Object.keys(input).some((key) => !(keys as readonly string[]).includes(key)))
    throw Error("只可共享方法内容与出处。");
  function field(name: (typeof keys)[number]) {
    const text = input[name];
    if (typeof text !== "string" || !text.trim() || text.length > 3000)
      throw Error("方法条目缺少标题、做法、适用体裁、局限或出处。");
    return text.trim();
  }
  return {
    title: field("title"),
    procedure: field("procedure"),
    genre: field("genre"),
    limits: field("limits"),
    citation: field("citation"),
  };
}
export function decodeMethodSelection(raw: unknown): MethodSelection {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw Error("方法收录决定无效。");
  const r = raw as Record<string, unknown>;
  if (
    Object.keys(r).some((k) => !["id", "version", "decision"].includes(k)) ||
    typeof r.id !== "string" ||
    !/^[a-f0-9]{40}$/.test(r.id) ||
    typeof r.version !== "number" ||
    !Number.isSafeInteger(r.version) ||
    r.version < 1 ||
    (r.decision !== "approve" && r.decision !== "return" && r.decision !== "defer")
  )
    throw Error("方法版本或决定无效。");
  return { id: r.id, version: r.version, decision: r.decision };
}
export function decodePublishedTeachingMethod(raw: unknown): PublishedTeachingMethod {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw Error("已收录方法版本无效。");
  const { id, version, ...fields } = raw as Record<string, unknown>;
  const selected = decodeMethodSelection({ id, version, decision: "approve" });
  return { id: selected.id, version: selected.version, ...decodeShareableMethod(fields) };
}
export function publishedTeachingMethods(
  projects: readonly ResearchProject[],
): PublishedTeachingMethod[] {
  return projects.flatMap((p) =>
    (p.methodCandidates ?? [])
      .filter((c) => c.decisions.at(-1)?.decision === "approve")
      .map((c) => ({ id: c.id, version: c.version, ...decodeShareableMethod(c.method) })),
  );
}
export function searchTeachingMethods(
  entries: PublishedTeachingMethod[],
  query: string,
): PublishedTeachingMethod[] {
  const latest = new Map<string, PublishedTeachingMethod>();
  for (const entry of entries)
    if ((latest.get(entry.id)?.version ?? 0) < entry.version) latest.set(entry.id, entry);
  const terms = query.toLowerCase().trim().split(/\s+/u);
  return [...latest.values()]
    .filter((m) =>
      terms.every((term) =>
        [m.title, m.procedure, m.genre, m.limits, m.citation].some((v) =>
          v.toLowerCase().includes(term),
        ),
      ),
    )
    .slice(0, 50);
}
