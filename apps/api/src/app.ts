import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import { createSecretBox } from "@rebania/saas";
import Fastify from "fastify";
import type { AppContext } from "./lib/context.ts";
import { errorHandler } from "./lib/errors.ts";
import { registerRequestContext } from "./lib/request-context.ts";
import { animalRoutes } from "./modules/animals/routes.ts";
import { authRoutes } from "./modules/auth.ts";
import { passkeyRoutes } from "./modules/passkeys.ts";
import { farmRoutes } from "./modules/farms.ts";
import { importRoutes } from "./modules/imports.ts";
import { mediaRoutes } from "./modules/media.ts";
import { reproRoutes } from "./modules/repro/routes.ts";
import { fuseAdminRoutes } from "./modules/fuse-admin.ts";
import { healthRoutes } from "./modules/health/routes.ts";
import { commerceRoutes } from "./modules/commerce/routes.ts";
import { aiRoutes } from "./modules/ai/routes.ts";
import { customerRoutes } from "./modules/customer.ts";
import { platformRoutes } from "./modules/platform/index.ts";
import { webhookRoutes } from "./modules/webhooks.ts";
import { depthRoutes } from "./modules/depth.ts";
import { metricsRoutes } from "./modules/metrics.ts";
import { orgRoutes } from "./modules/org.ts";
import { syncRoutes } from "./modules/sync.ts";
import { CSRF_HEADER, registerAuth } from "./plugins/auth.ts";

export async function buildApp(input: AppContext) {
  const ctx: AppContext = {
    ...input,
    secrets: input.secrets ?? createSecretBox(input.config.platformSecretsKey),
  };
  const app = Fastify({
    logger: {
      level: ctx.config.logLevel,
      redact: {
        paths: [
          "req.headers.authorization",
          "req.headers.cookie",
          'res.headers["set-cookie"]',
          "*.password",
          "*.refreshToken",
          "*.token",
        ],
        censor: "[oculto]",
      },
    },
    trustProxy: ctx.config.trustProxy,
    bodyLimit: 256 * 1024,
  });

  app.setErrorHandler(errorHandler);
  registerRequestContext(app);
  await app.register(helmet, { contentSecurityPolicy: false });
  await app.register(cors, {
    origin: ctx.config.webOrigins,
    credentials: true,
    allowedHeaders: ["content-type", "authorization", "idempotency-key", CSRF_HEADER],
  });
  await app.register(cookie);
  await app.register(rateLimit, { global: true, max: 600, timeWindow: "1 minute" });
  registerAuth(app, ctx);

  app.get("/v1/health", async () => {
    await ctx.db.$queryRaw`SELECT 1`;
    return { status: "ok" };
  });

  authRoutes(app, ctx);
  passkeyRoutes(app, ctx);
  orgRoutes(app, ctx);
  farmRoutes(app, ctx);
  animalRoutes(app, ctx);
  syncRoutes(app, ctx);
  mediaRoutes(app, ctx);
  importRoutes(app, ctx);
  reproRoutes(app, ctx);
  healthRoutes(app, ctx);
  commerceRoutes(app, ctx);
  aiRoutes(app, ctx);
  platformRoutes(app, ctx);
  customerRoutes(app, ctx);
  webhookRoutes(app, ctx);
  depthRoutes(app, ctx);
  fuseAdminRoutes(app, ctx);
  metricsRoutes(app, ctx);

  return app;
}
