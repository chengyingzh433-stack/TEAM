import { app } from "electron";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { mkdtemp, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createRequire, registerHooks } from "node:module";
import { join, dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { PiUpdateAction, PiUpdateStatus } from "../../contracts/pi-update";

const pkg = "@earendil-works/pi-coding-agent";
const registry = "https://registry.npmjs.org";
const day = 86_400_000;
const run = promisify(execFile);
const versionPattern = /^(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})$/;
function version(value: unknown): value is string {
  return typeof value === "string" && versionPattern.test(value);
}
function newer(v: string, old: string) {
  const a = v.split(".").map(Number),
    b = old.split(".").map(Number);
  const idx = a.findIndex((n, i) => n !== b[i]);
  return idx >= 0 && a[idx]! > b[idx]!;
}
interface State {
  auto: boolean;
  active?: string;
  pending?: string;
  trial?: string;
  blocked?: string;
  latest?: string;
  checked?: number;
  error?: string;
}
let root = "",
  bundled = "",
  current = "",
  job: Promise<void> | undefined;
let state: State = { auto: true };
const children = new AbortController();
function persist(patch: Partial<State>) {
  const next = { ...state, ...patch };
  mkdirSync(root, { recursive: true, mode: 0o700 });
  const file = join(root, "state.json");
  writeFileSync(file + ".tmp", JSON.stringify(next), { mode: 0o600 });
  renameSync(file + ".tmp", file);
  state = next;
}
function slot(v: string) {
  if (!version(v)) throw Error("无效的 Pi 版本号");
  return join(root, "versions", v);
}
function manifest(dir: string) {
  return JSON.parse(readFileSync(join(dir, "node_modules", pkg, "package.json"), "utf8")) as {
    name: string;
    version: string;
  };
}
export function initializePiRuntime(profile: string) {
  root = join(profile, "pi-runtime");
  const applicationRoot = app.isPackaged ? app.getAppPath() : resolve(app.getAppPath(), "../..");
  const applicationPrefix = pathToFileURL(applicationRoot + "/").href;
  bundled = manifest(applicationRoot).version;
  current = bundled;
  const file = join(root, "state.json");
  if (existsSync(file)) {
    try {
      const saved = JSON.parse(readFileSync(file, "utf8")) as State;
      for (const v of [saved.active, saved.pending, saved.trial, saved.blocked, saved.latest])
        if (v !== undefined && !version(v)) throw Error();
      if (typeof saved.auto !== "boolean") throw Error();
      state = saved;
    } catch {
      persist({ auto: false, error: "更新记录损坏，已使用内置 Pi。" });
    }
  }
  if (state.trial)
    persist({
      pending: undefined,
      blocked: state.trial,
      trial: undefined,
      error: "上次试用新版时未能完成启动，已恢复原版本。",
    });
  for (const selected of [state.pending, state.active]) {
    if (!selected) continue;
    if (!newer(selected, bundled)) {
      persist({ active: undefined, pending: undefined });
      return;
    }
    try {
      const dir = slot(selected);
      if (manifest(dir).version !== selected) throw Error("运行包版本与记录不符");
      const parentURL = pathToFileURL(join(dir, "package.json")).href;

      if (state.pending === selected) persist({ trial: selected });
      registerHooks({
        resolve(spec, ctx, next) {
          if (
            /^@earendil-works\/pi-[a-z-]+(?:\/|$)/.test(spec) &&
            ctx.parentURL?.startsWith(applicationPrefix)
          )
            return next(spec, { ...ctx, parentURL });
          return next(spec, ctx);
        },
      });
      current = selected;
      return;
    } catch (error) {
      persist({
        blocked: selected,
        pending: undefined,
        active: state.active === selected ? undefined : state.active,
        trial: undefined,
        error: String(error),
      });
    }
  }
}
export function recoverPiStartup(): boolean {
  if (!current || current === bundled) return false;
  persist({
    blocked: current,
    active: state.active === current ? undefined : state.active,
    pending: undefined,
    trial: undefined,
    error: "新版 Pi 启动失败，已回退。",
  });
  return true;
}
export function piRuntimeReady(loaded: string) {
  if (loaded !== current) throw Error("Pi SDK 载入版本与选定版本不一致");
  const versions = join(root, "versions");
  if (existsSync(versions))
    for (const item of readdirSync(versions, { withFileTypes: true })) {
      if (
        item.isDirectory() &&
        ((version(item.name) && ![current, state.active, state.pending].includes(item.name)) ||
          item.name.startsWith(".download-"))
      ) {
        try {
          rmSync(join(versions, item.name), { recursive: true, force: true });
        } catch {
          /* Retry removal on next launch. */
        }
      }
    }
  if (state.trial === current)
    persist({
      active: current,
      pending: undefined,
      trial: undefined,
      error: undefined,
      blocked: undefined,
    });
  app.once("before-quit", () => children.abort());
  if (!app.isPackaged || process.env.PI_APP_TEST_MODE || process.env.PI_APP_USER_DATA_DIR) return;
  const tick = () => {
    if (state.auto && !job && (!state.checked || Date.now() - state.checked >= day))
      startAutomaticUpdate();
  };
  const first = setTimeout(tick, 15000);
  first.unref();
  const automaticTimer = setInterval(tick, 60 * 60 * 1000);
  automaticTimer.unref();
  app.once("before-quit", () => {
    clearTimeout(first);
    clearInterval(automaticTimer);
  });
}

