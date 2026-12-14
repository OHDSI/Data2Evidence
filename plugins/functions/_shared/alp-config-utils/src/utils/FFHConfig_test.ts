// Runs in CI through analytics-svc's `deno task test:ci` (alp-config-utils has no test task).
import { assertEquals } from "jsr:@std/assert@1";
import { QueryObject as qo } from "@alp/alp-base-utils";
import { FFHConfig } from "./FFHConfig.ts";

// The statements as they were written before `%b` replaced TO_NCLOB(%s) in the text.
const WRITE_CONFIG_TO_NCLOB = `INSERT INTO "ConfigDbModels_Config"
            ("Id", "Version", "Status", "Name", "Type", "ParentId", "ParentVersion",
            "Creator", "Created", "Modifier", "Modified","Data")
        VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%t,%s,%t,TO_NCLOB(%s))`;
const UPDATE_CONFIG_TO_NCLOB = `UPDATE "ConfigDbModels_Config"
                SET "Name" = %s, "Data" = TO_NCLOB(%s), "Status" = %s,
                "ParentId" = %s, "ParentVersion" = %s, "Modifier" = %s, "Modified" = %t
                WHERE "Id" = %s AND "Version" = %s`;

// Records the SQL handed to QueryObject.format instead of running it.
function captureFormat(body: (sqls: string[]) => void) {
  const QueryObject = qo.QueryObject as unknown as { format: (...a: unknown[]) => unknown };
  const original = QueryObject.format;
  const sqls: string[] = [];
  QueryObject.format = (sql: unknown) => {
    sqls.push(sql as string);
    return { executeUpdate: (_conn: unknown, cb: (e: unknown, r: unknown) => void) => cb(null, 1) };
  };
  try {
    body(sqls);
  } finally {
    QueryObject.format = original;
  }
}

const settings = (parent: boolean) => ({
  configId: "id",
  configVersion: "1",
  configStatus: "",
  configName: "name",
  configType: "HC/HPH/MRI/PA",
  dependentConfig: parent ? { configId: "parent", configVersion: "2" } : {},
});

Deno.test("FFHConfig writes send the binary %b statement they sent before", () => {
  const user = { getUser: () => "user" };
  // deno-lint-ignore no-explicit-any
  const cfg = new FFHConfig({ commit: () => {} } as any, user as any) as any;
  captureFormat((sqls) => {
    for (const parent of [true, false]) {
      cfg._createConfig({}, settings(parent), () => {});
      cfg._updateConfig({}, settings(parent), () => {});
    }
    assertEquals(sqls, [
      WRITE_CONFIG_TO_NCLOB.replace("TO_NCLOB(%s)", "%b"),
      UPDATE_CONFIG_TO_NCLOB.replace('"Data" = TO_NCLOB(%s)', '"Data" = %b'),
      WRITE_CONFIG_TO_NCLOB.replace("VALUES (%s,%s,%s,%s,%s,%s,%s", "VALUES (%s,%s,%s,%s,%s,%UNSAFE,%UNSAFE")
        .replace("TO_NCLOB(%s)", "%b"),
      UPDATE_CONFIG_TO_NCLOB.replace(
        '"ParentId" = %s, "ParentVersion" = %s,',
        '"ParentId" = %UNSAFE, "ParentVersion" = %UNSAFE,',
      ).replace('"Data" = TO_NCLOB(%s)', '"Data" = %b'),
    ]);
  });
});
