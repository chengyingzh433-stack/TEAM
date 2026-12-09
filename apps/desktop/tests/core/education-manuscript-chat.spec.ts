import { expect, test } from "@playwright/test";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  launchDesktop,
  makeUserDataDir,
  makeWorkspace,
  openNewThread,
  seedAgentDir,
  startThreadFromSurface,
  writeProjectExtension,
} from "../helpers/electron-app";

test("ordinary chat checks the saved education draft and reads back the corrected version", async () => {
  const profile = await makeUserDataDir("edu-chat-review-");
  const workspace = await makeWorkspace("edu-chat-review");
  const agentDir = join(profile, "agent");
  const file = "学生科学解释研究设计.md";
  const first =
    "# 学生科学解释研究设计\n## 学生用题本\n图中两条平行导轨位于水平面，观察图示并解释。";
  const revised =
    "# 学生科学解释研究设计\n## 学生用题本\n向右拉动直导体。用文字说明闭合与断开时电流的差别，并给出判断依据。";
  await seedAgentDir(agentDir, { withOpenAiAuth: false, withDefaultModel: false });
  await writeFile(
    join(profile, "ui-state.json"),
    JSON.stringify({ language: "en", toolPermissionMode: "full-access" }),
  );
  await writeFile(
    join(agentDir, "settings.json"),
    JSON.stringify({
      defaultProvider: "edu-review-fixture",
      defaultModel: "scripted",
      enabledModels: ["edu-review-fixture/scripted"],
    }),
  );
  await writeProjectExtension(
    workspace,
    "edu-review-fixture.ts",
    `
import { createAssistantMessageEventStream, getCurrentSystemPrompt, getCurrentTools } from "@earendil-works/pi-ai";
export default function (pi) {
  pi.registerProvider("edu-review-fixture", {
    api: "edu-review-fixture", apiKey: "LOCAL_FIXTURE", baseUrl: "http://127.0.0.1:9/unused",
    models: [{ id: "scripted", name: "Education review fixture", input: ["text"], reasoning: false,
      contextWindow: 128000, maxTokens: 2048, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } }],
    streamSimple(model, context) {
      const results = context.messages.filter((m) => m.role === "toolResult");
      const messages = results.map((m) => m.content.filter((p) => p.type === "text").map((p) => p.text).join(" "));
      const tool = "review_education_manuscript", file = ${JSON.stringify(file)};
      const tools = getCurrentTools(context.messages) ?? [], system = getCurrentSystemPrompt(context.messages) ?? "";
      const supported = tools.some((t) => t.name === tool) && tools.some((t) => t.name === "write") &&
        system.includes("体裁与证据") && system.includes(tool);
      const steps = [
        ["write", { path: file, content: ${JSON.stringify(first)} }],
        [tool, { file }],
        ["write", { path: file, content: ${JSON.stringify(revised)} }],
        [tool, { file }],
      ];
      const step = supported && !results.some((r) => r.isError) && steps[results.length];
      let text = "所需工具、常规提示或文件检查结果缺失";
      if (supported && results.length === 4 && !results.some((r) => r.isError)) {
        const original = JSON.parse(messages[1]), final = JSON.parse(messages[3]);
        if (messages[0].includes("figure-not-found") && !messages[2].includes("figure-not-found") &&
            original.findings.some((f) => f.line === 3 && f.code === "figure-not-found") &&
            final.findings.length === 0 && final.file === file && original.sha256 !== final.sha256)
          text = "已在题本第三行定位缺图，并核对修订后的实际文件。";
      }
      const content = step ? [{ type: "toolCall", id: "review_" + results.length, name: step[0], arguments: step[1] }] : [{ type: "text", text }];
      const usage = { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
      const message = { role: "assistant", content, api: model.api, model: model.id, provider: model.provider, usage, timestamp: Date.now(), stopReason: step ? "toolUse" : "stop" };
      const stream = createAssistantMessageEventStream();
      stream.push({ type: "start", partial: { ...message, content: [] } });
      if (step) {
        stream.push({ type: "toolcall_start", contentIndex: 0, partial: message });
        stream.push({ type: "toolcall_delta", contentIndex: 0, delta: JSON.stringify(step[1]), partial: message });
        stream.push({ type: "toolcall_end", contentIndex: 0, toolCall: content[0], partial: message });
      } else stream.push({ type: "text_delta", contentIndex: 0, delta: text, partial: message });
      stream.push({ type: "done", reason: message.stopReason, message });
      return stream;
    },
  });
}
`,
  );
  const harness = await launchDesktop(profile, {
    agentDir,
    initialWorkspaces: [workspace],
    testMode: "background",
    scrubProviderEnv: true,
  });
  try {
    const window = await harness.firstWindow();
    await openNewThread(window);
    await startThreadFromSurface(window, {
      prompt: "在本对话保存教育研究设计，核对学生题本，再改稿并复核。",
    });
    await expect(window.locator(".process-assistant").last()).toContainText(
      "已在题本第三行定位缺图，并核对修订后的实际文件。",
      { timeout: 30_000 },
    );
    expect(await readFile(join(workspace, file), "utf8")).toBe(revised);
  } finally {
    await harness.close();
  }
});
