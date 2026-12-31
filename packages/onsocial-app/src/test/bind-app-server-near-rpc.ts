import { bindAppServerNearRpc } from '@/lib/app-near-rpc-transport';
import { getActiveServerNearRpc } from '@/server/near-rpc-bff';

bindAppServerNearRpc(getActiveServerNearRpc);
