import "reflect-metadata"; // Must be first so Danet's @Query() finds "design:paramtypes".
import { describe, it } from "@std/testing/bdd";
import { assertEquals, assertRejects } from "@std/assert";
import { HttpException } from "@danet/core";
import { ConfigController } from "./config.controller.ts";
import { ConfigService } from "./config.service.ts";

const makeController = () => {
  const calls: string[][] = [];
  const record = (types: string[]) => {
    calls.push(types);
    return Promise.resolve({});
  };
  const service = {
    getRedactedConfigValuesByTypes: record,
    getPublicConfigValuesByTypes: record,
    getConfigValuesByTypes: record,
  } as unknown as ConfigService;
  return { controller: new ConfigController(service), calls };
};

const routes = [
  "getConfigValuesByTypes",
  "getPublicConfigValuesByTypes",
  "getSecretConfigValuesByTypes",
] as const;

describe("ConfigController types query", () => {
  for (const route of routes) {
    for (const types of [undefined, "", "notjson", "{}", '"a"', "[1]"]) {
      it(`${route} rejects ${JSON.stringify(types)} with a 400`, async () => {
        const { controller, calls } = makeController();
        const error = await assertRejects(
          () => controller[route](types as string),
          HttpException,
        );
        assertEquals(error.status, 400);
        assertEquals(calls, []);
      });
    }

    it(`${route} passes a JSON array of types to the service`, async () => {
      const { controller, calls } = makeController();
      await controller[route]('["a","b"]');
      assertEquals(calls, [["a", "b"]]);
    });
  }
});
