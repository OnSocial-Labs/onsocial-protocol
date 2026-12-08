import { describe, expect, it, vi } from 'vitest';
import {
  NearAiTimeoutError,
  type NearAiClient,
} from '../../src/services/summaries/thread-summary.js';
import {
  CLARIFY_SYSTEM_PROMPT,
  SHARPEN_SYSTEM_PROMPT,
  TIGHTEN_SYSTEM_PROMPT,
  TIGHTEN_TEXT_MAX_LENGTH,
  craftSystemPrompt,
  normalizeTightenInput,
  normalizeTightenMode,
  tightenDraft,
} from '../../src/services/summaries/tighten-draft.js';

function clientWith(complete: NearAiClient['complete']): NearAiClient {
  return { complete };
}

describe('normalizeTightenMode', () => {
  it('defaults unknown modes to tighten', () => {
    expect(normalizeTightenMode('sharpen')).toBe('sharpen');
    expect(normalizeTightenMode('clarify')).toBe('clarify');
    expect(normalizeTightenMode('tighten')).toBe('tighten');
    expect(normalizeTightenMode(undefined)).toBe('tighten');
    expect(normalizeTightenMode('nope')).toBe('tighten');
  });
});

describe('craftSystemPrompt', () => {
  it('picks tighten, sharpen, or clarify prompts', () => {
    expect(craftSystemPrompt('tighten')).toBe(TIGHTEN_SYSTEM_PROMPT);
    expect(craftSystemPrompt('sharpen')).toBe(SHARPEN_SYSTEM_PROMPT);
    expect(craftSystemPrompt('clarify')).toBe(CLARIFY_SYSTEM_PROMPT);
  });
});

describe('TIGHTEN_SYSTEM_PROMPT', () => {
  it('locks a lean shorten-only job with shared guardrails', () => {
    expect(TIGHTEN_SYSTEM_PROMPT).toContain(
      'Make it shorter without losing meaning'
    );
    expect(TIGHTEN_SYSTEM_PROMPT).toContain('Cut filler, repetition');
    expect(TIGHTEN_SYSTEM_PROMPT).toContain('Do not rewrite for bite');
    expect(TIGHTEN_SYSTEM_PROMPT).toContain('Never translate');
    expect(TIGHTEN_SYSTEM_PROMPT).toContain('@handles');
    expect(TIGHTEN_SYSTEM_PROMPT).toContain('Never use em dashes');
    expect(TIGHTEN_SYSTEM_PROMPT).toContain(
      'Prefer a useful small edit for this job'
    );
  });
});

describe('SHARPEN_SYSTEM_PROMPT', () => {
  it('locks a lean hit-harder job without inventing claims', () => {
    expect(SHARPEN_SYSTEM_PROMPT).toContain('Make it hit harder');
    expect(SHARPEN_SYSTEM_PROMPT).toContain('stronger word choice and rhythm');
    expect(SHARPEN_SYSTEM_PROMPT).toContain(
      'do not invent or strengthen claims'
    );
    expect(SHARPEN_SYSTEM_PROMPT).toContain('Do not trim for brevity alone');
    expect(SHARPEN_SYSTEM_PROMPT).toContain('Do not untangle muddled meaning');
    expect(SHARPEN_SYSTEM_PROMPT).toContain('Never use em dashes');
  });
});

describe('CLARIFY_SYSTEM_PROMPT', () => {
  it('locks a lean sense-repair job without bite or append notes', () => {
    expect(CLARIFY_SYSTEM_PROMPT).toContain('Make the message easy to follow');
    expect(CLARIFY_SYSTEM_PROMPT).toContain(
      'Untangle unclear or broken lines'
    );
    expect(CLARIFY_SYSTEM_PROMPT).toContain('Do not cut for brevity');
    expect(CLARIFY_SYSTEM_PROMPT).toContain('Do not add bite');
    expect(CLARIFY_SYSTEM_PROMPT).toContain(
      'Do not append notes after the post'
    );
    expect(CLARIFY_SYSTEM_PROMPT).toContain('Never use em dashes');
  });
});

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

  it('uses the sharpen prompt when mode is sharpen', async () => {
    const complete = vi.fn(async () => ({
      content: JSON.stringify({ text: 'Ship Friday.' }),
      id: 'cmpl-s',
      model: 'test-model',
      usage: null,
    }));
    await tightenDraft('Ship Friday.', {
      apiKey: 'key',
      model: 'test-model',
      mode: 'sharpen',
      client: clientWith(complete),
    });
    expect(complete).toHaveBeenCalledWith([
      { role: 'system', content: SHARPEN_SYSTEM_PROMPT },
      { role: 'user', content: 'Ship Friday.' },
    ]);
  });

  it('uses the clarify prompt when mode is clarify', async () => {
    const complete = vi.fn(async () => ({
      content: JSON.stringify({ text: 'Ship Friday.' }),
      id: 'cmpl-c',
      model: 'test-model',
      usage: null,
    }));
    await tightenDraft('Ship Friday.', {
      apiKey: 'key',
      model: 'test-model',
      mode: 'clarify',
      client: clientWith(complete),
    });
    expect(complete).toHaveBeenCalledWith([
      { role: 'system', content: CLARIFY_SYSTEM_PROMPT },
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
