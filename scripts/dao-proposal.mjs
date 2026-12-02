#!/usr/bin/env node

import fs from 'fs';
import os from 'os';
import path from 'path';
import { Account } from '@near-js/accounts';
import { UnencryptedFileSystemKeyStore } from '@near-js/keystores-node';
import { JsonRpcProvider } from '@near-js/providers';
import { KeyPairSigner } from '@near-js/signers';

function fail(message) {
  console.error(message);
  process.exit(1);
}

function usage(exitCode = 0) {
  const output = exitCode === 0 ? console.log : console.error;
  output(
    [
      'Usage:',
      '  node scripts/dao-proposal.mjs add --dao <dao-account> --signer <account> --file <proposal.json>',
      '  node scripts/dao-proposal.mjs vote-approve --dao <dao-account> --signer <account> --file <proposal.json> --id <proposal-id>',
      '  node scripts/dao-proposal.mjs vote-reject --dao <dao-account> --signer <account> --file <proposal.json> --id <proposal-id>',
      '',
      'Optional environment variables:',
      '  NETWORK=testnet|mainnet',
      '  NEAR_RPC_URL=<custom-rpc-url>',
    ].join('\n')
  );
  process.exit(exitCode);
}

function readOption(argv, index, flag) {
  const value = argv[index + 1];
  if (!value || value.startsWith('--')) {
    fail(`Missing value for ${flag}`);
  }
  return value;
}

function parseArgs(argv) {
  const [command, ...rest] = argv;
  if (!command || command === '--help' || command === '-h') {
    usage(0);
  }

  const options = { command };
  for (let i = 0; i < rest.length; i += 1) {
    const arg = rest[i];
    switch (arg) {
      case '--dao':
        options.dao = readOption(rest, i, arg);
        i += 1;
        break;
      case '--signer':
        options.signer = readOption(rest, i, arg);
        i += 1;
        break;
      case '--file':
        options.file = readOption(rest, i, arg);
        i += 1;
        break;
      case '--id':
        options.id = readOption(rest, i, arg);
        i += 1;
        break;
      case '--help':
      case '-h':
        usage(0);
        break;
      default:
        fail(`Unknown argument: ${arg}`);
    }
  }

  return options;
}

function parseProposalFile(filePath) {
  const absolutePath = path.resolve(process.cwd(), filePath);
  if (!fs.existsSync(absolutePath)) {
    fail(`Proposal file not found: ${absolutePath}`);
  }

  const proposal = JSON.parse(fs.readFileSync(absolutePath, 'utf8'));
  if (!proposal.proposal || !proposal.proposal.kind) {
    fail(`Invalid proposal file: ${absolutePath}`);
  }
  return proposal;
}

async function getSignerAccount(network, signerId) {
  const credentialsPath = path.join(os.homedir(), '.near-credentials');
  const keyStore = new UnencryptedFileSystemKeyStore(credentialsPath);
  const keyPair = await keyStore.getKey(network, signerId);
  if (!keyPair) {
    fail(`No key found for ${signerId} in ${credentialsPath}/${network}`);
  }

  const nodeUrl = process.env.NEAR_RPC_URL
    || (network === 'mainnet'
      ? 'https://free.rpc.fastnear.com'
      : 'https://test.rpc.fastnear.com');
  const provider = new JsonRpcProvider({ url: nodeUrl });
  const signer = new KeyPairSigner(keyPair);
  return { account: new Account(signerId, provider, signer), provider };
}

async function getProposalBond(provider, daoId) {
  if (process.env.DAO_PROPOSAL_BOND) {
    return BigInt(process.env.DAO_PROPOSAL_BOND);
  }

  const response = await provider.query({
    request_type: 'call_function',
    finality: 'final',
    account_id: daoId,
    method_name: 'get_policy',
    args_base64: Buffer.from('{}').toString('base64'),
  });

  const policy = JSON.parse(Buffer.from(response.result).toString());
  const bond = policy?.proposal_bond;
  if (!bond) {
    fail(`Could not read proposal_bond from ${daoId}`);
  }

  return BigInt(bond);
}

