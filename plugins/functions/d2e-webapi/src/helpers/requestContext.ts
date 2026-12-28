import { AsyncLocalStorage } from "node:async_hooks";
import type { FastifyInstance } from "fastify";

const header = "x-req-correlation-id";
const currentRequest = new AsyncLocalStorage<string>();

export function correlationHeaders(): Record<string, string> {
  const id = currentRequest.getStore();
  return id ? { [header]: id } : {};
}

// Use the existing Analytics and QueryGen header. Never log URLs, parameters,
// credentials or request bodies. Keep the timing log opt-in for busy stacks.
export function registerRequestContext(
  app: FastifyInstance,
  timings = Deno.env.get("D2E_WEBAPI_TIMINGS") === "true",
) {
  app.addHook("onRequest", (request, reply, done) => {
    const incoming = request.headers[header];
    const id = typeof incoming === "string" &&
        /^[A-Za-z0-9._-]{1,64}$/.test(incoming)
      ? incoming
      : crypto.randomUUID();
    reply.header(header, id);
    currentRequest.run(id, done);
  });

  if (timings) {
    app.addHook("onResponse", async (request, reply) => {
      console.info(JSON.stringify({
        event: "webapi.request",
        correlationId: reply.getHeader(header),
        route: request.routeOptions.url ?? "unmatched",
        method: request.method,
        status: reply.statusCode,
        durationMs: Math.round(reply.elapsedTime),
      }));
    });
  }
}
