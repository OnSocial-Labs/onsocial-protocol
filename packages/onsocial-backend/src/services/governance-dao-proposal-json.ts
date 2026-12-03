/**
 * Sputnik vote_counts are u128. Older wasm emits them as JSON numbers.
 * Integers past 2^53-1 must be quoted before JSON.parse or the weight is rounded.
 */

const VOTE_COUNTS_KEY = '"vote_counts"';

function quoteUnsafeIntegersInArrays(block: string): string {
  return block.replace(/\[([^\][]*)\]/g, (arrayLiteral, inner: string) => {
    if (/["{]/.test(inner)) return arrayLiteral;
    const quoted = inner.replace(
      /-?\d{16,}/g,
      (digits: string) => `"${digits}"`
    );
    return `[${quoted}]`;
  });
}

/** Quote 16+ digit integers inside each vote_counts object. Smaller counts stay numbers. */
export function quoteLargeVoteCountIntegers(raw: string): string {
  let result = '';
  let cursor = 0;

  while (cursor < raw.length) {
    const at = raw.indexOf(VOTE_COUNTS_KEY, cursor);
    if (at < 0) {
      result += raw.slice(cursor);
      break;
    }

    const brace = raw.indexOf('{', at + VOTE_COUNTS_KEY.length);
    if (brace < 0) {
      result += raw.slice(at);
      break;
    }

    let depth = 0;
    let end = brace;
    for (; end < raw.length; end += 1) {
      const ch = raw[end];
      if (ch === '{') depth += 1;
      else if (ch === '}') {
        depth -= 1;
        if (depth === 0) {
          end += 1;
          break;
        }
      }
    }

    result += raw.slice(cursor, at);
    result += quoteUnsafeIntegersInArrays(raw.slice(at, end));
    cursor = end;
  }

  return result;
}

export function parseDaoProposalViewJson(raw: string): unknown {
  return JSON.parse(quoteLargeVoteCountIntegers(raw)) as unknown;
}
