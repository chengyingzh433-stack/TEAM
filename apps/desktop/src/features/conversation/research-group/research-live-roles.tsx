import { useState } from "react";
import {
  RESEARCH_ROLES,
  RESEARCH_ROLE_LABELS,
  type ResearchProject,
  type ResearchRole,
  type ResearchRoleSetting,
} from "../../../../contracts/research-group";
import type { buildModelOptions } from "../composer-commands";
import { ResearchRoleModelRow } from "./research-role-model-row";
import "./research-stage-editor.css";

interface Props {
  project: ResearchProject;
  options: ReturnType<typeof buildModelOptions>;
  onSave: (role: ResearchRole, setting: ResearchRoleSetting) => Promise<void>;
}

export function ResearchLiveRoles({ project, options, onSave }: Props) {
  return (
    <section className="research-live-roles" aria-label="调整课题角色">
      <p>
        只影响这个课题。从该角色下一项新任务开始生效，正在生成的回复会继续完成。这里选定的模型优先于阶段和任务配模。
      </p>
      {RESEARCH_ROLES.map((role) => (
        <RoleEditor key={role} role={role} project={project} options={options} onSave={onSave} />
      ))}
    </section>
  );
}

function RoleEditor({ role, project, options, onSave }: Props & { role: ResearchRole }) {
  const saved = project.roleSettings?.[role] ?? {};
  const [draft, setDraft] = useState<ResearchRoleSetting | undefined>();
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const value = draft ?? saved;
  const name = RESEARCH_ROLE_LABELS[role];
  const member = project.members.find((m) => m.role === role);
  function edit(patch: Partial<ResearchRoleSetting>) {
    setDraft({ ...value, ...patch });
    setNotice("");
  }
  function save() {
    setSaving(true);
    onSave(role, value).then(
      () => {
        setSaving(false);
        setDraft(undefined);
        setNotice("已保存，下一项新任务生效。");
      },
      (error: unknown) => {
        setSaving(false);
        setNotice(error instanceof Error ? error.message : String(error));
      },
    );
  }
  return (
    <details>
      <summary>
        {name} · {saved.model?.modelId ?? "沿用原配模"}
      </summary>
      <fieldset disabled={saving}>
        <ResearchRoleModelRow
          role={role}
          prefix="课题"
          inherited={
            project.stages?.find((s) => s.id === project.currentStage)?.models[role] ??
            project.m3?.defaultModels?.[role] ??
            member?.model
          }
          value={value.model}
          options={options}
          inheritLabel="沿用任务、阶段和默认配模"
          onChange={(model) => edit({ model })}
        />
        <label>
          角色工作要求
          <textarea
            rows={2}
            maxLength={4000}
            aria-label={name + "工作要求"}
            value={value.instructions ?? ""}
            placeholder="例如：复核时优先检查抽样偏差和证据出处"
            onChange={(e) => edit({ instructions: e.target.value })}
          />
        </label>
        <button type="button" disabled={!draft || saving} onClick={save}>
          保存{name}设置
        </button>
        {notice && <small role="status">{notice}</small>}
      </fieldset>
    </details>
  );
}
