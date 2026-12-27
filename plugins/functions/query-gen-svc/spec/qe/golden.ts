import { QueryObject as qo } from "@alp/alp-base-utils";
import {
  loadSqlRenderRs,
  translateWithSqlRenderRs,
} from "../../../_shared/alp-base-utils/src/helpers/sqlRenderRs.ts";
import { translateHanaToDuckdb } from "../../../_shared/alp-base-utils/src/helpers/hanaTranslation.ts";
// Use the same concept resolution and query generator as the HTTP controllers.
// Only the terminology lookup is replaced. No database credentials are needed.
import { dw_views_config } from "../data/pa/dw_views_config.ts";
import { dw_views_pholderTableMap } from "../data/global/dw_views_pholdertablemap.ts";
import { QueryGenSvc } from "../../src/svc/QueryGenSvc.ts";
import {
  mockables,
  updateIfrWithConcepts,
} from "../../src/utils/formatter/ConceptSetToConceptConverter.ts";

const config = structuredClone(dw_views_config);
Object.assign(config.patient.attributes, {
  subject: {
    name: "Subject",
    type: "text",
    expression: '@PATIENT."PatientID"',
  },
  years: { name: "Age", type: "num", expression: '@PATIENT."Age"' },
  diagnosis: {
    name: "Diagnosis",
    type: "conceptSet",
    conceptSetAttr: "code",
    expression: '@PATIENT."Code"',
  },
  code: { name: "Concept", type: "num", expression: '@PATIENT."Code"' },
});

await loadSqlRenderRs();
const queries = [];
const cases = JSON.parse(
  await Deno.readTextFile(new URL("cohorts.json", import.meta.url)),
);
for (const scenario of cases) {
  mockables.getConceptIdsFromTerminologySvc = async () => scenario.concepts;
  const attributes = scenario.filters.map(([name, operator, value]) => {
    const path = "patient.attributes." + name;
    return {
      _configPath: path,
      _instanceID: path,
      _constraints: {
        op: "OR",
        content: [{ _operator: operator, _value: value }],
      },
    };
  });
  for (const axis of ["subject", "gender"]) {
    const request = {
      cards: {
        op: "AND",
        content: [{
          op: "OR",
          content: [{
            _configPath: "patient",
            _instanceNumber: 0,
            _instanceID: "patient",
            _name: "Basic Data",
            _attributes: {
              op: "AND",
              content: attributes.concat([{
                _configPath: "patient.attributes." + axis,
                _instanceID: "patient.attributes." + axis,
                _constraints: { content: [] },
              }]),
            },
          }],
        }],
      },
      axes: [
        {
          id: "patient.attributes." + axis,
          configPath: "patient",
          instanceID: "patient",
          axis: "x",
          seq: 1,
        },
        {
          id: "patient.attributes.pcount",
          configPath: "patient",
          instanceID: "patient",
          axis: "y",
          seq: 1,
        },
      ],
      configData: { configId: "PatientAnalyticsInitialCI", configVersion: "A" },
    };
    const resolved = await updateIfrWithConcepts(
      config,
      request,
      "synthetic",
      "",
    );
    const result = await new QueryGenSvc(
      "aggquery",
      resolved,
      structuredClone(config),
      {},
      structuredClone(dw_views_pholderTableMap),
      {},
      1,
    ).generateQuery();
    const { sql, placeholders } = new qo.QueryObject(
      result.queryObject.queryString,
      result.queryObject.parameterPlaceholders,
    )._prepareQuery();
    const legacy = translateHanaToDuckdb(
      sql,
      "cdm",
      "vocab",
      "results",
      placeholders,
    );
    const rust = translateWithSqlRenderRs(sql, "duckdb", {
      schemaName: "cdm",
      vocabSchemaName: "vocab",
      resultsSchemaName: "results",
    }, placeholders);
    queries.push({
      name: scenario.name,
      axis,
      legacy,
      rust,
      params: placeholders.map((p) => p.value),
    });
  }
}
console.log(JSON.stringify(queries));
