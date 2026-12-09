import { expect, test } from "@playwright/test";
import type {
  ExtensionAPI,
  ExtensionContext,
  ToolResultEvent,
  ToolResultEventResult,
} from "@earendil-works/pi-coding-agent";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createResearchGroupExtension } from "../../electron/research-group/runtime-extension";

type ResultHook = (
  event: ToolResultEvent,
  context: ExtensionContext,
) => Promise<ToolResultEventResult | void>;

async function watchSavedMarkdown(cwd: string, scope = "none") {
  let handler: ResultHook | undefined;
  await createResearchGroupExtension(async () => ({ scope }))({
    registerTool: () => {},
    on: (name: string, hook: ResultHook) => {
      if (name === "tool_result") handler = hook;
    },
  } as unknown as ExtensionAPI);
  if (!handler) throw Error("Missing production tool_result handler");
  const onResult = handler;
  return (
    toolName: "edit" | "write",
    input: Record<string, unknown>,
    content: ToolResultEvent["content"],
  ) =>
    onResult(
      {
        type: "tool_result",
        toolName,
        input,
        content,
        details: undefined,
        structuredContent: { stored: true },
        isError: false,
        toolCallId: "saved",
      },
      { cwd } as ExtensionContext,
    );
}

test("a Pi write and short edit to an ordinarily named paper keep their result and review the actual saved version", async () => {
  const { createEditTool, createWriteTool } = await import("@earendil-works/pi-coding-agent");
  const cwd = await mkdtemp(join(tmpdir(), "education-write-feedback-"));
  const receive = await watchSavedMarkdown(cwd);
  const file = "论文.md";
  const stageLog = "经阶段审阅接受有限探索范围继续分析。";
  const toolLog = "相关调用被拒、未生成结果。";
  const input = { path: file, content: "# 高中学生的成绩变化\n\n## 抽样\n" + stageLog };
  const write = await createWriteTool(cwd).execute("write", input);
  const returned = await receive("write", input, write.content);
  expect(returned?.content?.slice(0, -1)).toEqual(write.content);
  expect(returned?.content?.at(-1)).toMatchObject({
    text: expect.stringContaining("stage-decision"),
  });
  expect(returned?.structuredContent).toEqual({ stored: true });
  const edit = createEditTool(cwd);
  const replacement = { path: file, edits: [{ oldText: stageLog, newText: toolLog }] };
  const changed = await edit.execute("short-edit", replacement);
  const reviewed = await receive("edit", replacement, changed.content);
  expect(reviewed?.content?.slice(0, -1)).toEqual(changed.content);
  const notice = reviewed?.content?.at(-1);
  expect(notice).toMatchObject({ text: expect.stringContaining("tool-execution") });
  expect(notice).not.toMatchObject({ text: expect.stringContaining("stage-decision") });
  expect(reviewed?.structuredContent).toEqual({ stored: true });
  const fix = {
    path: file,
    edits: [{ oldText: toolLog, newText: "未实施比较，无法估计组间差异。" }],
  };
  const repaired = await edit.execute("repair", fix);
  expect(await receive("edit", fix, repaired.content)).toBeUndefined();
  expect(await readFile(join(cwd, file), "utf8")).toContain(fix.edits[0]!.newText);
});

test("edits can identify an educational manuscript past its header without adding feedback to unrelated edits", async () => {
  const { createEditTool } = await import("@earendil-works/pi-coding-agent");
  const cwd = await mkdtemp(join(tmpdir(), "education-edit-topic-"));
  const file = "稿件.md";
  const oldText = "末尾原文";
  await writeFile(join(cwd, file), "# 章节一\n" + "待整理材料。\n".repeat(800) + oldText);
  const edit = createEditTool(cwd);
  const input = {
    path: file,
    edits: [{ oldText, newText: "研究设计考察学生解释。相关调用被拒、未生成结果。" }],
  };
  const changed = await edit.execute("late-edit", input);
  const receive = await watchSavedMarkdown(cwd);
  const reviewed = await receive("edit", input, changed.content);
  expect(reviewed?.content?.at(-1)).toMatchObject({
    text: expect.stringContaining("tool-execution"),
  });
  const managed = await watchSavedMarkdown(cwd, "research-group");
  expect(await managed("edit", input, changed.content)).toBeUndefined();

  const other = "软件说明.md";
  await writeFile(join(cwd, other), "# 机器学习论文复现\n" + oldText);
  const unrelated = { path: other, edits: [{ oldText, newText: "相关调用被拒、未生成结果。" }] };
  const result = await edit.execute("ordinary-edit", unrelated);
  expect(await receive("edit", unrelated, result.content)).toBeUndefined();
  expect(await readFile(join(cwd, other), "utf8")).toContain(unrelated.edits[0]!.newText);
});
