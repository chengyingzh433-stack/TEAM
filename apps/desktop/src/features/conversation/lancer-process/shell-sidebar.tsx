import { ConversationStarts } from "../../threads/conversation-starts";
import { RESEARCH_GROUP_ZONE } from "../../../../contracts/research-group";
import { ModuleManager } from "./module-manager";
import { moduleZones } from "../../../../contracts/lancer-modules";
import { useEffect, useState, type CSSProperties } from "react";
import type { ProcessSurfaceActions, ProcessSidebarGroup } from "./process-types";
import { useProcessData } from "./process-glyph";
import { PlusIcon, SettingsIcon } from "../../../ui/icons";
import lancerMark from "../../../assets/lancer-mark.png";
import { ConversationEditor } from "./conversation-editor";
import {
  DEFAULT_LANCER_ASSISTANTS,
  type LancerAction,
} from "../../../../contracts/lancer-assistants";
import { NewProjectButton } from "../../threads/new-project-button";
import { conversationZoneId, stripLancerZonePrefix } from "../../../../contracts/lancer-zones";
import type { ThreadMenuState } from "../../threads/hooks/use-thread-actions";
import type { ThreadListEntry } from "../../threads/thread-groups";
import { ShellSessionRow } from "./shell-session-row";
import { ResearchProjectList } from "../research-group/research-project-list";

