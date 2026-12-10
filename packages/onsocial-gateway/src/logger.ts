import pino from 'pino';
import { config } from './config/index.js';

/**
 * Secrets that must never reach an access log. pino-http binds `req` on a
 * child logger, and that binding is what every request line (and `req.log`)
 * serializes. Redact runs on those bindings in this pino version and does
 * not mutate the live request. The serializer copies headers and drops the
 * same names so a future pino that skips child-binding redact still cannot
 * print them.
 */
const SENSITIVE_HEADERS = new Set([
  'authorization',
  'cookie',
  'set-cookie',
  'x-api-key',
  'x-onsocial-viewer-token',
]);

export const LOG_REDACT = {
  censor: '[Redacted]',
  paths: [
    'req.headers.authorization',
    'req.headers.cookie',
    'req.headers["set-cookie"]',
    'req.headers["x-api-key"]',
    'req.headers["x-onsocial-viewer-token"]',
    'res.headers["set-cookie"]',
    'res.headers.cookie',
  ],
};

type HeaderBag = Record<string, unknown> | undefined;

function safeHeaders(headers: HeaderBag): Record<string, unknown> {
  const safe: Record<string, unknown> = {};
  if (!headers) return safe;
  for (const [key, value] of Object.entries(headers)) {
    if (SENSITIVE_HEADERS.has(key.toLowerCase())) continue;
    safe[key] = value;
  }
  return safe;
}

/** Copy of the pino-http request shape with secret headers removed. */
export function requestSerializer(req: {
  id?: unknown;
  method?: unknown;
  url?: unknown;
  query?: unknown;
  params?: unknown;
  headers?: HeaderBag;
  remoteAddress?: unknown;
  remotePort?: unknown;
}): Record<string, unknown> {
  return {
    id: req.id,
    method: req.method,
    url: req.url,
    query: req.query,
    params: req.params,
    headers: safeHeaders(req.headers),
    remoteAddress: req.remoteAddress,
    remotePort: req.remotePort,
  };
}

/** Copy of the pino-http response shape without cookie headers. */
export function responseSerializer(res: {
  statusCode?: unknown;
  headers?: HeaderBag;
}): Record<string, unknown> {
  return {
    statusCode: res.statusCode,
    headers: safeHeaders(res.headers),
  };
}

export const httpLogSerializers = {
  req: requestSerializer,
  res: responseSerializer,
};

export function createLogger(stream?: pino.DestinationStream) {
  const options: pino.LoggerOptions = {
    level: config.nodeEnv === 'production' ? 'info' : 'debug',
    redact: LOG_REDACT,
    serializers: httpLogSerializers,
    formatters: {
      level: (label) => ({ level: label }),
    },
  };
  if (!stream && config.nodeEnv === 'development') {
    options.transport = {
      target: 'pino-pretty',
      options: {
        colorize: true,
        translateTime: 'HH:MM:ss',
        ignore: 'pid,hostname',
      },
    };
  }
  return stream ? pino(options, stream) : pino(options);
}

export const logger = createLogger();
