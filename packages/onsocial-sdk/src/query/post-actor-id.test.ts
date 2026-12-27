import { describe, expect, it, vi } from 'vitest';
import { OnSocial } from '../client.js';
import {
  FEED_POST_ROW_FIELDS,
  POST_ROW_FIELDS,
  isActorIdUnavailableError,
  stripPostActorIdField,
} from './_shared.js';
import { GraphQLValidationError } from './_shared.js';

function makeOsWithGraph(handler: (body: Record<string, unknown>) => unknown) {
  const fetch = vi
    .fn()
    .mockImplementation((_input: unknown, init?: RequestInit) => {
      const rawBody = typeof init?.body === 'string' ? init.body : '{}';
      const body = JSON.parse(rawBody) as Record<string, unknown>;
      const responseBody = handler(body);
      return Promise.resolve({
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: () => Promise.resolve(responseBody),
        text: () => Promise.resolve(JSON.stringify(responseBody)),
      });
    });
  const os = new OnSocial({
    gatewayUrl: 'https://g.test',
    fetch,
    apiKey: 'test-key',
  });
  return { os, fetch };
}

const groupRow = {
  accountId: 'alice.near',
  postId: 'g1',
  value: '{}',
  blockHeight: 1,
  blockTimestamp: 0,
  groupId: 'dao',
  isGroupContent: true,
};

describe('POST_ROW_FIELDS actorId', () => {
  it('selects actorId on postsCurrent fields and leaves feed fields unchanged', () => {
    expect(POST_ROW_FIELDS).toContain('actorId');
    expect(FEED_POST_ROW_FIELDS).not.toContain('actorId');
  });

  it('strips actorId and detects Hasura schema-miss errors', () => {
    expect(stripPostActorIdField(`{ ${POST_ROW_FIELDS} }`)).not.toContain(
      'actorId'
    );
    expect(
      isActorIdUnavailableError(
        new GraphQLValidationError(
          'field "actorId" not found in type: \'posts_current\'',
          [{ message: 'field "actorId" not found in type: \'posts_current\'' }]
        )
      )
    ).toBe(true);
  });

  it('retries group postsCurrent without actorId when Hasura has not synced the column', async () => {
    const actorError = {
      errors: [
        { message: 'field "actorId" not found in type: \'posts_current\'' },
      ],
      data: null,
    };
    const { os, fetch } = makeOsWithGraph((body) => {
      const query = String(body.query ?? '');
      if (query.includes('actorId')) return actorError;
      return { data: { postsCurrent: [groupRow] } };
    });

    const page = await os.query.groups.feed({ groupId: 'dao', limit: 5 });
    expect(page.items).toHaveLength(1);
    expect(fetch).toHaveBeenCalledTimes(2);
    const first = JSON.parse(String(fetch.mock.calls[0][1].body));
    const retry = JSON.parse(String(fetch.mock.calls[1][1].body));
    expect(first.query).toContain('actorId');
    expect(retry.query).not.toContain('actorId');
    expect(retry.query).toContain('postsCurrent');

    await os.query.groups.feed({ groupId: 'dao', limit: 5 });
    expect(fetch).toHaveBeenCalledTimes(3);
    const latched = JSON.parse(String(fetch.mock.calls[2][1].body));
    expect(latched.query).not.toContain('actorId');
  });

  it('retries feed postsCurrent fallback without actorId', async () => {
    const { os, fetch } = makeOsWithGraph((body) => {
      const query = String(body.query ?? '');
      if (query.includes('feedHot') || query.includes('postsFeed')) {
        return {
          errors: [
            {
              message: 'field "postsFeed" not found in type: \'query_root\'',
            },
          ],
          data: null,
        };
      }
      if (query.includes('postsCurrent') && query.includes('actorId')) {
        return {
          errors: [
            {
              message: 'field "actorId" not found in type: \'posts_current\'',
            },
          ],
          data: null,
        };
      }
      if (query.includes('postsCurrent')) {
        return { data: { postsCurrent: [groupRow] } };
      }
      return { data: {} };
    });

    const page = await os.query.feed.recent({ limit: 5 });
    expect(page.items).toHaveLength(1);
    const queries = fetch.mock.calls.map(
      (call) => JSON.parse(String(call[1].body)).query as string
    );
    expect(queries.some((query) => query.includes('postsCurrent'))).toBe(true);
    expect(
      queries.some(
        (query) => query.includes('postsCurrent') && !query.includes('actorId')
      )
    ).toBe(true);
  });
});
