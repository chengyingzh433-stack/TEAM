import {
  DEFAULT_LANCER_MODULES,
  decodeLancerModule,
  includeCyzPaperModule,
  includeResearchGroupModule,
  type LancerModule,
} from "../../contracts/lancer-modules";
import { isRetiredLancerZone } from "../../contracts/lancer-zones";

import { decodeLancerWorkflow } from "../../contracts/lancer-workflows";
import { CYZ_PAPER_MODULE_ID } from "../../contracts/cyz-paper-workflow";
import {
  snapshotSharedResearchMethod,
  type SharedResearchMethodSnapshot,
} from "../../contracts/shared-research-method";
import { join } from "node:path";
import { readJsonWithBackup, writeFileAtomicQueued } from "../persistence/atomic-file-write";
import {
  DEFAULT_LANCER_ASSISTANTS,
  type LancerAction,
  type LancerAssistantsState,
} from "../../contracts/lancer-assistants";

function decode(value: unknown): LancerAssistantsState {
  const s = value as LancerAssistantsState;
  if (!s || s.version !== 1) throw new Error("Invalid saved workflow settings");
  if (s.workflows) {
    if (typeof s.workflows !== "object" || Array.isArray(s.workflows))
      throw new Error("Invalid workflows");
    for (const workflow of Object.values(s.workflows)) decodeLancerWorkflow(workflow);
  }
  let modules: LancerModule[] | undefined;
  if (s.modules !== undefined) {
    if (!Array.isArray(s.modules) || s.modules.length > 100) throw new Error("Invalid modules");
    modules = [];
    const ids = new Set<string>();
    for (const module of s.modules) {
      const decoded = decodeLancerModule(module);
      if (ids.has(decoded.id)) throw new Error("Duplicate module");
      ids.add(decoded.id);
      modules.push(decoded);
    }
  }
  // Read old configurations without rewriting them on startup. The next ordinary
  // save uses the existing atomic writer and retains the previous bytes as backup.
  const state: LancerAssistantsState = { version: 1, workflows: s.workflows };
  return modules
    ? {
        ...state,
        modules: includeResearchGroupModule(
          includeCyzPaperModule(modules.filter((module) => !isRetiredLancerZone(module.id))),
        ),
      }
    : state;
}

/** Module definitions and per-conversation workflows share one queued settings file. */
export class LancerAssistantStore {
  private state: LancerAssistantsState = structuredClone(DEFAULT_LANCER_ASSISTANTS);
  private queue: Promise<void> = Promise.resolve();
  private readonly path: string;
  constructor(userDataDir: string) {
    this.path = join(userDataDir, "assistants.json");
  }
  async load(): Promise<LancerAssistantsState> {
    const result = await readJsonWithBackup(this.path);
    if (result.corrupted && !result.recovered)
      throw new Error("Saved assistants could not be read; original file retained");
    if (result.value !== undefined) this.state = decode(result.value);
    return this.snapshot();
  }
  snapshot(): LancerAssistantsState {
    return structuredClone(this.state);
  }
  async inheritWorkflow(
    target: { workspaceId: string; sessionId: string },
    moduleId?: string,
    method?: SharedResearchMethodSnapshot,
  ): Promise<LancerAssistantsState> {
    if (this.state.workflows?.[`${target.workspaceId}:${target.sessionId}`]) return this.snapshot();
    const workflow = (this.state.modules ?? DEFAULT_LANCER_MODULES).find(
      (m) => m.id === moduleId && !m.deleted,
    )?.workflow;
    if (workflow)
      return this.change({
        kind: "save-workflow",
        target,
        workflow:
          moduleId === CYZ_PAPER_MODULE_ID
            ? { ...workflow, method: snapshotSharedResearchMethod(method ?? workflow.method) }
            : workflow,
      });
    return this.snapshot();
  }
  change(
    action: Extract<
      LancerAction,
      {
        kind: "save-workflow" | "save-module" | "delete-module";
      }
    >,
  ): Promise<LancerAssistantsState> {
    const work = this.queue.then(async () => {
      const next = structuredClone(this.state);
      let modules = [...(next.modules ?? DEFAULT_LANCER_MODULES)];
      const workflows = { ...next.workflows };
      if (action.kind === "save-module") {
        const module = decodeLancerModule(action.module);
        if (isRetiredLancerZone(module.id)) throw new Error("该内置模块已移除，请创建自定义模块。");
        if (modules.some((m) => !m.deleted && m.id !== module.id && m.label === module.label))
          throw new Error("已有同名模块。");
        modules = modules.some((m) => m.id === module.id)
          ? modules.map((m) => (m.id === module.id ? module : m))
          : [...modules, module];
      } else if (action.kind === "delete-module") {
        if (!modules.some((m) => m.id === action.id)) throw new Error("模块已不存在。");
        modules = modules.map((m) => (m.id === action.id ? { ...m, deleted: true } : m));
      } else if (action.kind === "save-workflow") {
        workflows[`${action.target.workspaceId}:${action.target.sessionId}`] = decodeLancerWorkflow(
          action.workflow,
        );
      }
      const saved = decode({ version: 1, workflows, modules });
      await writeFileAtomicQueued(this.path, JSON.stringify(saved, null, 2) + "\n", decode);
      this.state = saved;
    });
    this.queue = work.catch(() => undefined);
    return work.then(() => this.snapshot());
  }
}
