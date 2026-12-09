import { useState } from "react";
import type {
  ResearchProject,
  ResearchGroupAction,
  ResearchGroupsState,
} from "../../../../contracts/research-group";
import { acceptedTeachingDraft } from "../../../../contracts/teaching-inquiry";
import { FUSION_STAGE_IDS } from "../../../../contracts/research-method";
import {
  publishedTeachingMethods,
  searchTeachingMethods,
  type ShareableTeachingMethod,
} from "../../../../contracts/teaching-method-library";

const labels: Record<keyof ShareableTeachingMethod, string> = {
  title: "方法名称",
  procedure: "操作步骤",
  genre: "适用体裁",
  limits: "适用条件与局限",
  citation: "可共享的出处与位置",
};
function MethodText({ method }: { method: ShareableTeachingMethod }) {
  return (
    <dl>
      {(Object.keys(labels) as (keyof ShareableTeachingMethod)[]).map((k) => (
        <div key={k}>
          <dt>{labels[k]}</dt>
          <dd>{method[k]}</dd>
        </div>
      ))}
    </dl>
  );
}
export function TeachingMethodLibraryPanel({
  project: p,
  state,
  busy,
  act,
}: {
  project: ResearchProject;
  state: ResearchGroupsState;
  busy: boolean;
  act: (a: ResearchGroupAction) => Promise<void>;
}) {
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const [nominating, setNominating] = useState(false);
  const drafts = FUSION_STAGE_IDS.flatMap((s) => acceptedTeachingDraft(p, s) ?? []);
  const entries = searchTeachingMethods(publishedTeachingMethods(state.projects), query);
  const candidates = p.methodCandidates ?? [];
  return (
    <details className="research-group-records">
      <summary>方法收录与共用方法库</summary>
      {state.methodCatalogWarning && <p role="alert">{state.methodCatalogWarning}</p>}
      {candidates.map((c) => {
        const last = c.decisions.at(-1)?.decision;
        return (
          <details key={c.id + c.version}>
            <summary>
              {c.method.title} · 第{c.version}版 ·{" "}
              {last === "approve"
                ? "已收录"
                : last === "return"
                  ? "已退回"
                  : last === "defer"
                    ? "已暂缓"
                    : "待决定"}
            </summary>
            <MethodText method={c.method} />
            <p>
              来源稿件 · {c.origin.artifactId.slice(0, 8)} · 字符 {c.origin.start}–{c.origin.end}
            </p>
            {last !== "approve" && (
              <div className="research-group-actions">
                {(["approve", "return", "defer"] as const).map((decision) => (
                  <button
                    type="button"
                    key={decision}
                    disabled={busy || last === decision}
                    onClick={() => {
                      setError("");
                      void act({
                        kind: "decide-teaching-method",
                        target: p.root,
                        input: { id: c.id, version: c.version, decision },
                      }).catch((e) => setError(String(e)));
                    }}
                  >
                    {{ approve: "收录此版本", return: "退回", defer: "暂缓" }[decision]}
                  </button>
                ))}
              </div>
            )}
          </details>
        );
      })}
      {drafts.length > 0 && (
        <button type="button" onClick={() => setNominating(!nominating)}>
          从获审成果提炼方法
        </button>
      )}
      {nominating && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            const field = (key: string) => String(data.get(key) ?? "").trim();
            const method = {
              title: field("title"),
              procedure: field("procedure"),
              genre: field("genre"),
              limits: field("limits"),
              citation: field("citation"),
            };
            setError("");
            void act({
              kind: "nominate-teaching-method",
              target: p.root,
              input: { artifactId: field("artifactId"), key: "", anchor: field("anchor"), method },
            })
              .then(() => setNominating(false))
              .catch((e) => setError(String(e)));
          }}
        >
          <label>
            来源成果
            <select name="artifactId">
              {drafts.map((d) => (
                <option value={d.id} key={d.id}>
                  {p.stages?.find((s) => s.id === d.stage)?.title ?? d.stage} · {d.id.slice(0, 8)}
                </option>
              ))}
            </select>
          </label>
          <label>
            来源稿中的连续原句
            <textarea name="anchor" required maxLength={2000} />
          </label>
          {(Object.keys(labels) as (keyof ShareableTeachingMethod)[]).map((k) => (
            <label key={k}>
              {labels[k]}
              <textarea name={k} required maxLength={3000} />
            </label>
          ))}
          <button type="submit" disabled={busy}>
            保存为本课题候选
          </button>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
      <label>
        检索已收录方法
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} />
      </label>
      {entries.length ? (
        entries.map((m) => (
          <details key={m.id}>
            <summary>
              {m.title} · 第{m.version}版
            </summary>
            <MethodText method={m} />
          </details>
        ))
      ) : (
        <p>{query ? "没有匹配的已收录方法。" : "本机尚无已收录方法。"}</p>
      )}
    </details>
  );
}