/** Outer add_proposal only — 100 TGas (matches app; clears High Gas banner). */
const DAO_ADD_PROPOSAL_GAS = 100_000_000_000_000n;
/** Matches app kind-aware act_proposal budget. */
const ACT_PROPOSAL_GAS_VOTE = 100_000_000_000_000n;
const ACT_PROPOSAL_GAS_MAX = 280_000_000_000_000n;
const ACT_PROPOSAL_EXECUTE_OVERHEAD = 50_000_000_000_000n;

function nestedFunctionCallGas(kind) {
  const fc = kind?.FunctionCall;
  if (!fc || typeof fc !== 'object') return 0n;
  const actions = fc.actions;
  if (!Array.isArray(actions)) return 0n;
  let sum = 0n;
  for (const action of actions) {
    const gas = action?.gas;
    if (typeof gas === 'string' && /^\d+$/.test(gas)) sum += BigInt(gas);
    else if (typeof gas === 'number' && Number.isFinite(gas) && gas >= 0) {
      sum += BigInt(Math.trunc(gas));
    }
  }
  return sum;
}

function resolveActProposalGas(action, proposalKind) {
  if (action === 'VoteReject' || action === 'VoteRemove') {
    return ACT_PROPOSAL_GAS_VOTE;
  }
  const nested = nestedFunctionCallGas(proposalKind);
  if (nested === 0n) return ACT_PROPOSAL_GAS_VOTE;
  const needed = nested + ACT_PROPOSAL_EXECUTE_OVERHEAD;
  if (needed > ACT_PROPOSAL_GAS_MAX) return ACT_PROPOSAL_GAS_MAX;
  if (needed < ACT_PROPOSAL_GAS_VOTE) return ACT_PROPOSAL_GAS_VOTE;
  return needed;
}

async function addProposal(account, daoId, proposal, bond) {
  return account.signAndSendTransaction({
    receiverId: daoId,
    actions: [
      {
        functionCall: {
          methodName: 'add_proposal',
          args: Buffer.from(JSON.stringify(proposal)),
          gas: DAO_ADD_PROPOSAL_GAS,
          deposit: bond,
        },
      },
    ],
  });
}

async function voteProposal(account, daoId, proposalId, proposal, action) {
  const kind = proposal.proposal.kind;
  const args = {
    id: Number(proposalId),
    action,
    proposal: kind,
  };

  return account.signAndSendTransaction({
    receiverId: daoId,
    actions: [
      {
        functionCall: {
          methodName: 'act_proposal',
          args: Buffer.from(JSON.stringify(args)),
          gas: resolveActProposalGas(action, kind),
          deposit: BigInt(0),
        },
      },
    ],
  });
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const network = process.env.NETWORK || 'testnet';

  if (!options.dao) {
    fail('Missing required --dao');
  }
  if (!options.signer) {
    fail('Missing required --signer');
  }
  if (!options.file) {
    fail('Missing required --file');
  }
  if (
    (options.command === 'vote-approve' || options.command === 'vote-reject') &&
    !options.id
  ) {
    fail(`Missing required --id for ${options.command}`);
  }
  if (!['add', 'vote-approve', 'vote-reject'].includes(options.command)) {
    fail(`Unsupported command: ${options.command}`);
  }

  const proposal = parseProposalFile(options.file);
  const { account, provider } = await getSignerAccount(network, options.signer);
  const bond =
    options.command === 'add' ? await getProposalBond(provider, options.dao) : 0n;

  const voteAction =
    options.command === 'vote-reject' ? 'VoteReject' : 'VoteApprove';
  const result = options.command === 'add'
    ? await addProposal(account, options.dao, proposal, bond)
    : await voteProposal(
        account,
        options.dao,
        options.id,
        proposal,
        voteAction
      );

  console.log(JSON.stringify({
    final_execution_status: result.final_execution_status,
    transaction_outcome: result.transaction_outcome?.id || result.transaction?.hash,
    status: result.status,
    proposal_bond: bond ? bond.toString() : undefined,
  }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});