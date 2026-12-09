import { useRef } from "react";
import { CYZ_PAPER_MODULE_ID } from "../../../contracts/cyz-paper-workflow";
import {
  DEFAULT_LANCER_MODULES,
  moduleZones,
  type LancerModule,
} from "../../../contracts/lancer-modules";
import { RESEARCH_GROUP_ZONE } from "../../../contracts/research-group";
import { ChevronDownIcon, FileIcon, PencilIcon, PlusIcon, SettingsIcon } from "../../ui/icons";
import "./conversation-starts.css";

const hiddenPresets = new Set(["chat", "paper", "github", "lancer"]);

export function ConversationStarts({
  modules = DEFAULT_LANCER_MODULES,
  onStart,
  onManage,
  disabled,
}: {
  readonly modules?: readonly LancerModule[];
  readonly onStart: (zone: string) => void;
  readonly onManage?: (id: string) => void;
  readonly disabled?: boolean;
}) {
  const disclosure = useRef<HTMLDetailsElement>(null);
  const templates = moduleZones(modules).filter((zone) => !hiddenPresets.has(zone.id));
  const researchEnabled = templates.some((template) => template.id === RESEARCH_GROUP_ZONE);
  const start = (zone: string) => {
    if (disclosure.current) disclosure.current.open = false;
    onStart(zone);
  };
  return (
    <nav className="conversation-starts" aria-label="新建">
      <button type="button" disabled={disabled} onClick={() => start("chat")}>
        <PencilIcon />
        新建对话
      </button>
      <button
        type="button"
        disabled={disabled || !researchEnabled}
        onClick={() => start(RESEARCH_GROUP_ZONE)}
      >
        <FileIcon />
        新建研究课题
      </button>
      {(templates.length > 0 || onManage) && (
        <details ref={disclosure}>
          <summary>
            <ChevronDownIcon />
            可选模板
          </summary>
          {templates.map((template) => (
            <div className="conversation-template" key={template.id}>
              <button
                className="conversation-template__start"
                type="button"
                aria-label={template.label}
                disabled={disabled}
                onClick={() => start(template.id)}
              >
                <span>{template.label}</span>
                {template.id === RESEARCH_GROUP_ZONE && <small>四位成员分工协作</small>}
                {template.id === CYZ_PAPER_MODULE_ID && <small>单个对话，按阶段写作</small>}
              </button>
              {onManage && (
                <button
                  type="button"
                  className="conversation-template__settings"
                  title={`设置模板：${template.label}`}
                  aria-label={`设置模板：${template.label}`}
                  onClick={() => onManage(template.id)}
                >
                  <SettingsIcon />
                </button>
              )}
            </div>
          ))}
          {onManage && (
            <div className="conversation-template-tools">
              <button type="button" onClick={() => onManage("new")}>
                <PlusIcon />
                新增模板
              </button>
              <button type="button" onClick={() => onManage(CYZ_PAPER_MODULE_ID)}>
                管理模板
              </button>
            </div>
          )}
        </details>
      )}
    </nav>
  );
}
