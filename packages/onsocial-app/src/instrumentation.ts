export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === 'edge') return;
  const { bindAppServerNearRpc } = await import('@/lib/app-near-rpc-transport');
  const { getActiveServerNearRpc } = await import('@/server/near-rpc-bff');
  bindAppServerNearRpc(getActiveServerNearRpc);
}