async function install(v: string, integrity: string, automatic: boolean) {
  const versions = join(root, "versions");
  await mkdir(versions, { recursive: true, mode: 0o700 });
  const stage = await mkdtemp(join(versions, ".download-"));
  try {
    const home = join(stage, ".installer-home");
    await mkdir(home);
    const env: NodeJS.ProcessEnv = {
      HOME: home,
      USERPROFILE: home,
      PATH: process.env.PATH,
      SystemRoot: process.env.SystemRoot,
      TMPDIR: home,
      TEMP: home,
      TMP: home,
      ELECTRON_RUN_AS_NODE: "1",
      CI: "true",
      npm_config_registry: registry,
      npm_config_userconfig: join(home, "npmrc"),
      npm_config_globalconfig: join(home, "global-npmrc"),
      PI_CODING_AGENT_DIR: join(home, "agent"),
      XDG_CONFIG_HOME: home,
      XDG_DATA_HOME: home,
      XDG_CACHE_HOME: home,
    };
    await writeFile(
      join(stage, "package.json"),
      JSON.stringify({ name: "team-pi-runtime", private: true, dependencies: { [pkg]: v } }),
    );
    const installer = app.isPackaged
      ? join(process.resourcesPath, "pi-installer", "dist", "pnpm.cjs")
      : join(dirname(createRequire(__filename).resolve("pnpm/package.json")), "dist", "pnpm.cjs");
    const opts = {
      cwd: stage,
      env,
      timeout: 300000,
      maxBuffer: 2_000_000,
      signal: children.signal,
    };
    await run(
      process.execPath,
      [
        installer,
        "install",
        "--ignore-workspace",
        "--ignore-scripts",
        "--config.node-linker=hoisted",
        "--config.engine-strict=true",
        "--config.ignore-pnpmfile=true",
        "--config.manage-package-manager-versions=false",
        "--store-dir",
        join(home, "store"),
        "--reporter=silent",
      ],
      opts,
    );
    const lock = await readFile(join(stage, "pnpm-lock.yaml"), "utf8");
    const key = lock.indexOf("\n  '" + pkg + "@" + v + "':\n");
    if (
      key < 0 ||
      !lock
        .slice(key)
        .split("\n")[2]
        ?.includes("integrity: " + integrity + "}") ||
      manifest(stage).version !== v
    )
      throw Error("下载的 Pi 未通过版本或 SHA-512 校验");
    await run(
      process.execPath,
      [
        join(
          app.isPackaged ? process.resourcesPath : join(app.getAppPath(), "resources"),
          "pi-probe.mjs",
        ),
        stage,
        v,
      ],
      opts,
    );
    await rm(home, { recursive: true, force: true });
    if (automatic && !state.auto) return;
    if (existsSync(slot(v))) {
      if (v === current || v === state.active) throw Error("目标版本正在使用");
      await rm(slot(v), { recursive: true, force: true });
    }
    await rename(stage, slot(v));
    persist({ pending: v, error: undefined, blocked: undefined });
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}
function startAutomaticUpdate() {
  update("auto").catch((error: unknown) =>
    console.error("[TEAM] Could not save Pi update status", error),
  );
}
async function update(action: "auto" | "check" | "install") {
  if (job) return job;
  job = (async () => {
    try {
      const res = await fetch(registry + "/@earendil-works%2fpi-coding-agent/latest", {
        redirect: "error",
        signal: AbortSignal.timeout(20000),
      });
      if (!res.ok) throw Error("npm Registry HTTP " + res.status);
      const meta = (await res.json()) as {
        name: string;
        version: string;
        dist?: { integrity?: string };
      };
      const integrity = meta.dist?.integrity;
      if (
        meta.name !== pkg ||
        !version(meta.version) ||
        !integrity ||
        !/^sha512-[A-Za-z0-9+/]{86}==$/.test(integrity)
      )
        throw Error("官方稳定版元数据无效");
      persist({
        latest: meta.version,
        checked: Date.now(),
        error: state.blocked === meta.version ? state.error : undefined,
      });
      if (
        action !== "check" &&
        newer(meta.version, current) &&
        state.pending !== meta.version &&
        !(action === "auto" && (!state.auto || state.blocked === meta.version))
      )
        await install(meta.version, integrity, action === "auto");
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      persist({
        checked: Date.now(),
        error: message.startsWith("Command failed")
          ? "下载、依赖安装或兼容性检查失败。当前 Pi 仍可使用。"
          : message.slice(0, 250),
      });
    } finally {
      job = undefined;
    }
  })();
  return job;
}
export async function piUpdate(action: PiUpdateAction): Promise<PiUpdateStatus> {
  if (action === "enable" || action === "disable") {
    persist({ auto: action === "enable" });
    if (action === "enable") startAutomaticUpdate();
  } else if (action === "check" || action === "install") await update(action);
  return {
    current,
    bundled,
    auto: state.auto,
    busy: !!job,
    available: !!state.latest && newer(state.latest, current),
    latest: state.latest,
    pending: state.pending,
    checked: state.checked,
    error: state.error,
  };
}
