import {
  RESEARCH_ROLES,
  researchStages,
  type ResearchConfig,
  type ResearchModel,
  type ResearchStage,
} from "./research-group";

export type RoleModels = ResearchStage["models"];

export function sameResearchModel(a?: ResearchModel, b?: ResearchModel): boolean {
  return (
    a?.provider === b?.provider &&
    a?.modelId === b?.modelId &&
    a?.thinkingLevel === b?.thinkingLevel
  );
}

export function stageExceptions(stages: ResearchStage[], defaults: RoleModels): ResearchStage[] {
  return stages.map((stage) => {
    const models = { ...stage.models };
    for (const role of RESEARCH_ROLES)
      if (sameResearchModel(models[role], defaults[role])) delete models[role];
    return { ...stage, models };
  });
}

// Lift a role only when every stage has an explicit choice. An empty choice in an
// older workflow must keep inheriting its session. Ties retain the first stage's choice.
export function compactStageModels(stages: ResearchStage[]) {
  const defaults: RoleModels = {};
  for (const role of RESEARCH_ROLES) {
    if (!stages.length || stages.some((s) => !s.models[role])) continue;
    const counts: { model: ResearchModel; count: number }[] = [];
    for (const stage of stages) {
      const model = stage.models[role]!;
      const entry = counts.find((e) => sameResearchModel(e.model, model));
      if (entry) entry.count++;
      else counts.push({ model, count: 1 });
    }
    defaults[role] = counts.reduce((best, entry) =>
      entry.count > best.count ? entry : best,
    ).model;
  }
  return { models: defaults, stages: stageExceptions(stages, defaults) };
}

export function roleModelTemplate(config: ResearchConfig): ResearchConfig {
  if (config.roleModelDefaults || !config.stages?.length)
    return { ...config, roleModelDefaults: true };
  const compacted = compactStageModels(researchStages(config));
  const savedIds = new Set(config.stages.map((stage) => stage.id));
  // Some older two-stage templates relied on the review fallback for later stages.
  // Keep their short layout unless an omitted stage actually needs an exception.
  const stages = compacted.stages.some(
    (stage) => !savedIds.has(stage.id) && Object.keys(stage.models).length,
  )
    ? compacted.stages
    : compacted.stages.filter((stage) => savedIds.has(stage.id));
  return { ...config, ...compacted, stages, roleModelDefaults: true };
}
