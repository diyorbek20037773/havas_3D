import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { BotApiSender } from './telegram.js';

const cfg = loadConfig();
const app = buildApp({
  catalogPath: cfg.catalogPath,
  retentionDays: cfg.ordersRetentionDays,
  promosPath: cfg.promosPath,
  fallbackPath: cfg.fallbackPath,
  telegram: new BotApiSender(cfg.telegramToken, cfg.telegramChatId),
  trustProxy: cfg.trustProxy,
  rateLimitMax: cfg.rateLimitMax,
  logger: true,
});

if (!cfg.telegramToken || !cfg.telegramChatId) {
  app.log.warn('Telegram is not configured: orders go to the fallback file only');
}

app.listen({ port: cfg.port, host: cfg.host }).catch((err: unknown) => {
  app.log.error(err);
  process.exit(1);
});
