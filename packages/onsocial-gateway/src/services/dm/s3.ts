// Minimal S3-compatible client for DM ciphertext blobs.
// Bucket, endpoint, and region come from the environment. This file does not
// choose those values.

import { createHash, createHmac } from 'node:crypto';

export interface DmMediaS3Config {
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  endpoint: string;
  region: string;
}

const ENV_KEYS = [
  'DM_MEDIA_S3_ACCESS_KEY_ID',
  'DM_MEDIA_S3_SECRET_ACCESS_KEY',
  'DM_MEDIA_S3_BUCKET',
  'DM_MEDIA_S3_ENDPOINT',
  'DM_MEDIA_S3_REGION',
] as const;

export function readDmMediaS3Config(
  env: NodeJS.ProcessEnv = process.env
): DmMediaS3Config | null {
  const values = ENV_KEYS.map((key) => env[key]?.trim() ?? '');
  if (values.some((value) => value.length === 0)) return null;
  return {
    accessKeyId: values[0]!,
    secretAccessKey: values[1]!,
    bucket: values[2]!,
    endpoint: values[3]!.replace(/\/+$/, ''),
    region: values[4]!,
  };
}

export interface SignedS3Request {
  url: string;
  headers: Record<string, string>;
}

export function buildSignedS3Request(input: {
  config: DmMediaS3Config;
  method: 'GET' | 'PUT';
  key: string;
  body?: Uint8Array;
  now?: Date;
}): SignedS3Request {
  const endpoint = new URL(input.config.endpoint);
  const canonicalUri = s3Path(input.config.bucket, input.key);
  const payload = input.body ?? new Uint8Array();
  const payloadHash = sha256Hex(payload);
  const stamp = amzStamp(input.now ?? new Date());
  const host = endpoint.host;
  const headers: Record<string, string> = {
    host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': stamp.amz,
  };
  if (input.method === 'PUT') {
    headers['content-type'] = 'application/octet-stream';
  }
  const signedHeaderNames = Object.keys(headers).sort();
  const canonicalHeaders = signedHeaderNames
    .map((name) => `${name}:${headers[name]}\n`)
    .join('');
  const signedHeaders = signedHeaderNames.join(';');
  const canonicalRequest = [
    input.method,
    canonicalUri,
    '',
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');
  const scope = `${stamp.date}/${input.config.region}/s3/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    stamp.amz,
    scope,
    sha256Hex(utf8(canonicalRequest)),
  ].join('\n');
  const signature = hmacHex(signingKey(input.config, stamp.date), stringToSign);
  const authorization =
    `AWS4-HMAC-SHA256 Credential=${input.config.accessKeyId}/${scope}, ` +
    `SignedHeaders=${signedHeaders}, Signature=${signature}`;
  return {
    url: `${endpoint.origin}${canonicalUri}`,
    headers: {
      ...headers,
      authorization,
      ...(input.method === 'PUT'
        ? { 'content-length': String(payload.byteLength) }
        : {}),
    },
  };
}

export class S3MediaStore {
  constructor(
    private readonly config: DmMediaS3Config,
    private readonly fetchImpl: typeof fetch = globalThis.fetch
  ) {}

  async put(key: string, body: Uint8Array): Promise<void> {
    const signed = buildSignedS3Request({
      config: this.config,
      method: 'PUT',
      key,
      body,
    });
    const response = await this.fetchImpl(signed.url, {
      method: 'PUT',
      headers: signed.headers,
      body: Buffer.from(body),
    });
    if (!response.ok) {
      throw new Error(`S3 put failed (${response.status})`);
    }
  }

  async get(key: string): Promise<Uint8Array> {
    const signed = buildSignedS3Request({
      config: this.config,
      method: 'GET',
      key,
    });
    const response = await this.fetchImpl(signed.url, {
      method: 'GET',
      headers: signed.headers,
    });
    if (!response.ok) {
      throw new Error(`S3 get failed (${response.status})`);
    }
    return new Uint8Array(await response.arrayBuffer());
  }
}

function s3Path(bucket: string, key: string): string {
  const encodedKey = key
    .split('/')
    .map((part) => encodeURIComponent(part))
    .join('/');
  return `/${encodeURIComponent(bucket)}/${encodedKey}`;
}

function amzStamp(now: Date): { amz: string; date: string } {
  const amz = now
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}Z$/, 'Z');
  return { amz, date: amz.slice(0, 8) };
}

function utf8(value: string): Uint8Array {
  return new TextEncoder().encode(value);
}

function sha256Hex(value: Uint8Array | string): string {
  const data = typeof value === 'string' ? utf8(value) : value;
  return createHash('sha256').update(data).digest('hex');
}

function hmac(key: Buffer | string, data: string): Buffer {
  return createHmac('sha256', key).update(data, 'utf8').digest();
}

function hmacHex(key: Buffer, data: string): string {
  return createHmac('sha256', key).update(data, 'utf8').digest('hex');
}

function signingKey(config: DmMediaS3Config, date: string): Buffer {
  const kDate = hmac(`AWS4${config.secretAccessKey}`, date);
  const kRegion = hmac(kDate, config.region);
  const kService = hmac(kRegion, 's3');
  return hmac(kService, 'aws4_request');
}
