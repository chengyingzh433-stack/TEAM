import { expect, test } from "@playwright/test";
import {
  launchPackagedDesktop,
  makeUserDataDir,
  makeWorkspace,
  openSettingsSection,
  getDesktopState,
} from "../helpers/electron-app";

test("the desktop automatically prepares official Pi and loads the downloaded SDK after restart", async () => {
  test.skip(
    process.env.TEAM_TEST_PI_UPDATE !== "1",
    "Explicitly opt in to downloading an official Pi release.",
  );
  test.setTimeout(400_000);
  const profile = await makeUserDataDir();
  const workspace = await makeWorkspace("pi-update");
  const launch = () =>
    launchPackagedDesktop(profile, {
      testMode: "background",
      scrubProviderEnv: true,
      initialWorkspaces: [workspace],
    });
  let harness = await launch();
  try {
    let page = await harness.firstWindow();
    await openSettingsSection(page, "General");
    const toggle = page.getByRole("switch", { name: "Automatically update Pi" });
    await expect(toggle).toBeChecked();
    await toggle.click();
    await expect(toggle).not.toBeChecked();
    await page.getByRole("button", { name: "Check for Pi updates" }).click();
    const latest = page.getByText(/^Latest stable release/);
    await expect(latest).toBeVisible({ timeout: 30_000 });
    const target = (await latest.innerText()).match(/\d+\.\d+\.\d+/)![0];
    await expect(page.getByRole("button", { name: "Download and install" })).toBeEnabled();
    await toggle.click();
    await expect(page.getByText("Pi " + target + " is ready. Restart TEAM to use it.")).toBeVisible(
      { timeout: 300_000 },
    );
    await harness.close();
    harness = await launch();
    page = await harness.firstWindow();
    await openSettingsSection(page, "General");
    await expect(
      page.getByText(new RegExp("Current Pi version ·\\s+" + target.replaceAll(".", "\\.") + "$")),
    ).toBeVisible();
    await expect(page.getByText("You have the latest stable version.")).toBeVisible();
    await openSettingsSection(page, "Models");
    await expect
      .poll(async () =>
        Object.values((await getDesktopState(page)).runtimeByWorkspace).some(
          (runtime) => runtime.models.length > 0,
        ),
      )
      .toBe(true);
  } finally {
    await harness.close();
  }
});
