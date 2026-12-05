import { buildSetKeyPermissionAction } from '../../packages/onsocial-sdk/src/advanced/actions.ts';

const [publicKey, path, expiresAtMs] = process.argv.slice(2);
const action = buildSetKeyPermissionAction({
  publicKey,
  path,
  level: 1,
  expiresAtMs,
});
process.stdout.write(`${JSON.stringify(action)}\n`);
