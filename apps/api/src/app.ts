import path from 'node:path';
import Fastify, { type FastifyError, type FastifyInstance } from 'fastify';
import rateLimit from '@fastify/rate-limit';
import { Catalog } from './catalog.js';
import { OrderCounter } from './counter.js';
import { appendFallback, pruneRotated } from './fallback.js';
import { rateLimitKey } from './ratelimit.js';
import { IdempotencyStore } from './idempotency.js';
import { Promos } from './promos.js';
import {
  buildOrder,
  maskPhone,
  orderBodySchema,
  OrderError,
  orderHash,
  type OrderBody,
} from './order.js';
import type { TelegramSender } from './telegram.js';

export interface AppOptions {
  catalogPath: string;
  /** Days to keep rotated orders-*.jsonl files (default 30). */
  retentionDays?: number;
  /** Defaults to a non-existent path = no promos. */
  promosPath?: string;
  fallbackPath: string;
  telegram: TelegramSender;
  /** true = trust only the first proxy hop (nginx overwrites X-Forwarded-For). */
  trustProxy?: boolean;
  logger?: boolean;
  rateLimitMax?: number;
}

const RETRY_MESSAGE = {
  uz: "Buyurtma qabul qilindi, lekin operatorga yuborib bo'lmadi. Iltimos, qayta urinib ko'ring.",
  ru: 'Заказ сохранён, но отправить оператору не удалось. Пожалуйста, попробуйте ещё раз.',
} as const;

export function buildApp(opts: AppOptions): FastifyInstance {
  const app = Fastify({
    logger: opts.logger ?? false,
    trustProxy: opts.trustProxy ? (_addr: string, hop: number) => hop < 1 : false,
    bodyLimit: 32 * 1024,
    // Fastify defaults strip extra props / coerce types; we want strict rejection.
    ajv: { customOptions: { removeAdditional: false, coerceTypes: false, useDefaults: false } },
  });
  const catalog = new Catalog(opts.catalogPath);
  const promos = new Promos(
    opts.promosPath ?? path.join(path.dirname(opts.catalogPath), 'promos.json'),
  );
  const idem = new IdempotencyStore(
    path.join(path.dirname(opts.fallbackPath), 'idempotency.jsonl'),
  );
  void pruneRotated(path.dirname(opts.fallbackPath), opts.retentionDays ?? 30);
  const counter = new OrderCounter(path.join(path.dirname(opts.fallbackPath), 'order-counter.txt'));

  app.setErrorHandler((err: FastifyError, req, reply) => {
    const status = err.statusCode ?? 500;
    if (status >= 500) {
      req.log.error({ code: err.code }, 'unhandled error');
      return reply.code(500).send({ error: 'internal_error' });
    }
    const error =
      status === 429
        ? 'rate_limited'
        : status === 413
          ? 'payload_too_large'
          : err.validation
            ? 'validation_error'
            : 'bad_request';
    return reply.code(status).send({ error, message: err.message });
  });

  app.get('/api/health', async () => ({ ok: true }));

  void app.register(async (scope) => {
    await scope.register(rateLimit, { global: false });
    scope.post<{ Body: OrderBody }>(
      '/api/order',
      {
        schema: { body: orderBodySchema },
        config: {
          rateLimit: {
            max: opts.rateLimitMax ?? 5,
            timeWindow: '1 minute',
            keyGenerator: (req: { ip: string }) => rateLimitKey(req.ip),
          },
        },
      },
      async (req, reply) => {
        const key = req.body.idempotencyKey;
        const handle = async () => {
          let order;
          try {
            order = await buildOrder(req.body, catalog, promos, '', new Date());
          } catch (e) {
            if (e instanceof OrderError) {
              return reply.code(400).send({ error: e.code, message: e.message });
            }
            throw e;
          }
          const hash = orderHash(order);
          const prev = key ? await idem.get(key) : undefined;
          if (prev && prev.hash !== hash) {
            return reply.code(409).send({
              error: 'idempotency_conflict',
              message: 'Idempotency key was already used with a different order',
            });
          }
          if (prev?.delivered) return { orderId: prev.orderId };

          // only valid orders consume a number; a retry reuses its number
          const orderId = prev?.orderId ?? (await counter.next());
          order.orderId = orderId;
          let fallbackWritten = prev?.fallbackWritten ?? false;
          let delivered = false;
          try {
            await opts.telegram.send(order);
            delivered = true;
          } catch (e) {
            if (!fallbackWritten) {
              await appendFallback(
                opts.fallbackPath,
                JSON.stringify(order),
                undefined,
                undefined,
                opts.retentionDays,
              );
              fallbackWritten = true;
            }
            req.log.warn(
              { orderId, phone: maskPhone(order.customer.phone), reason: (e as Error).message },
              'telegram failed, order saved to fallback',
            );
          }
          if (key)
            await idem.set(key, { orderId, delivered, hash, fallbackWritten, ts: Date.now() });
          if (!delivered) {
            return reply.code(502).send({
              error: 'telegram_unavailable',
              orderId,
              retry: true,
              message: RETRY_MESSAGE[order.lang],
            });
          }
          req.log.info(
            { orderId, phone: maskPhone(order.customer.phone), total: order.total },
            'order sent',
          );
          return { orderId };
        };
        return key ? idem.withLock(key, handle) : handle();
      },
    );
  });

  return app;
}
