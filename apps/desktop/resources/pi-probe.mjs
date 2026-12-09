// Run with the bundled Electron Node runtime, an isolated HOME and no provider credentials.
import { join } from "node:path";
import { pathToFileURL } from "node:url";
const [root, expected] = process.argv.slice(2);
const sdk = await import(
  pathToFileURL(join(root, "node_modules/@earendil-works/pi-coding-agent/dist/index.js")).href
);
if (sdk.VERSION !== expected) throw Error("Unexpected runtime version");
const { session } = await sdk.createAgentSession({
  cwd: process.env.HOME,
  agentDir: process.env.PI_CODING_AGENT_DIR,
  sessionManager: sdk.SessionManager.inMemory(process.env.HOME),
  tools: [],
});
try {
  for (const method of ["login", "logout", "getModel", "getAvailableSnapshot"]) {
    if (typeof session.modelRuntime[method] !== "function")
      throw Error("Missing model interface: " + method);
  }
  if (
    !session.modelRuntime.getAvailableSnapshot ||
    typeof session.agent.streamFunction !== "function" ||
    typeof session.settingsManager.getOrCreateDeviceId !== "function" ||
    typeof session.settingsManager.getCompactionSettings !== "function" ||
    typeof session.sessionManager.buildSessionProjection !== "function"
  )
    throw Error("Unsupported session interface");
  session.getSessionStats();
} finally {
  session.dispose();
}
