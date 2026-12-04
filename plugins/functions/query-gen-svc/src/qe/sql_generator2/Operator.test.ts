import { assert, assertEquals } from "@std/assert";

// env.ts validates these when it is first imported, so they are set before the
// query engine modules are loaded below. Values already set are kept.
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

const RADIO = "patient.conditions.acme.interactions.radio";

// Builds the SQL for one radiotherapy filter card whose attribute carries the given
// constraints, the same way QueryGenSvc does for a patient count.
function sqlFor(attribute: string, constraints: { _operator: string; _value: unknown }[]) {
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
                                _constraints: { content: constraints, op: "OR" },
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

Deno.test("numeric values on one attribute are rendered as a single IN list", () => {
    const sql = sqlFor("radio_dosage", [eq(30), eq(40), eq(50)]);
    const inLists = sql.queryString.match(/ IN \(\{[^}]+\}, \{[^}]+\}, \{[^}]+\}\)/g) ?? [];
    assertEquals(inLists.length, 1, sql.queryString);
    assert(!/"Value" = \{/.test(sql.queryString), "no '=' comparison left for the dosage");
    // Each value is still a bound parameter.
    for (const v of [30, 40, 50]) {
        assert(values(sql).includes(v), `parameter ${v} missing`);
    }
});

Deno.test("a single numeric value keeps the plain '=' comparison", () => {
    const sql = sqlFor("radio_dosage", [eq(30)]);
    assert(!sql.queryString.includes(" IN ("), sql.queryString);
    assert(values(sql).includes(30));
});

Deno.test("text values keep the OR rendering", () => {
    const sql = sqlFor("radio_ops", [eq("8-522"), eq("8-523")]);
    assert(!sql.queryString.includes(" IN ("), sql.queryString);
    assert(sql.queryString.includes(" OR "), sql.queryString);
});

Deno.test("an OR that mixes '=' with a range keeps the OR rendering", () => {
    const sql = sqlFor("radio_dosage", [eq(30), { _operator: ">", _value: 60 }]);
    assert(!sql.queryString.includes(" IN ("), sql.queryString);
    assert(sql.queryString.includes(" OR "), sql.queryString);
});

const prop = (path: string) => ({ type: "Property", path, scope: "radio1", templateId: "t" });
const lit = (value: unknown) => ({ type: "Literal", value });
const equal = (p: unknown, l: unknown) => ({ type: "Equal", operand: [p, l] });

Deno.test("an Or of numeric equalities on one property becomes a single In node", async () => {
    const { collapseOrOfEqualsToIn } = await import("./AstFactory");
    const node = { type: "Or", operand: [equal(prop("dosage"), lit(1)), equal(lit(2), prop("dosage")), equal(prop("dosage"), lit(3))] };
    assert(collapseOrOfEqualsToIn(node));
    assertEquals(node.type, "In");
    assertEquals(node.operand, [prop("dosage"), lit(1), lit(2), lit(3)]);
});

Deno.test("an Or over different properties, text values or other operators is left alone", async () => {
    const { collapseOrOfEqualsToIn } = await import("./AstFactory");
    const cases = [
        { type: "Or", operand: [equal(prop("dosage"), lit(1)), equal(prop("other"), lit(2))] },
        { type: "Or", operand: [equal(prop("ops"), lit("8-522")), equal(prop("ops"), lit("8-523"))] },
        { type: "Or", operand: [equal(prop("dosage"), lit(1)), { type: "Greater", operand: [prop("dosage"), lit(2)] }] },
        { type: "Or", operand: [equal(prop("dosage"), lit(1))] },
    ];
    for (const node of cases) {
        const before = JSON.stringify(node);
        assert(!collapseOrOfEqualsToIn(node), before);
        assertEquals(JSON.stringify(node), before);
    }
});
