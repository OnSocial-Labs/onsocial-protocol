import { config } from '../../config/index.js';
import {
  NearAiTimeoutError,
  type NearAiClient,
  type NearAiCompletion,
  type SummaryUsage,
} from './thread-summary.js';

interface ChatCompletionBody {
  id?: unknown;
  model?: unknown;
  choices?: Array<{
    finish_reason?: unknown;
    message?: { content?: unknown };
  }>;
  usage?: {
    prompt_tokens?: unknown;
    completion_tokens?: unknown;
    total_tokens?: unknown;
  };
}

function usageFrom(body: ChatCompletionBody): SummaryUsage | null {
  if (!body.usage) return null;
  const read = (value: unknown): number | null =>
    typeof value === 'number' && Number.isFinite(value) ? value : null;
  return {
    promptTokens: read(body.usage.prompt_tokens),
    completionTokens: read(body.usage.completion_tokens),
    totalTokens: read(body.usage.total_tokens),
  };
}

/**
 * OpenAI-compatible NEAR AI Cloud chat completions.
 * No streaming. The key stays on the server.
 *
 * GLM Flash reasons by default. A tight max_tokens budget is spent on
 * `reasoning_content` first, so `content` comes back null with
 * finish_reason=length — Catch me up then toasts "Couldn't summarize".
 * Cap thinking and leave room for the JSON bullets.
 */
export function createNearAiClient(options?: {
  apiKey?: string;
  model?: string;
  baseUrl?: string;
  timeoutMs?: number;
  maxCompletionTokens?: number;
  thinkingTokenBudget?: number;
  fetchImpl?: typeof fetch;
}): NearAiClient {
  const apiKey = options?.apiKey ?? config.nearAiApiKey;
  const model = options?.model ?? config.nearAiModel;
  const baseUrl = (options?.baseUrl ?? config.nearAiBaseUrl).replace(/\/$/, '');
  const timeoutMs = options?.timeoutMs ?? config.threadSummaryTimeoutMs;
  const maxCompletionTokens =
    options?.maxCompletionTokens ?? config.threadSummaryMaxCompletionTokens;
  const thinkingTokenBudget =
    options?.thinkingTokenBudget ?? config.threadSummaryThinkingTokenBudget;
  const fetchImpl = options?.fetchImpl ?? fetch;

  return {
    async complete(messages): Promise<NearAiCompletion> {
      let response: Response;
      try {
        response = await fetchImpl(`${baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            model,
            messages,
            temperature: 0.2,
            // Prefer the modern completion cap; include legacy max_tokens too.
            max_completion_tokens: maxCompletionTokens,
            max_tokens: maxCompletionTokens,
            thinking_token_budget: thinkingTokenBudget,
            response_format: { type: 'json_object' },
            stream: false,
          }),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (error) {
        if (
          error instanceof Error &&
          (error.name === 'TimeoutError' || error.name === 'AbortError')
        ) {
          throw new NearAiTimeoutError();
        }
        throw error;
      }

      if (!response.ok) {
        throw new Error(`NEAR AI request failed (${response.status})`);
      }

      const body = (await response.json()) as ChatCompletionBody;
      const choice = body.choices?.[0];
      const content = choice?.message?.content;
      if (typeof content !== 'string' || !content.trim()) {
        const finish =
          typeof choice?.finish_reason === 'string'
            ? choice.finish_reason
            : 'unknown';
        throw new Error(
          `NEAR AI returned empty content (finish_reason=${finish})`
        );
      }
      return {
        content,
        id: typeof body.id === 'string' ? body.id : null,
        model: typeof body.model === 'string' ? body.model : model,
        usage: usageFrom(body),
      };
    },
  };
}
