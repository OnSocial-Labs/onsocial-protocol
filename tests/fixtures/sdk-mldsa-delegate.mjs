// Builds ML-DSA-65 NEP-366 delegates with the SDK that ships in this repo.
// The sandbox and the vector pin pass the seed and delegate fields on stdin.

import { ml_dsa65 } from '../../packages/onsocial-sdk/node_modules/@noble/post-quantum/ml-dsa.js';
import {
  buildSignedDelegate,
  generateMlDsa65KeyFromSeed,
} from '../../packages/onsocial-sdk/dist/advanced/index.js';

const chunks = [];
for await (const chunk of process.stdin) chunks.push(chunk);
const input = JSON.parse(Buffer.concat(chunks).toString('utf8'));

function hex(bytes) {
  return Buffer.from(bytes).toString('hex');
}

const seed = Buffer.from(String(input.seedHex ?? ''), 'hex');
if (seed.length !== 32) {
  throw new Error(`seedHex must be 32 bytes, got ${seed.length}`);
}

const key = await generateMlDsa65KeyFromSeed(new Uint8Array(seed));

if (input.sign === false) {
  let nearSignatureValid = null;
  if (input.verifySignatureHex && input.verifyMessageHex) {
    const raw = ml_dsa65.keygen(new Uint8Array(seed)).publicKey;
    nearSignatureValid = ml_dsa65.verify(
      Buffer.from(String(input.verifySignatureHex), 'hex'),
      Buffer.from(String(input.verifyMessageHex), 'hex'),
      raw
    );
  }
  process.stdout.write(
    JSON.stringify({
      publicKey: key.publicKey,
      seedB64u: key.secretSeedB64u,
      rejectHash: null,
      execute: null,
      addKey: null,
      deleteKey: null,
      nearSignatureValid,
    })
  );
  process.exit(0);
}

async function signed(actions, tamper) {
  const result = await buildSignedDelegate({
    senderId: input.senderId,
    receiverId: input.receiverId,
    actions,
    nonce: input.nonce,
    maxBlockHeight: input.maxBlockHeight,
    sessionPublicKey: key.publicKey,
    sign: key.sign,
  });
  const bytes = new Uint8Array(result.bytes);
  if (tamper) bytes[bytes.length - 1] ^= 0xff;
  return {
    base64: Buffer.from(bytes).toString('base64'),
    hex: hex(bytes),
  };
}

let rejectHash = null;
try {
  await buildSignedDelegate({
    senderId: input.senderId,
    receiverId: input.receiverId,
    actions: [],
    nonce: input.nonce,
    maxBlockHeight: input.maxBlockHeight,
    sessionPublicKey: 'ml-dsa-65-hash:11111111111111111111111111111111',
    sign: key.sign,
  });
} catch (error) {
  rejectHash = error instanceof Error ? error.message : String(error);
}

const execute = await signed(
  [
    {
      type: 'FunctionCall',
      methodName: input.methodName,
      args: input.argsJson,
      gas: input.gas,
      deposit: input.deposit,
    },
  ],
  input.tamper === true
);

let addKey = null;
let deleteKey = null;
if (input.encodeKeyActions === true) {
  addKey = await signed(
    [
      {
        type: 'AddKey',
        publicKey: key.publicKey,
        accessKey: {
          nonce: 0,
          permission: {
            type: 'FunctionCall',
            allowance: null,
            receiverId: input.receiverId,
            methodNames: [input.methodName],
          },
        },
      },
    ],
    false
  );
  deleteKey = await signed(
    [{ type: 'DeleteKey', publicKey: key.publicKey }],
    false
  );
}

process.stdout.write(
  JSON.stringify({
    publicKey: key.publicKey,
    seedB64u: key.secretSeedB64u,
    rejectHash,
    execute,
    addKey,
    deleteKey,
  })
);
