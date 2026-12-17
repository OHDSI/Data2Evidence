import { assert } from "jsr:@std/assert@1";
import {
  generateConfigWithDefaultAttributes,
  suggestConfig,
} from "./configSuggestion.ts";
import { Settings } from "../settings/Settings.ts";
import { defaultPholderTableMap } from "../settings/Defaults.ts";

function settingsWithCodeTable() {
  const settings = new Settings();
  settings.initAdvancedSettings({
    settings: {},
    tableMapping: {
      ...defaultPholderTableMap,
      "@CODE": '$$SCHEMA$$."CODE_TBL"',
      "@CODE.VALUE": '"VAL"',
      "@CODE.ATTRIBUTE": '"ATTR"',
      "@CODE.INTERACTION_ID": '"IID"',
      "@PATIENT": '$$SCHEMA$$."PAT_VIEW"',
    },
  });
  return settings;
}

function recordingConnection(dialect: string) {
  const sqls: string[] = [];
  const pending: Array<(err: unknown, result: unknown) => void> = [];
  const connection: any = {
    dialect,
    executeQuery(sql: string, _p: unknown, cb: (e: unknown, r: unknown) => void) {
      sqls.push(sql);
      pending.push(cb);
    },
  };
  return { connection, sqls, pending };
}

for (const [dialect, hanaOnly] of [["hana", true], ["duckdb", false]] as const) {
  Deno.test(`suggestConfig on ${dialect} keeps its catalog SQL when default attributes are generated meanwhile`, () => {
    const settings = settingsWithCodeTable();
    const { connection, sqls, pending } = recordingConnection(dialect);
    suggestConfig(connection, settings, () => {});
    // A default-attributes request for another tenant runs while the first query is in flight.
    generateConfigWithDefaultAttributes(settings, () => {});
    pending[0](null, []);
    assert(sqls.length === 2, "details and patient queries both ran");
    for (const sql of sqls.slice(0, 1)) {
      assert(/VIEW_COLUMNS/.test(sql) === hanaOnly);
      assert(/information_schema/.test(sql) === !hanaOnly);
    }
    assert(/VIEW_COLUMNS/.test(sqls[1]) === hanaOnly);
    assert(/information_schema/.test(sqls[1]) === !hanaOnly);
  });
}
