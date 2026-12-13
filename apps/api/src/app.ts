import { appendFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import Fastify, { type FastifyError, type FastifyInstance } from 'fastify';
import rateLimit from '@fastify/rate-limit';
import { Catalog } from './catalog.js';
import { OrderCounter } from './counter.js';
import { buildOrder, maskPhone, orderBodySchema, OrderError, type OrderBody } from './order.js';
import type { TelegramSender } from './telegram.js';

export interface AppOptions {
  catalogPath: string;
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
        config: { rateLimit: { max: opts.rateLimitMax ?? 5, timeWindow: '1 minute' } },
      },
      async (req, reply) => {
        let order;
        try {
          order = await buildOrder(req.body, catalog, '');
        } catch (e) {
          if (e instanceof OrderError) {
            return reply.code(400).send({ error: e.code, message: e.message });
          }
          throw e;
        }
        const orderId = await counter.next(); // only valid orders consume a number
        order.orderId = orderId;
        try {
          await opts.telegram.send(order);
        } catch (e) {
          await mkdir(path.dirname(opts.fallbackPath), { recursive: true });
          await appendFile(opts.fallbackPath, JSON.stringify(order) + '\n');
          req.log.warn(
            { orderId, phone: maskPhone(order.customer.phone), reason: (e as Error).message },
            'telegram failed, order saved to fallback',
          );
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
      },
    );
  });

  return app;
}
