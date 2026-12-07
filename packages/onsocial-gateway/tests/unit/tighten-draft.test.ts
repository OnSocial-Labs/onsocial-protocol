import { describe, expect, it, vi } from 'vitest';
import {
  NearAiTimeoutError,
  type NearAiClient,
} from '../../src/services/summaries/thread-summary.js';
import {
  TIGHTEN_SYSTEM_PROMPT,
  TIGHTEN_TEXT_MAX_LENGTH,
  normalizeTightenInput,
  tightenDraft,
} from '../../src/services/summaries/tighten-draft.js';

function clientWith(
  complete: NearAiClient['complete']
): NearAiClient {
  return { complete };
}

describe('normalizeTightenInput', () => {
  it('trims and accepts a normal draft', () => {
    expect(normalizeTightenInput('  hello world  ')).toBe('hello world');
  });

  it('rejects empty or overlong drafts', () => {
    expect(normalizeTightenInput('')).toBeNull();
    expect(normalizeTightenInput('   ')).toBeNull();
    expect(normalizeTightenInput(null)).toBeNull();
    expect(
      normalizeTightenInput('x'.repeat(TIGHTEN_TEXT_MAX_LENGTH + 1))
    ).toBeNull();
  });
});

describe('tightenDraft', () => {
  it('returns unavailable when the API key is missing', async () => {
    const result = await tightenDraft('Ship Friday.', {
      apiKey: '',
      model: 'test-model',
      client: clientWith(async () => {
        throw new Error('should not run');
      }),
    });
    expect(result.outcome).toBe('unavailable');
    expect(result.status).toBe(503);
    expect(result.code).toBe('tighten_unavailable');
  });

  it('returns the polished text on ok', async () => {
    const complete = vi.fn(async () => ({
      content: JSON.stringify({ text: 'Ship on Friday.' }),
      id: 'cmpl-1',
      model: 'test-model',
      usage: { promptTokens: 4, completionTokens: 3, totalTokens: 7 },
    }));
    const result = await tightenDraft('  Ship Friday.  ', {
      apiKey: 'key',
      model: 'test-model',
      client: clientWith(complete),
    });
    expect(result.outcome).toBe('ok');
    expect(result.status).toBe(200);
    expect(result.text).toBe('Ship on Friday.');
    expect(complete).toHaveBeenCalledWith([
      { role: 'system', content: TIGHTEN_SYSTEM_PROMPT },
      { role: 'user', content: 'Ship Friday.' },
    ]);
  });

  it('maps empty model JSON to invalid', async () => {
    const result = await tightenDraft('Ship Friday.', {
      apiKey: 'key',
      model: 'test-model',
      client: clientWith(async () => ({
        content: JSON.stringify({ text: '   ' }),
        id: 'cmpl-2',
        model: 'test-model',
        usage: null,
      })),
    });
    expect(result.outcome).toBe('invalid');
    expect(result.status).toBe(502);
    expect(result.code).toBe('tighten_invalid');
  });

  it('maps timeout errors', async () => {
    const result = await tightenDraft('Ship Friday.', {
      apiKey: 'key',
      model: 'test-model',
      client: clientWith(async () => {
        throw new NearAiTimeoutError();
      }),
    });
    expect(result.outcome).toBe('timeout');
    expect(result.status).toBe(504);
    expect(result.code).toBe('tighten_timeout');
  });
});
