import { convertToLlm, estimateTokens, type AgentSession } from "@earendil-works/pi-coding-agent";

export interface SessionContextPolicy {
  maxInputTokens: number;
  compactAtPercent: number;
  memberTokenBudget?: number | undefined;
}

// Leave room for an answer even when the user selects a larger limit than the model supports.
export function contextLimits(policy: SessionContextPolicy, window: number) {
  if (
    !Number.isSafeInteger(window) ||
    window < 2 ||
    !Number.isSafeInteger(policy.maxInputTokens) ||
    policy.maxInputTokens < 1 ||
    !Number.isInteger(policy.compactAtPercent) ||
    policy.compactAtPercent < 1 ||
    policy.compactAtPercent >= 100
  )
    throw new Error("上下文保护设置或模型窗口无效，已停止请求。请检查课题设置。");
  const limit = Math.min(
    policy.maxInputTokens,
    window - Math.max(1, Math.min(4096, Math.ceil(window / 8))),
  );
  return { limit, threshold: Math.max(1, Math.floor((limit * policy.compactAtPercent) / 100)) };
}

// Providers use different tokenizers. Use UTF-8 bytes as a deliberately conservative
// admission estimate, including tool declarations, tool results and inline media.
// Stop counting as soon as a request cannot fit. Never log the request.
type InputMessage = { role: string; content?: unknown };
function messageBytes(message: InputMessage): number {
  // Pi retains the tool's application-only details beside content. Providers send the content once.
  const projected =
    message.role === "toolResult" && "details" in message
      ? Object.fromEntries(Object.entries(message).filter(([key]) => key !== "details"))
      : message;
  return Buffer.byteLength(JSON.stringify(projected), "utf8") + 16;
}

function inputAllowance(messages: readonly InputMessage[], cutoff: number): number {
  let size = 256;
  for (const message of messages) {
    size += messageBytes(message);
    if (size >= cutoff) break;
  }
  return size;
}

/** Pi checks the prior reply before a new prompt is appended. A restored, already
 * compacted session can still need a shorter tail to admit the incoming research handoff. */
export async function compactBeforeManagedPrompt(
  session: AgentSession,
  policy: SessionContextPolicy,
  incoming: InputMessage,
): Promise<void> {
  const model = session.routedModel?.model ?? session.model;
  if (!model) return;
  const { limit } = contextLimits(policy, model.contextWindow);
  const history = convertToLlm(session.sessionManager.buildSessionProjection().messages);
  if (
    !history.some((message) => message.role === "assistant" && message.stopReason !== "error") ||
    inputAllowance([...history, incoming], limit + 1) <= limit ||
    inputAllowance(
      [...history.filter((message) => message.role === "system"), incoming],
      limit + 1,
    ) > limit
  )
    return;
  // A previous Pi version may have retained a tail that exceeds the current allowance.
  // Pi needs a new entry after a checkpoint to compact again. This marker has no model content.
  if (session.sessionManager.getBranch().at(-1)?.type === "compaction")
    session.sessionManager.appendCustomEntry("research-context-preflight");
  // The installed stream guard also reserves and counts the native summary request.
  await session.compact();
}

const installed = new WeakSet<AgentSession>();
export function installSessionContextPolicy(
  session: AgentSession,
  read: () => SessionContextPolicy | undefined,
) {
  if (installed.has(session)) return;
  installed.add(session);
  const settings = session.settingsManager;
  const originalSettings = settings.getCompactionSettings.bind(settings);
  const originalWarming = settings.getCacheWarmingMode.bind(settings);
  settings.getCacheWarmingMode = () => (read() ? "off" : originalWarming());
  settings.getCompactionSettings = (selection) => {
    const base = originalSettings(selection);
    const policy = read();
    const model = session.routedModel?.model ?? session.model;
    if (!policy || !model) return base;
    const { threshold } = contextLimits(policy, model.contextWindow);
    const projection = session.sessionManager.buildSessionProjection();
    // Only reducible history can benefit from an early summary. Large fixed tool schemas
    // and a first oversized prompt must not cause repeated paid compaction attempts.
    const messages = convertToLlm(projection.messages);
    const history = messages.filter((message) => message.role !== "system");
    const early =
      history.some((message) => message.role === "assistant") &&
      inputAllowance(history, threshold / 3) >= threshold / 3 &&
      inputAllowance(messages, threshold) >= threshold;
    let keepRecentTokens = Math.min(base.keepRecentTokens, Math.max(1, Math.floor(threshold / 8)));
    if (early) {
      // Pi chooses its retained tail in estimated tokens. Chinese text and signed tool calls
      // can occupy many more serialized bytes. Size that same tail against our admission unit.
      let bytes = 0;
      let tokens = 0;
      for (let i = history.length - 1; i >= 0; i--) {
        const message = history[i]!;
        bytes += messageBytes(message);
        if (bytes > threshold / 3) break;
        tokens += estimateTokens(message);
        if (tokens >= keepRecentTokens) break;
      }
      keepRecentTokens = Math.max(1, Math.min(keepRecentTokens, tokens));
    }
    // Pi tests usage > window - reserve before each turn (including tool continuations).
    // Trigger early when byte-based admission would otherwise block compressible history.
    return {
      enabled: true,
      reserveTokens: model.contextWindow - (early ? 0 : threshold - 1),
      keepRecentTokens,
    };
  };

  const originalStream = session.agent.streamFunction.bind(session.agent);
  let settled = 0;
  let pending = 0;
  session.agent.streamFunction = async (model, context, options) => {
    const policy = read();
    if (!policy) return originalStream(model, context, options);
    const { limit } = contextLimits(policy, model.contextWindow);
    const input = inputAllowance(context.messages, limit + 1);
    if (input > limit)
      throw new Error(
        `单次输入超过上下文保护上限（${limit} Token），已停止发送。请缩小本次材料或工具结果后再试。`,
      );
    const observed = session.getSessionStats().tokens.total;
    settled = Math.max(settled, observed);
    const remaining = (policy.memberTokenBudget ?? Infinity) - settled - pending;
    const output = Math.min(
      options?.maxTokens ?? model.maxTokens,
      model.maxTokens,
      model.contextWindow - input,
      remaining - input,
    );
    if (!Number.isFinite(output) || output < 1)
      throw new Error("成员累计额度不足以容纳本次输入和回复，已停止发送。");
    // The legacy Codex transport omits max_output_tokens. Allow it only when the
    // remaining member budget could cover the model's entire possible response.
    const reserveOutput =
      model.api === "openai-codex-responses"
        ? Math.min(model.maxTokens, model.contextWindow - input)
        : output;
    if (input + reserveOutput > remaining)
      throw new Error("旧版 Codex 无法限制本次回复长度，成员剩余额度不足，已停止发送。");
    const reservation = input + reserveOutput;
    pending += reservation;
    try {
      const stream = await originalStream(model, context, { ...options, maxTokens: output });
      // Parallel summary requests share the same reservations. An unknown outcome
      // keeps its reservation charged for the lifetime of this session.
      void stream
        .result()
        .then(
          (message) => {
            const u = message.usage;
            const usage = u.input + u.output + u.cacheRead + u.cacheWrite;
            settled += usage || reservation;
          },
          () => {
            settled += reservation;
          },
        )
        .finally(() => {
          pending -= reservation;
        });
      return stream;
    } catch (error) {
      pending -= reservation;
      settled += reservation;
      throw error;
    }
  };
}
