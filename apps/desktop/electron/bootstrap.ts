// Resolve Pi before the first desktop driver or extension imports its SDK.
import { app } from "electron";
import { createRequire } from "node:module";
import { teamUserDataDirectory } from "./platform/app-identity";
import { initializePiRuntime, recoverPiStartup } from "./platform/pi-update";
app.setName("TEAM");
const profile = teamUserDataDirectory(app.getPath("appData"), process.env.PI_APP_USER_DATA_DIR);
app.setPath("userData", profile);
if (!app.requestSingleInstanceLock()) app.exit(0);
else {
  try {
    initializePiRuntime(profile);
    createRequire(__filename)("./desktop-main.js");
  } catch (error) {
    console.error("[TEAM] Desktop startup failed", error);
    if (recoverPiStartup()) app.relaunch();
    app.exit(1);
  }
}
