import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createAssistantMessageEventStream, type AssistantMessage } from "@earendil-works/pi-ai";
import { createAgentSession, SessionManager } from "@earendil-works/pi-coding-agent";
import {
  compactBeforeManagedPrompt,
  installSessionContextPolicy,
  contextLimits,
} from "../dist/session-context-policy.js";

await test("Pi compacts the active history, keeps full local entries and stops oversized requests before dispatch", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "context-policy-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const agentDir = join(root, "agent");
  await mkdir(agentDir);
  await writeFile(
    join(agentDir, "models.json"),
    JSON.stringify({
      providers: {
        local: {
          baseUrl: "http://127.0.0.1:9",
          apiKey: "fixture",
          api: "openai-completions",
          models: [{ id: "fixture", contextWindow: 64000, maxTokens: 2048, input: ["text"] }],
        },
      },
    }),
  );
  await writeFile(
    join(agentDir, "settings.json"),
    JSON.stringify({
      defaultProvider: "local",
      defaultModel: "fixture",
      compaction: { enabled: false },
      retry: { enabled: false },
    }),
  );
  t.mock.method(globalThis, "fetch", () => {
    throw Error("unexpected network request");
  });
  const { session } = await createAgentSession({
    cwd: root,
    agentDir,
    sessionManager: SessionManager.inMemory(root),
    tools: [],
  });
  t.after(() => session.dispose());
  const policy = { maxInputTokens: 24000, compactAtPercent: 50, memberTokenBudget: 900000 };
  let calls = 0;
  session.agent.streamFunction = (model) => {
    calls++;
    const stream = createAssistantMessageEventStream();
    const message: AssistantMessage = {
      role: "assistant",
      content: [{ type: "text", text: "Local summary or reply" }],
      api: model.api,
      provider: model.provider,
      model: model.id,
      stopReason: "stop",
      timestamp: Date.now(),
      usage: {
        input: 400,
        output: 20,
        cacheRead: 0,
        cacheWrite: 0,
        totalTokens: 420,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
      },
    };
    stream.push({ type: "done", reason: "stop", message });
    return stream;
  };
  let managed = true;
  installSessionContextPolicy(session, () => (managed ? policy : undefined));
  assert.equal(contextLimits(policy, 8000).limit, 7000);
  for (let i = 0; i < 5; i++) await session.prompt("row " + i + " " + "a".repeat(3000));
  assert(
    session.sessionManager.getEntries().some((e) => e.type === "compaction"),
    "Pi must append a real compaction entry",
  );
  assert(
    session.sessionManager
      .getEntries()
      .some(
        (e) =>
          e.type === "message" &&
          e.message.role === "user" &&
          JSON.stringify(e.message.content).includes("row 0"),
      ),
  );
  // Pi estimates its retained tail in characters/4. Each Chinese passage takes roughly
  // twelve times that many UTF-8 bytes at the research admission gate.
  for (let i = 0; i < 12; i++) await session.prompt(`第${i}份课堂记录\n` + "教学观察".repeat(300));
  const entries = session.sessionManager.getEntries();
  assert.equal(
    entries.filter(
      (e) =>
        e.type === "message" &&
        e.message.role === "user" &&
        JSON.stringify(e.message.content).includes("份课堂记录"),
    ).length,
    12,
  );
  assert(
    !entries.some(
      (e) =>
        e.type === "message" && e.message.role === "assistant" && e.message.stopReason === "error",
    ),
  );
  // Model the next batch of tool material before Pi has made its next compaction decision.
  const firstReply = entries.find((e) => e.type === "message" && e.message.role === "assistant")!;
  session.sessionManager.branch(firstReply.id);
  for (let i = 0; i < 3; i++) {
    session.sessionManager.appendMessage({
      role: "user",
      timestamp: Date.now(),
      content: [{ type: "text", text: "教学观察".repeat(300) }],
    });
  }
  assert.equal(session.settingsManager.getCompactionSettings(session.model).keepRecentTokens, 300);
  const incoming = { role: "user", content: [{ type: "text", text: "核查依据".repeat(1200) }] };
  const countCompactions = () =>
    session.sessionManager.getEntries().filter((e) => e.type === "compaction").length;
  const previous = countCompactions();
  await compactBeforeManagedPrompt(session, policy, incoming);
  assert.equal(countCompactions(), previous + 1);
  const summaryCalls = calls;
  await compactBeforeManagedPrompt(session, policy, { role: "user", content: "中".repeat(25000) });
  assert.equal(calls, summaryCalls, "a single oversize attachment must not buy a summary");
  const model = session.modelRuntime.getModel("local", "fixture")!;
  const guard = session.agent.streamFunction;
  const send = (role: "user" | "toolResult", length: number) =>
    guard(model, {
      messages: [
        {
          role,
          content: [{ type: "text", text: "中".repeat(length) }],
          timestamp: Date.now(),
          toolCallId: "fixture",
          toolName: "read",
          isError: false,
        },
      ],
    } as Parameters<typeof guard>[1]);
  await guard(model, {
    messages: [
      {
        role: "toolResult",
        toolCallId: "fixture",
        toolName: "read",
        isError: false,
        timestamp: Date.now(),
        content: [{ type: "text", text: "summary" }],
        details: { localOnly: "中".repeat(25000) },
      },
    ],
  });
  const before = calls;
  await assert.rejects(async () => send("user", 25000), /上下文保护上限/);
  await assert.rejects(async () => send("toolResult", 25000), /上下文保护上限/);
  policy.memberTokenBudget = 1000;
  await assert.rejects(async () => send("user", 5), /累计额度不足/);
  assert.equal(calls, before);
  managed = false;
  assert.equal(session.settingsManager.getCompactionSettings(model).enabled, false);
  await send("user", 25000);
  assert.equal(calls, before + 1);
});
