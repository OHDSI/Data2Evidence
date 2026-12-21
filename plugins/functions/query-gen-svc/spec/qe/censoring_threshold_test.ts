import { Literal } from "../../src/qe/sql_generator2/Literal";
import {
    getCensoringThreshold,
    toCensoringThreshold,
} from "../../src/utils/censoringThreshold";

function thresholdSql(value: unknown): { sql: string; params: any[] } {
    const parent = { op: ">=" };
    const literal = new Literal({ value: toCensoringThreshold(value) }, "", "", parent);
    const prepared = (literal.getSQL() as any)._prepareQuery();
    return { sql: prepared.sql, params: prepared.placeholders };
}

describe("censoring threshold", () => {
    for (const input of ["10", 10]) {
        it(`emits a numeric comparison for ${JSON.stringify(input)}`, () => {
            const { sql, params } = thresholdSql(input);
            expect(sql).not.toContain("UPPER(");
            expect(sql).not.toContain("?");
            expect(sql).toBe("10");
            expect(params.length).toBe(0);
        });
    }

    it("defaults to 10 when minCohortSize is missing or not numeric", () => {
        expect(getCensoringThreshold({ chartOptions: {} })).toBe(10);
        expect(getCensoringThreshold({ chartOptions: { minCohortSize: "" } })).toBe(10);
        expect(getCensoringThreshold({ chartOptions: { minCohortSize: "abc" } })).toBe(10);
    });

    it("returns a number for configured string and number values", () => {
        expect(getCensoringThreshold({ chartOptions: { minCohortSize: "5" } })).toBe(5);
        expect(getCensoringThreshold({ chartOptions: { minCohortSize: 5 } })).toBe(5);
        expect(getCensoringThreshold({ chartOptions: { minCohortSize: 0 } })).toBe(0);
    });

    it("rejects values that are not non-negative integers", () => {
        for (const bad of [-1, 1.5, "1.5", "-3", NaN, Infinity, "", null, undefined, {}]) {
            expect(() => toCensoringThreshold(bad)).toThrow("Invalid censoring threshold");
        }
        expect(() => getCensoringThreshold({ chartOptions: { minCohortSize: -2 } })).toThrow(
            "Invalid censoring threshold"
        );
    });
});
