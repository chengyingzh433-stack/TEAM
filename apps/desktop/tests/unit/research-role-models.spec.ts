import { test, expect } from "@playwright/test";
import {
  researchStages,
  RESEARCH_ROLES,
  decodeResearchAction,
  type ResearchModel,
  type ResearchConfig,
} from "../../contracts/research-group";
import { roleModelTemplate } from "../../contracts/research-role-models";
import { ResearchRepository } from "../../electron/research-group/repository";
import { ResearchCoordinator, type ResearchHost } from "../../electron/research-group/coordinator";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("legacy defaults compact losslessly and only genuine role exceptions survive restart", async () => {
  const root = await mkdtemp(join(tmpdir(), "team-role-models-"));
  try {
    const base: ResearchModel = { provider: "fixture", modelId: "sol", thinkingLevel: "high" };
    const config: ResearchConfig = {
      knowledgeDir: root,
      stages: researchStages().map((stage) => ({
        ...stage,
        models: { mentor: base, lead: base, reviewer: base, librarian: base },
      })),
    };
    config.stages![1]!.models.reviewer = { ...base, modelId: "astra" };
    config.stages![3]!.models.lead = { ...base, thinkingLevel: "low" };
    delete config.stages![2]!.models.librarian;
    const repository = new ResearchRepository(root);
    await repository.save({ version: 1, config, projects: [] });
    const host: ResearchHost = {
      changed: () => {},
      createMember: async () => {
        throw Error("unexpected member");
      },
      deliver: async () => {},
      cancel: async () => {},
    };
    const coordinator = new ResearchCoordinator(repository, host);
    await coordinator.load();
    const state = await repository.load();
    expect(state.m3?.defaultModels).toEqual(state.config.models);
    expect(researchStages(state.config)).toEqual(researchStages(config));
    expect(state.config.stages![1]!.models.reviewer?.modelId).toBe("astra");
    expect(state.config.stages![3]!.models.lead?.thinkingLevel).toBe("low");
    expect(state.config.models?.librarian).toBeUndefined();
    expect(state.config.stages?.every((s) => !s.models.mentor)).toBe(true);
    expect(roleModelTemplate(state.config)).toEqual(state.config);
    const before = await readFile(join(root, "research-groups.json"), "utf8");
    await coordinator.load();
    expect(await readFile(join(root, "research-groups.json"), "utf8")).toBe(before);
    await coordinator.configure({
      ...state.config,
      knowledgeDir: "",
      models: { mentor: { ...base, modelId: "next" } },
    });
    const updated = await repository.load();
    expect(updated.m3?.defaultModels?.mentor?.modelId).toBe("next");
    expect(decodeResearchAction({ kind: "configure", config: updated.config })).toMatchObject({
      config: { roleModelDefaults: true },
    });
    for (const role of RESEARCH_ROLES)
      expect(researchStages(state.config)[1]?.models[role]).toEqual(
        config.stages![1]!.models[role],
      );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
