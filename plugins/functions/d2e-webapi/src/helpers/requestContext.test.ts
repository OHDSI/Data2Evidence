import { assertEquals, assertMatch } from "@std/assert";
import fastify from "fastify";
import {
  correlationHeaders,
  registerRequestContext,
} from "./requestContext.ts";

const header = "x-req-correlation-id";

Deno.test("concurrent requests retain distinct downstream correlation IDs", async () => {
  const app = fastify();
  registerRequestContext(app, false);
  app.get("/", async () => {
    await new Promise((resolve) => setTimeout(resolve, 5));
    return correlationHeaders();
  });
  try {
    const ids = ["first", "second"];
    const responses = await Promise.all(
      ids.map((id) => app.inject({ url: "/", headers: { [header]: id } })),
    );
    for (const [i, res] of responses.entries()) {
      assertEquals(res.headers[header], ids[i]);
      assertEquals(res.json(), { [header]: ids[i] });
    }
    assertEquals(correlationHeaders(), {});
  } finally {
    await app.close();
  }
});

Deno.test("missing or malformed IDs are replaced and timing logs use route templates", async () => {
  const app = fastify();
  registerRequestContext(app, true);
  app.get("/records/:id", async () => correlationHeaders());
  const logs: string[] = [];
  const info = console.info;
  console.info = (line) => logs.push(line);
  try {
    for (
      const headers of [{}, { [header]: "invalid id" }, {
        [header]: "a".repeat(65),
      }]
    ) {
      const res = await app.inject({
        url: "/records/private?filter=secret",
        headers,
      });
      const id = res.json()[header];
      assertMatch(id, /^[0-9a-f-]{36}$/);
      assertEquals(res.headers[header], id);
      const event = JSON.parse(logs.at(-1)!);
      assertEquals(event.correlationId, id);
      assertEquals(event.route, "/records/:id");
      assertEquals(event.status, 200);
      assertEquals(event.durationMs >= 0, true);
    }
    assertEquals(/private|secret|invalid id/.test(logs.join("")), false);
  } finally {
    console.info = info;
    await app.close();
  }
});
