import { resolveScarcesTarget } from '../compose/shared.js';
import { rpcQuery } from '../../rpc/index.js';

interface CallFunctionResult {
  result: number[];
  error?: unknown;
}

export async function scarcesTokenOwnerId(
  tokenId: string
): Promise<string | null> {
  const id = tokenId.trim();
  if (!id) return null;
  try {
    const raw = await rpcQuery<CallFunctionResult>({
      request_type: 'call_function',
      account_id: resolveScarcesTarget(),
      method_name: 'get_token_status',
      args_base64: Buffer.from(
        JSON.stringify({ token_id: id }),
        'utf8'
      ).toString('base64'),
      finality: 'final',
    });
    if (!Array.isArray(raw.result) || raw.result.length === 0) return null;
    const parsed = JSON.parse(Buffer.from(raw.result).toString('utf8')) as {
      owner_id?: string;
    };
    const owner = parsed.owner_id?.trim();
    return owner || null;
  } catch {
    return null;
  }
}
