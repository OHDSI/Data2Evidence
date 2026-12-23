import { assertEquals, assertThrows } from "jsr:@std/assert";
import { DATAMART_CASES } from "../../../_shared/testing/webapi-datamart-cases.ts";
import { isTruthyVariable, resolveDcTarget, webapiCacheSourceKey } from "./dcTarget.ts";

Deno.test("webapi + postgres runs on the source with the registered results schema", () => {
  const target = resolveDcTarget(
    { id: "ds1", type: "webapi", dialect: "postgres", resultsSchemaName: "cdm_results" },
    "ignored_override",
  );
  assertEquals(target, { useSourceConnection: true, resultsSchema: "cdm_results" });
});

Deno.test("webapi + bigquery runs on the source with the registered results schema", () => {
  const target = resolveDcTarget(
    { id: "ds1", type: "webapi", dialect: "bigquery", resultsSchemaName: "cdm_results" },
    undefined,
  );
  assertEquals(target, { useSourceConnection: true, resultsSchema: "cdm_results" });
});

Deno.test("webapi + databricks runs on the cache with the registered results schema", () => {
  const target = resolveDcTarget(
    { id: "ds1", type: "webapi", dialect: "databricks", resultsSchemaName: "cdm_results" },
    "ignored_override",
  );
  assertEquals(target, { useSourceConnection: false, resultsSchema: "cdm_results" });
});

Deno.test("webapi dataset without a results schema fails fast as a client error", () => {
  const error = assertThrows(
    () => resolveDcTarget({ id: "ds1", type: "webapi", dialect: "postgres", resultsSchemaName: "" }, undefined),
    Error,
    "webapi dataset ds1 has no results schema configured",
  );
  // Tagged so the controller answers 400 instead of falling into the catch-all 500.
  assertEquals((error as Error & { statusCode?: number }).statusCode, 400);
});

Deno.test("non-webapi datasets keep the caller's schema handling", () => {
  const target = resolveDcTarget(
    { id: "ds1", type: undefined, dialect: "postgres", resultsSchemaName: "cdm_results" },
    undefined,
  );
  assertEquals(target, { useSourceConnection: false, resultsSchema: null });
});

Deno.test("hana defaults to the source connection with no flag and no variable", () => {
  const target = resolveDcTarget(
    { id: "ds1", type: "hana__omop", dialect: "hana", resultsSchemaName: "RESULTS" },
    undefined,
  );
  // trex cannot resolve HANA schemas, so the default has to be the source.
  assertEquals(target, { useSourceConnection: true, resultsSchema: null });
});

Deno.test("HANA dialect casing does not change the default", () => {
  const target = resolveDcTarget(
    { id: "ds1", type: "hana__omop", dialect: "HANA", resultsSchemaName: "RESULTS" },
    undefined,
  );
  assertEquals(target, { useSourceConnection: true, resultsSchema: null });
});

Deno.test("the prefect switch sends hana back through trex", () => {
  const target = resolveDcTarget(
    { id: "ds1", type: "hana__omop", dialect: "hana", resultsSchemaName: "RESULTS" },
    undefined,
    undefined,
    true,
  );
  assertEquals(target, { useSourceConnection: false, resultsSchema: null });
});

Deno.test("an explicit request beats the prefect switch", () => {
  const target = resolveDcTarget(
    { id: "ds1", type: "hana__omop", dialect: "hana", resultsSchemaName: "RESULTS" },
    undefined,
    true,
    true,
  );
  assertEquals(target, { useSourceConnection: true, resultsSchema: null });
});

Deno.test("an explicit false still forces hana through trex", () => {
  const target = resolveDcTarget(
    { id: "ds1", type: "hana__omop", dialect: "hana", resultsSchemaName: "RESULTS" },
    undefined,
    false,
  );
  assertEquals(target, { useSourceConnection: false, resultsSchema: null });
});

Deno.test("non-hana dialects are unaffected by the new default", () => {
  for (const dialect of ["postgres", "bigquery", "snowflake", undefined]) {
    const target = resolveDcTarget(
      { id: "ds1", type: "omop", dialect, resultsSchemaName: "r" },
      undefined,
    );
    assertEquals(target, { useSourceConnection: false, resultsSchema: null });
  }
});

Deno.test("isTruthyVariable only accepts true", () => {
  for (const value of ["true", "TRUE", " True "]) {
    assertEquals(isTruthyVariable(value), true);
  }
  for (const value of ["false", "", "1", "yes", undefined]) {
    assertEquals(isTruthyVariable(value), false);
  }
});

Deno.test("a non-webapi dataset can opt into the source connection", () => {
  const target = resolveDcTarget(
    { id: "ds1", type: "hana__omop", dialect: "hana", resultsSchemaName: "RESULTS" },
    undefined,
    true,
  );
  // resultsSchema stays null: the caller applies its own dialect casing.
  assertEquals(target, { useSourceConnection: true, resultsSchema: null });
});

