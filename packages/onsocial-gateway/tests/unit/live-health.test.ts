import { describe, expect, it } from 'vitest';
import {
  INDEXER_AT_TIP_LAG,
  deriveIndexerLiveStatus,
  deriveProtocolUpdateNeeded,
  deriveRpcLiveStatus,
  parseHasuraCursorBlock,
  parseStatusHead,
  parseStatusProtocol,
  parseStatusVersion,
} from '../../src/services/live-health.js';

describe('live health', () => {
  it('reads the indexer cursor from a Hasura SQL result', () => {
    expect(
      parseHasuraCursorBlock({
        result: [['block_num'], ['274214046']],
      })
    ).toBe(274214046);
    expect(parseHasuraCursorBlock({ result: [['block_num']] })).toBeNull();
  });

  it('reads the chain head and protocol from a NEAR status result', () => {
    const result = {
      protocol_version: 88,
      sync_info: { latest_block_height: 274214050 },
    };
    expect(parseStatusHead(result)).toBe(274214050);
    expect(parseStatusProtocol(result)).toBe(88);
    expect(parseStatusProtocol({ protocol_version: 0 })).toBeNull();
  });

  it('reads a populated nearcore version and rejects blank or malformed status', () => {
    expect(
      parseStatusVersion({
        version: {
          version: '  2.15.0-rc.1  ',
          build: 'onsocial-indexer-0.1.0',
          commit: 'e51199ed00b4a916e02cac7f54d062cffb2a62b7',
        },
      })
    ).toBe('2.15.0-rc.1');
    expect(parseStatusVersion({ version: { version: '   ' } })).toBeNull();
    expect(parseStatusVersion({ version: { version: '' } })).toBeNull();
    expect(parseStatusVersion({ version: '2.15.0-rc.1' })).toBeNull();
    expect(parseStatusVersion({ version: { version: 215 } })).toBeNull();
    expect(parseStatusVersion(null)).toBeNull();
    expect(parseStatusVersion({})).toBeNull();
  });

  it('treats a small lag as at tip and a real gap as catching up', () => {
    expect(
      deriveIndexerLiveStatus({ cursor: 100, head: 100 + INDEXER_AT_TIP_LAG })
    ).toMatchObject({ status: 'up', lagBlocks: INDEXER_AT_TIP_LAG });
    expect(deriveIndexerLiveStatus({ cursor: 100, head: 140 })).toMatchObject({
      status: 'degraded',
      lagBlocks: 40,
    });
    expect(deriveIndexerLiveStatus({ cursor: null, head: 140 }).status).toBe(
      'down'
    );
  });

  it('calls a protocol gap an update even when the cursor looks caught up', () => {
    expect(
      deriveProtocolUpdateNeeded({ nodeProtocol: 87, chainProtocol: 88 })
    ).toBe(true);
    expect(
      deriveProtocolUpdateNeeded({ nodeProtocol: 88, chainProtocol: 88 })
    ).toBe(false);
    expect(
      deriveIndexerLiveStatus({
        cursor: 100,
        head: 110,
        updateNeeded: true,
      })
    ).toMatchObject({ status: 'degraded', updateNeeded: true, lagBlocks: 10 });
  });

  it('marks RPC up only when the primary answered', () => {
    expect(deriveRpcLiveStatus(true, true)).toBe('up');
    expect(deriveRpcLiveStatus(true, false)).toBe('degraded');
    expect(deriveRpcLiveStatus(false, true)).toBe('down');
  });
});
