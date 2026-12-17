import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
// Works for both src/ (tsx) and dist/ (node): both sit directly under apps/api.
const apiRoot = path.resolve(here, '..');

export interface Config {
  port: number;
  host: string;
  catalogPath: string;
  ordersRetentionDays: number;
  promosPath: string;
  fallbackPath: string;
  trustProxy: boolean;
  rateLimitMax: number;
  telegramToken: string | undefined;
  telegramChatId: string | undefined;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const port = Number(env.PORT ?? 3000);
  return {
    port: Number.isInteger(port) && port > 0 ? port : 3000,
    host: env.HOST || '0.0.0.0',
    // TODO(havas): confirm retention period for rotated order files.
    ordersRetentionDays:
      Number(env.ORDERS_RETENTION_DAYS) > 0 ? Number(env.ORDERS_RETENTION_DAYS) : 30,
    catalogPath: env.CATALOG_PATH || path.resolve(apiRoot, '../web/public/data/catalog.json'),
    promosPath: env.PROMOS_PATH || path.resolve(apiRoot, '../web/public/data/promos.json'),
    fallbackPath: env.ORDERS_FALLBACK_PATH || path.resolve(apiRoot, 'data/orders-fallback.jsonl'),
    trustProxy: env.TRUST_PROXY === 'true',
    // Orders per minute per IP (CLAUDE.md §13: 5). Only e2e raises it, never production.
    rateLimitMax: Number(env.RATE_LIMIT_MAX) > 0 ? Number(env.RATE_LIMIT_MAX) : 5,
    telegramToken: env.TELEGRAM_BOT_TOKEN || undefined,
    telegramChatId: env.TELEGRAM_CHAT_ID || undefined,
  };
}