import {
  DndContext,
  PointerSensor,
  KeyboardSensor,
  closestCenter,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { PaneResizeHandle } from "../../../ui/pane-resize-handle";
import { usePersistedPaneWidth } from "../../../ui/use-persisted-pane-width";

import { useThreadShortcutHintsVisible } from "../../threads/thread-shortcut-hints";

const SIDEBAR_WIDTH_RANGE = { min: 200, max: 520 };
import "./assistants.css";

export function ProcessSidebar({
  actions,
  threadMenu,
  threadShortcutOrderRef,
  threads = [],
}: {
  readonly actions: ProcessSurfaceActions;
  readonly threadMenu?: ThreadMenuState;
  readonly threadShortcutOrderRef?: import("react").RefObject<readonly ThreadListEntry[] | null>;
  readonly threads?: readonly ThreadListEntry[];
}) {
  const data = useProcessData();
  const commandHeld = useThreadShortcutHintsVisible(threadMenu?.platform ?? "linux");
  const [sidebarWidth, setSidebarWidth] = usePersistedPaneWidth(
    "pi-gui.sidebar-width",
    SIDEBAR_WIDTH_RANGE,
  );
  const [moduleEditor, setModuleEditor] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [archivedOpen, setArchivedOpen] = useState(false);
  const [editingSession, setEditingSession] = useState<{
    id: string;
    title: string;
    zone: string;
  } | null>(null);

  const assistants = data.assistants ?? DEFAULT_LANCER_ASSISTANTS;
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const renameThread = threads.find((thread) => thread.session.id === threadMenu?.renameSessionId);
  const renameTarget = renameThread
    ? {
        id: `${renameThread.workspaceId}:${renameThread.session.id}`,
        title: stripLancerZonePrefix(renameThread.session.title),
        zone: conversationZoneId(renameThread.session.title, assistants.modules),
      }
    : editingSession;
  const researchSessions = new Set(
    data.sidebar.find((g) => g.id === RESEARCH_GROUP_ZONE)?.sessions,
  );
  const sessions = data.sidebar.flatMap((entry) => entry.sessions);
  const rows = new Map(sessions.map((row) => [row.id, row]));
  const projects = (data.projects ?? []).map((project) => ({
    project,
    sessions: threads
      .filter((t) => t.folderId === project.id)
      .flatMap((t) => {
        const row = rows.get(`${t.workspaceId}:${t.session.id}`);
        return row ? [row] : [];
      }),
  }));
  const visible = projects.flatMap(({ project, sessions }) =>
    collapsed.has(project.id) ? [] : sessions,
  );
  const order = new Map(visible.map((row, index) => [row.id, index]));
  if (threadShortcutOrderRef) {
    const entries = new Map(threads.map((t) => [`${t.workspaceId}:${t.session.id}`, t]));
    threadShortcutOrderRef.current = visible.flatMap((row) => entries.get(row.id) ?? []);
  }
  useEffect(
    () => () => {
      if (threadShortcutOrderRef) threadShortcutOrderRef.current = null;
    },
    [threadShortcutOrderRef],
  );
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const pinnedIds = visible.filter((session) => session.pinned).map((session) => session.id);
  const act = async (action: LancerAction) => {
    if (actions.onAssistantAction) await actions.onAssistantAction(action);
  };
  const renderSession = (
    session: ProcessSidebarGroup["sessions"][number],
    index: number,
    displayTitle?: string,
  ) => (
    <ShellSessionRow
      key={session.id}
      session={session}
      index={order.get(session.id) ?? index}
      displayTitle={displayTitle}
      commandHeld={commandHeld}
      actions={actions}
      threadMenu={threadMenu}
      threads={threads}
      zone={data.sidebar.find((g) => g.sessions.includes(session))?.id ?? "chat"}
      onEdit={setEditingSession}
      onError={setError}
    />
  );
  return (
    <aside
      className="side shell-sidebar"
      id="lancer-sidebar"
      style={
        sidebarWidth === undefined
          ? undefined
          : ({ "--lancer-sidebar-width": `${sidebarWidth}px` } as CSSProperties)
      }
    >
      <PaneResizeHandle
        className="sidebar__resize-handle"
        label="Sidebar width"
        controls="lancer-sidebar"
        edge="right"
        bounds={(_pane, container) => ({
          min: 200,
          max: Math.min(520, Math.floor(container.clientWidth * 0.4)),
        })}
        onResize={setSidebarWidth}
        onReset={() => setSidebarWidth(undefined)}
      />
      <div className="shell-sidebar__brand">
        <img src={lancerMark} alt="TEAM 图标" />
        TEAM
      </div>
      <ConversationStarts
        modules={assistants.modules}
        onStart={(zone) => actions.onNewThread?.(zone)}
        onManage={setModuleEditor}
      />
      <div className="shell-sidebar__section-title team-project-tools">
        <span>项目</span>
        <NewProjectButton />
      </div>
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={({ active, over }) => {
          if (!over || active.id === over.id) return;
          const from = pinnedIds.indexOf(String(active.id)),
            to = pinnedIds.indexOf(String(over.id));
          if (from < 0 || to < 0) return;
          const reorder = actions.onReorderPinnedSessions;
          if (reorder)
            void reorder(arrayMove(pinnedIds, from, to)).catch((e) => setError(String(e)));
        }}
      >
        <SortableContext items={pinnedIds} strategy={verticalListSortingStrategy}>
          <div className="lst" data-testid="lancer-zone-sidebar">
            {projects.map(({ project, sessions: projectSessions }) => (
              <section key={project.id} className="team-project" aria-label={project.name}>
                <div className="team-project-heading">
                  <button
                    type="button"
                    aria-expanded={!collapsed.has(project.id)}
                    title={project.path}
                    onClick={() =>
                      setCollapsed((current) => {
                        const next = new Set(current);
                        if (!next.delete(project.id)) next.add(project.id);
                        return next;
                      })
                    }
                  >
                    <span aria-hidden="true">{collapsed.has(project.id) ? "▸" : "▾"}</span>
                    {project.name}
                  </button>
                  <button
                    type="button"
                    aria-label={`在${project.name}中新建对话`}
                    title="新建对话"
                    onClick={() => actions.onNewThread?.("chat", project.id)}
                  >
                    <PlusIcon />
                  </button>
                </div>
                {!collapsed.has(project.id) &&
                  (projectSessions.length ? (
                    <>
                      {projectSessions
                        .filter((s) => !researchSessions.has(s))
                        .map((s, i) => renderSession(s, i))}
                      <ResearchProjectList
                        projects={data.researchProjects ?? []}
                        sessions={projectSessions.filter((s) => researchSessions.has(s))}
                        onSelect={actions.onSelectSession}
                        renderSession={renderSession}
                      />
                    </>
                  ) : (
                    <p className="process-empty-group">暂无对话</p>
                  ))}
              </section>
            ))}
            {(data.archivedSessions?.length ?? 0) > 0 ? (
              <section className="archived-thread-group">
                <button
                  type="button"
                  className="archived-thread-group__toggle"
                  aria-expanded={archivedOpen}
                  onClick={() => setArchivedOpen((v) => !v)}
                >
                  回收区 · {data.archivedSessions!.length}
                </button>
                {archivedOpen
                  ? data.archivedSessions!.map((session) => (
                      <div
                        className="session-row"
                        data-session-id={session.sessionId}
                        key={session.id}
                      >
                        <span className="archived-title">
                          {stripLancerZonePrefix(session.title)}
                        </span>
                        <button
                          type="button"
                          aria-label={`Restore ${stripLancerZonePrefix(session.title)}`}
                          onClick={() => {
                            const action = actions.onArchiveSession;
                            if (action)
                              void action(session.id, true).catch((e) => setError(String(e)));
                          }}
                        >
                          恢复
                        </button>
                      </div>
                    ))
                  : null}
              </section>
            ) : null}
            {error ? <p role="alert">{error}</p> : null}
          </div>
        </SortableContext>
      </DndContext>
      <footer className="ft shell-sidebar__footer">
        <img className="shell-sidebar__local" src={lancerMark} alt="TEAM 图标" />
        <span>
          本地工作区
          <small>
            {projects.length} 个项目 ·{" "}
            {data.sidebar.reduce((n, entry) => n + entry.sessions.length, 0)} 个会话
          </small>
        </span>
        <button type="button" aria-label="工作区工具" onClick={actions.onOpenTools}>
          <SettingsIcon />
        </button>
      </footer>
      {moduleEditor ? (
        <ModuleManager
          modules={assistants.modules}
          initialId={moduleEditor}
          onAction={act}
          onClose={() => setModuleEditor(null)}
        />
      ) : null}
      {renameTarget ? (
        <ConversationEditor
          key={renameTarget.id}
          formRef={renameThread ? threadMenu?.renamePanelRef : undefined}
          zones={moduleZones(assistants.modules)}
          title={renameTarget.title}
          zone={renameTarget.zone}
          onClose={() => {
            setEditingSession(null);
            threadMenu?.cancelRename();
          }}
          onSave={async (title) => {
            await actions.onRenameSession?.(renameTarget.id, title);
          }}
        />
      ) : null}
    </aside>
  );
}
