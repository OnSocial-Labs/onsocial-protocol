import { describe, expect, it, vi } from 'vitest';
import { createNearAiClient } from '../../src/services/summaries/near-ai.js';
import { NearAiTimeoutError } from '../../src/services/summaries/thread-summary.js';

describe('NEAR AI client', () => {
  it('posts chat completions with room for reasoning and JSON bullets', async () => {
    const fetchImpl = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          id: 'chatcmpl-live',
          model: 'z-ai/glm-5.3-flash',
          choices: [{ message: { content: '{"bullets":[]}' } }],
          usage: { prompt_tokens: 4, completion_tokens: 2, total_tokens: 6 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    const client = createNearAiClient({
      apiKey: 'secret-key',
      model: 'z-ai/glm-5.3-flash',
      baseUrl: 'https://cloud-api.near.ai/v1',
      timeoutMs: 5_000,
      maxCompletionTokens: 1_024,
      thinkingTokenBudget: 256,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    const completion = await client.complete([
      { role: 'user', content: 'data' },
    ]);

    expect(completion.id).toBe('chatcmpl-live');
    expect(completion.content).toBe('{"bullets":[]}');
    expect(completion.usage).toEqual({
      promptTokens: 4,
      completionTokens: 2,
      totalTokens: 6,
    });
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://cloud-api.near.ai/v1/chat/completions');
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer secret-key');
    const body = JSON.parse(String(init.body)) as {
      stream?: boolean;
      model?: string;
      max_tokens?: number;
      max_completion_tokens?: number;
      thinking_token_budget?: number;
      response_format?: { type?: string };
    };
    expect(body.stream).toBe(false);
    expect(body.model).toBe('z-ai/glm-5.3-flash');
    expect(body.max_completion_tokens).toBe(1_024);
    expect(body.max_tokens).toBe(1_024);
    expect(body.thinking_token_budget).toBe(256);
    expect(body.response_format).toEqual({ type: 'json_object' });
  });

  it('rejects an empty content payload that reasoning burned through', async () => {
    const fetchImpl = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          id: 'chatcmpl-empty',
          model: 'z-ai/glm-5.3-flash',
          choices: [
            {
              finish_reason: 'length',
              message: { content: null, reasoning_content: 'thinking…' },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    const client = createNearAiClient({
      apiKey: 'secret-key',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    await expect(
      client.complete([{ role: 'user', content: 'data' }])
    ).rejects.toThrow(/empty content \(finish_reason=length\)/);
  });

  it('turns an aborted fetch into a timeout error', async () => {
    const fetchImpl = vi.fn(async () => {
      const error = new Error('timed out');
      error.name = 'TimeoutError';
      throw error;
    });
    const client = createNearAiClient({
      apiKey: 'secret-key',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    await expect(
      client.complete([{ role: 'user', content: 'data' }])
    ).rejects.toBeInstanceOf(NearAiTimeoutError);
  });
});
