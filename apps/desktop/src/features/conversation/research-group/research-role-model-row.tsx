import {
  RESEARCH_ROLE_LABELS,
  RESEARCH_THINKING_LEVELS,
  type ResearchModel,
  type ResearchRole,
} from "../../../../contracts/research-group";
import { RESEARCH_MODEL_GUIDANCE } from "../../../../contracts/research-model-recommendations";
import type { buildModelOptions } from "../composer-commands";

export function ResearchRoleModelRow({
  role,
  prefix,
  value,
  inherited,
  inheritLabel,
  options,
  onChange,
}: {
  role: ResearchRole;
  prefix: string;
  value?: ResearchModel;
  inherited?: ResearchModel;
  inheritLabel: string;
  options: ReturnType<typeof buildModelOptions>;
  onChange: (model?: ResearchModel) => void;
}) {
  const key = (model: ResearchModel) =>
    JSON.stringify({ provider: model.provider, modelId: model.modelId });
  const effective = value ?? inherited;
  const name = prefix + RESEARCH_ROLE_LABELS[role];
  return (
    <div className="research-stage-editor__member" key={role}>
      <div>
        <b>{RESEARCH_ROLE_LABELS[role]}</b>
        <small>{RESEARCH_MODEL_GUIDANCE[role]}</small>
      </div>
      <label>
        模型
        <select
          aria-label={name + "模型"}
          value={value ? key(value) : ""}
          onChange={(e) => {
            const selected = options.find(
              (o) => key({ provider: o.providerId, modelId: o.modelId }) === e.target.value,
            );
            onChange(
              selected
                ? {
                    provider: selected.providerId,
                    modelId: selected.modelId,
                    thinkingLevel: effective?.thinkingLevel,
                  }
                : undefined,
            );
          }}
        >
          <option value="">
            {inheritLabel}
            {inherited ? " · " + inherited.modelId : ""}
          </option>
          {value &&
            !options.some(
              (o) => o.providerId === value.provider && o.modelId === value.modelId,
            ) && (
              <option value={key(value)}>
                {value.provider}/{value.modelId}（当前不可用）
              </option>
            )}
          {options.map((o) => (
            <option value={key({ provider: o.providerId, modelId: o.modelId })} key={o.value}>
              {o.label} · {o.providerId}
            </option>
          ))}
        </select>
      </label>
      <label>
        思考强度
        <select
          aria-label={name + "思考强度"}
          value={effective?.thinkingLevel ?? ""}
          disabled={!effective}
          onChange={(e) => {
            const level = RESEARCH_THINKING_LEVELS.find((x) => x === e.target.value);
            if (effective) onChange({ ...effective, thinkingLevel: level });
          }}
        >
          <option value="">沿用会话</option>
          {RESEARCH_THINKING_LEVELS.map((level) => (
            <option key={level} value={level}>
              {
                {
                  off: "关闭",
                  minimal: "最低",
                  low: "较快",
                  medium: "中等",
                  high: "深度推理",
                  xhigh: "更高",
                  max: "最深入",
                }[level]
              }{" "}
              · {level}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
