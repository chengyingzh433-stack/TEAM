import { expect, test } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { launchDesktop, makeUserDataDir, openSettingsSection } from "../helpers/electron-app";

test("check failure preserves the working runtime and the automatic update preference survives restart", async () => {
  const profile = await makeUserDataDir();
  const launch = () => launchDesktop(profile, { testMode: "background" });
  let harness = await launch();
  try {
    let page = await harness.firstWindow();
    await openSettingsSection(page, "General");
    const toggle = page.getByRole("switch", { name: "Automatically update Pi" });
    await expect(toggle).toBeChecked();
    await toggle.click();
    await expect(toggle).not.toBeChecked();
    const version = await page.getByText(/^Current Pi version/).innerText();
    await harness.electronApp.evaluate(() => {
      const previous = globalThis.fetch;
      globalThis.fetch = (input, init) =>
        String(input).includes("pi-coding-agent/latest")
          ? Promise.resolve(new Response(null, { status: 503 }))
          : previous(input, init);
    });
    await page.getByRole("button", { name: "Check for Pi updates" }).click();
    await expect(page.getByText("npm Registry HTTP 503")).toBeVisible();
    await expect(page.getByText(version, { exact: true })).toBeVisible();
    await harness.close();
    harness = await launch();
    page = await harness.firstWindow();
    await openSettingsSection(page, "General");
    await expect(page.getByRole("switch", { name: "Automatically update Pi" })).not.toBeChecked();
    await expect(page.getByText(version, { exact: true })).toBeVisible();
  } finally {
    await harness.close();
  }
});

test("an interrupted first startup falls back and reports the failed update", async () => {
  const profile = await makeUserDataDir();
  const root = join(profile, "pi-runtime");
  await mkdir(root);
  await writeFile(
    join(root, "state.json"),
    JSON.stringify({ auto: false, pending: "99.0.0", trial: "99.0.0" }),
  );
  const harness = await launchDesktop(profile, { testMode: "background" });
  try {
    const page = await harness.firstWindow();
    await openSettingsSection(page, "General");
    await expect(page.getByText(/上次试用新版时未能完成启动/)).toBeVisible();
    await expect(page.getByText(/Current Pi version.*99\.0\.0/)).toHaveCount(0);
  } finally {
    await harness.close();
  }
});
