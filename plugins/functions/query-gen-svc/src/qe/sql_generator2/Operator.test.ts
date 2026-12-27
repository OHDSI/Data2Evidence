import { assert, assertEquals } from "@std/assert";

// env.ts checks these on import, so set them before loading the modules below.
for (const [key, value] of Object.entries({
    SQL_RETURN_ON: "false",
    LOCAL_DEBUG: "false",
    USE_LIKE_SEARCH: "false",
    SERVICE_ROUTES: "{}",
})) {
    if (Deno.env.get(key) === undefined) Deno.env.set(key, value);
}
const { dw_views_config } = await import("../../../spec/data/pa/dw_views_config");
const { dw_views_pholderTableMap } = await import("../../../spec/data/global/dw_views_pholdertablemap");
const { Fast } = await import("../../req_transformation/fast");
const { Config } = await import("../qe_config_interface/Config");
const { getAstFactory } = await import("./AstFactory");
const { generateConceptConstraints } = await import("../../utils/formatter/ConceptSetToConceptConverter");

const RADIO = "patient.conditions.acme.interactions.radio";

// SQL for a patient count with one radiotherapy card filtered by the constraints.
function sqlFor(attribute: string, constraints: { _operator: string; _value: unknown }[], op = "OR") {
    const request = {
        cards: {
            content: [
                {
                    content: [{
                        _configPath: "patient",
                        _instanceNumber: 0,
                        _instanceID: "patient",
                        _name: "Basic Data",
                        _attributes: { content: [] },
                    }],
                },
                {
                    content: [{
                        _configPath: RADIO,
                        _instanceNumber: 1,
                        _instanceID: `${RADIO}.1`,
                        _name: "Radiotherapy",
                        _attributes: {
                            content: [{
                                _configPath: `${RADIO}.attributes.${attribute}`,
                                _instanceID: `${RADIO}.1.attributes.${attribute}`,
                                _constraints: { content: constraints, op },
                            }],
                        },
                    }],
                },
            ],
        },
        axes: [{
            id: "patient.attributes.pcount",
            configPath: "patient",
            instanceID: "patient",
            axis: "y",
            seq: 1,
        }],
        configData: { configId: "test", configVersion: "A" },
    };
    const fast = new Fast("aggquery", request, dw_views_config, dw_views_pholderTableMap, "1");
    const astFactory = getAstFactory(new Config(dw_views_config, dw_views_pholderTableMap));
    const nql = astFactory.astElementFactory(
        JSON.parse(JSON.stringify(fast.statement.statement)), "statement", "statement", null);
    nql.generateSQLCombineCount();
    return nql.sql;
}

const eq = (v: unknown) => ({ _operator: "=", _value: v });
const values = (sql) => sql.parameterPlaceholders.map((p) => p.value);

Deno.test("a concept set with several concepts becomes one IN constraint", () => {
    assertEquals(generateConceptConstraints([1, 2, 3]), {
        content: [{ _operator: "IN", _value: [1, 2, 3] }],
        op: "OR",
    });
});

Deno.test("a concept set with one concept keeps a plain '=' constraint", () => {
    assertEquals(generateConceptConstraints([7]), { content: [eq(7)], op: "OR" });
    // Concepts missing from the dataset are null.
    assertEquals(generateConceptConstraints([null, 7]), { content: [eq(7)], op: "OR" });
    assertEquals(generateConceptConstraints([null]), { content: [], op: "OR" });
});

Deno.test("an IN constraint is rendered as a single IN list of bound parameters", () => {
    const { content, op } = generateConceptConstraints([30, 40, 50]);
    const sql = sqlFor("radio_dosage", content, op);
    const inLists = sql.queryString.match(/ IN \(\{[^}]+\}, \{[^}]+\}, \{[^}]+\}\)/g) ?? [];
    assertEquals(inLists.length, 1, sql.queryString);
    assert(!/"Value" = \{/.test(sql.queryString), "no '=' comparison left for the dosage");
    for (const v of [30, 40, 50]) {
        assert(values(sql).includes(v), `parameter ${v} missing`);
    }
});

Deno.test("an IN list selects the same rows as the OR chain it replaces", () => {
    const ids = [30, 40, 50];
    const asIn = sqlFor("radio_dosage", generateConceptConstraints(ids).content);
    const asOr = sqlFor("radio_dosage", ids.map(eq));
    assert(asOr.queryString.includes(" OR "), asOr.queryString);
    assertEquals(values(asIn), values(asOr));
});

Deno.test("a single '=' constraint keeps the plain '=' comparison", () => {
    const sql = sqlFor("radio_dosage", generateConceptConstraints([30]).content);
    assert(!sql.queryString.includes(" IN ("), sql.queryString);
    assert(values(sql).includes(30));
});

Deno.test("other filters keep the OR rendering", () => {
    for (const constraints of [
        [eq("8-522"), eq("8-523")],
        [eq(30), eq(40)],
        [eq(30), { _operator: ">", _value: 60 }],
    ]) {
        const sql = sqlFor(constraints[0]._value === "8-522" ? "radio_ops" : "radio_dosage", constraints);
        assert(!sql.queryString.includes(" IN ("), sql.queryString);
        assert(sql.queryString.includes(" OR "), sql.queryString);
    }
});
