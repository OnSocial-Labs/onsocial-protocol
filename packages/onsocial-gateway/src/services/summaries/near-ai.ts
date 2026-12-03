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
  choices?: Array<{ message?: { content?: unknown } }>;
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
 */
export function createNearAiClient(options?: {
  apiKey?: string;
  model?: string;
  baseUrl?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}): NearAiClient {
  const apiKey = options?.apiKey ?? config.nearAiApiKey;
  const model = options?.model ?? config.nearAiModel;
  const baseUrl = (options?.baseUrl ?? config.nearAiBaseUrl).replace(/\/$/, '');
  const timeoutMs = options?.timeoutMs ?? config.threadSummaryTimeoutMs;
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
            max_tokens: 400,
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
      const content = body.choices?.[0]?.message?.content;
      return {
        content: typeof content === 'string' ? content : '',
        id: typeof body.id === 'string' ? body.id : null,
        model: typeof body.model === 'string' ? body.model : model,
        usage: usageFrom(body),
      };
    },
  };
}