Deno.test("non-hana datasets still default to trex when no flag is passed", () => {
  const target = resolveDcTarget(
    { id: "ds1", type: "omop", dialect: "postgres", resultsSchemaName: "results" },
    undefined,
  );
  assertEquals(target, { useSourceConnection: false, resultsSchema: null });
});

Deno.test("webapi + hana runs on the source and keeps its registered schema", () => {
  // Atlas reads Achilles results from the registered Results daimon schema, so
  // a webapi dataset must never be redirected to a generated one.
  const target = resolveDcTarget(
    { id: "ds1", type: "webapi", dialect: "hana", resultsSchemaName: "CDM_RESULTS" },
    undefined,
  );
  assertEquals(target, { useSourceConnection: true, resultsSchema: "CDM_RESULTS" });
});

Deno.test("the prefect switch also returns webapi + hana to trex", () => {
  const target = resolveDcTarget(
    { id: "ds1", type: "webapi", dialect: "hana", resultsSchemaName: "CDM_RESULTS" },
    undefined,
    undefined,
    true,
  );
  assertEquals(target, { useSourceConnection: false, resultsSchema: null });
});

Deno.test("webapi + postgres ignores the opt-in flag and stays verbatim", () => {
  const target = resolveDcTarget(
    { id: "ds1", type: "webapi", dialect: "postgres", resultsSchemaName: "cdm_results" },
    undefined,
    false,
  );
  assertEquals(target, { useSourceConnection: true, resultsSchema: "cdm_results" });
});

Deno.test("a webapi dataset's DC run clears the cache of its own WebAPI source", () => {
  assertEquals(
    webapiCacheSourceKey({ id: "ds1", type: "webapi", dialect: "postgres" }),
    "ds1",
  );
});

// The connection a run uses does not decide this: a webapi dataset whose run went
// through trex still wrote into the results schema its WebAPI source reads.
Deno.test("the cache source key does not depend on the dialect or connection", () => {
  assertEquals(webapiCacheSourceKey({ id: "ds1", type: "webapi", dialect: "hana" }), "ds1");
});

Deno.test("datasets without a WebAPI source have no cache to clear", () => {
  assertEquals(webapiCacheSourceKey({ id: "ds1", type: "cdm", dialect: "postgres" }), undefined);
  assertEquals(webapiCacheSourceKey({ id: "", type: "webapi", dialect: "postgres" }), undefined);
});

const DATAMART = {
  id: "dm1",
  type: "omop",
  dialect: "postgres",
  resultsSchemaName: "cdm_results",
  ownsWebApiSource: true,
};

Deno.test("a data mart stays on trex and writes into its registered results schema", () => {
  assertEquals(resolveDcTarget(DATAMART, "ignored_override"), {
    useSourceConnection: false,
    resultsSchema: "cdm_results",
  });
});

Deno.test("a data mart ignores a request for the source connection", () => {
  // The source database is the parent's; only trex holds the data mart's cache.
  assertEquals(resolveDcTarget(DATAMART, undefined, true), {
    useSourceConnection: false,
    resultsSchema: "cdm_results",
  });
});

Deno.test("a data mart without a results schema fails fast as a client error", () => {
  const error = assertThrows(
    () => resolveDcTarget({ ...DATAMART, resultsSchemaName: "" }, undefined),
    Error,
    "data mart dm1 has no results schema configured",
  );
  assertEquals((error as Error & { statusCode?: number }).statusCode, 400);
});

Deno.test("a data mart's DC run clears the cache of its own WebAPI source", () => {
  assertEquals(webapiCacheSourceKey(DATAMART), "dm1");
});

Deno.test("an omop row that owns no WebAPI source keeps the default handling", () => {
  const row = { ...DATAMART, ownsWebApiSource: false };
  assertEquals(resolveDcTarget(row, undefined), { useSourceConnection: false, resultsSchema: null });
  assertEquals(webapiCacheSourceKey(row), undefined);
});

// The flow is told to preserve the results schema exactly when it is a fixed one.
for (const c of DATAMART_CASES) {
  Deno.test(`shared case "${c.name}": fixed results schema only for webapi rows and data marts`, () => {
    const dataset = {
      id: c.dataset.id,
      type: c.dataset.type,
      dialect: "postgres",
      resultsSchemaName: "cdm_results",
      ownsWebApiSource: c.ownsWebApiSource,
    };
    const target = resolveDcTarget(dataset, undefined);
    const fixed = c.isDatamart || c.dataset.type === "webapi";
    assertEquals(target.resultsSchema !== null, fixed);
    assertEquals(webapiCacheSourceKey(dataset), fixed ? c.dataset.id : undefined);
    if (c.isDatamart) {
      // Never the webapi branch: that one runs on the parent's database.
      assertEquals(target.useSourceConnection, false);
    }
  });
}
