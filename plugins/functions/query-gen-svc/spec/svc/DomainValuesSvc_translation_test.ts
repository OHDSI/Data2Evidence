// The domain values search text stays an escaped string literal in LIKE_REGEXPR: sqlrender-rs
// maps a regular expression only when the pattern is a literal it can read, so binding the
// search text as a parameter would make the search fail under SQL_TRANSLATOR=sqlrender-rs.
import { DomainValuesSvc } from "../../src/svc/DomainValuesSvc";
import {
    translateHanaToDuckdb,
    translateHanaToPostgres,
} from "../../../_shared/alp-base-utils/src/helpers/hanaTranslation.ts";
import {
    loadSqlRenderRs,
    setTranslatorLogSink,
} from "../../../_shared/alp-base-utils/src/helpers/sqlRenderRs.ts";

const injection = "x' OR '1'='1";

const dataConfig = {
    chartOptions: { minCohortSize: 0 },
    patient: {
        attributes: {
            gender: {
                name: [{ lang: "", value: "Gender" }],
                type: "text",
                expression: '@PATIENT."GENDER"',
                order: 0,
            },
        },
    },
};

const referenceConfig = {
    chartOptions: { minCohortSize: 0 },
    patient: {
        attributes: {
            genderconceptid: {
                name: [{ lang: "", value: "Gender concept id" }],
                type: "text",
                expression: '@PATIENT."GENDER_CONCEPT_ID"',
                referenceFilter:
                    "@REF.DOMAIN_ID = 'Gender' AND @REF.CONCEPT_NAME LIKE_REGEXPR '@SEARCH_QUERY' FLAG 'i'",
                referenceExpression: "@REF.CONCEPT_ID",
                order: 0,
                useRefValue: true,
                useRefText: true,
            },
        },
    },
};

async function sqlrenderRs<T>(body: () => Promise<T>): Promise<T> {
    const previous = Deno.env.get("SQL_TRANSLATOR");
    const previousSink = setTranslatorLogSink(() => {});
    Deno.env.set("SQL_TRANSLATOR", "sqlrender-rs");
    try {
        await loadSqlRenderRs();
        return await body();
    } finally {
        setTranslatorLogSink(previousSink);
        if (previous === undefined) Deno.env.delete("SQL_TRANSLATOR");
        else Deno.env.set("SQL_TRANSLATOR", previous);
    }
}

const translate = (sql: string) => ({
    duckdb: translateHanaToDuckdb(sql, "cdm", "vocab", "results", []),
    postgresql: translateHanaToPostgres(sql, "cdm", "vocab", "results", []),
});

describe("DomainValuesSvc search text under sqlrender-rs", () => {
    it("translates the escaped search literal of a data query, quotes kept inside the literal", async () => {
        await sqlrenderRs(async () => {
            const svc = new DomainValuesSvc(dataConfig, "patient.attributes.gender", 100, injection);
            const query = await svc.generateQuery();
            expect(query.parameterPlaceholders).toEqual([]);
            const out = translate(query.queryString);
            expect(out.duckdb).toContain("'x'' OR ''1''=''1'");
            expect(out.postgresql).toContain("'x'' OR ''1''=''1'");
        });
    });

    it("translates the escaped search literal in a config @SEARCH_QUERY filter", async () => {
        await sqlrenderRs(async () => {
            const svc = new DomainValuesSvc(
                referenceConfig,
                "patient.attributes.genderconceptid",
                100,
                injection
            );
            const query = await svc.generateQuery();
            const out = translate(query.queryString);
            expect(out.duckdb).toContain("'x'' OR ''1''=''1'");
            expect(out.postgresql).toContain("'x'' OR ''1''=''1'");
        });
    });

    it("would fail with the search text bound as a parameter", async () => {
        await sqlrenderRs(() => {
            const sql = `SELECT 1 FROM $$SCHEMA$$."T" WHERE "A" LIKE_REGEXPR ? FLAG 'i'`;
            expect(() => translateHanaToDuckdb(sql, "cdm", "vocab", "results", [{ value: "x", type: "text" }]))
                .toThrow("LIKE_REGEXPR");
            return Promise.resolve();
        });
    });
});
