import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import "./new-project-dialog.css";
import { ChevronRightIcon, FolderIcon, PlusIcon } from "../../ui/icons";

export function NewProjectButton() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  function create(folder: boolean) {
    const api = window.piApp;
    if (!api || busy) return;
    setBusy(true);
    setError("");
    const request = folder ? api.pickWorkspace() : api.createLocalProject(name.trim());
    void request
      .then((state) => {
        if (state.lastError) throw new Error(state.lastError);
        dialog.current?.close();
      })
      .finally(() => setBusy(false))
      .catch((cause: unknown) => setError(String(cause)));
  }
  return (
    <>
      <button
        type="button"
        aria-label="新建项目"
        title="新建项目"
        onClick={() => {
          setName("");
          setError("");
          dialog.current?.showModal();
        }}
      >
        <PlusIcon />
        新建项目
      </button>
      {createPortal(
        <dialog ref={dialog} className="team-project-dialog" aria-label="新建项目">
          <form
            onSubmit={(event) => {
              event.preventDefault();
              create(false);
            }}
          >
            <h2>新建项目</h2>
            <label>
              项目名称
              <input
                value={name}
                maxLength={100}
                autoFocus
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <p className="team-project-dialog__hint">输入名称后，TEAM 会在本机创建项目文件夹。</p>
            <button
              className="button button--ghost team-project-dialog__folder"
              type="button"
              disabled={busy}
              onClick={() => create(true)}
            >
              <FolderIcon />
              <span>选择已有文件夹…</span>
              <ChevronRightIcon />
            </button>
            {error && <p role="alert">{error}</p>}
            <footer>
              <button
                className="button button--ghost"
                type="button"
                disabled={busy}
                onClick={() => dialog.current?.close()}
              >
                取消
              </button>
              <button
                className="button button--primary"
                type="submit"
                disabled={busy || !name.trim()}
              >
                创建项目
              </button>
            </footer>
          </form>
        </dialog>,
        document.body,
      )}
    </>
  );
}
