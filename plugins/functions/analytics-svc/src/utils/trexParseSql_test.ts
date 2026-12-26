import { assert, assertEquals, assertRejects, assertThrows } from "@std/assert";
import { QueryObject } from "../../../_shared/alp-base-utils/src/QueryObject.ts";
import {
    loadSqlRenderRs,
    setTranslatorLogSink,
    SqlTranslationError,
} from "../../../_shared/alp-base-utils/src/helpers/sqlRenderRs.ts";
import { createTrexParseSql } from "./trexParseSql.ts";
import MRIEndpointErrorHandler from "./MRIEndpointErrorHandler.ts";

const UNSUPPORTED = `SELECT "concept_name" FROM $$VOCAB_SCHEMA$$."concept" WHERE "concept_name" LIKE_REGEXPR %s FLAG 'i'`;
const SUPPORTED = `SELECT "person_id" FROM $$SCHEMA_DIRECT_CONN$$."person" WHERE "year_of_birth" > %s`;

// The calling contract of trexsql's TrexConnection (plugins/runtime/ext/trex/js/dbconnection.js):
// execute() is async, calls the translation callback inside its try/catch and reports a throw
// through the query callback.
class TrexConnectionContract {
    public executed: string[] = [];
    private translatefn;

    constructor(translationMap) {
        this.translatefn = translationMap.duckdb;
    }

    // executeStreamQuery reports `new Error(err.message)`, which drops name, kind and construct.
    executeStreamQuery(sql, parameters, callback) {
        try {
            this.translatefn(sql, "cdm", "vocab", "results", parameters);
            callback(null, null);
        } catch (err) {
            callback(new Error(err.message), null);
        }
    }

    async execute(sql, parameters, callback) {
        try {
            const translated = this.translatefn(sql, "cdm", "vocab", "results", parameters);
            this.executed.push(translated);
            callback(null, [{ person_id: 1 }]);
        } catch (err) {
            callback(err instanceof Error ? err : new Error(String(err)), null);
        }
    }

    executeQuery(sql, parameters, callback) {
        this.execute(sql, parameters, (err, rows) => (err ? callback(err, null) : callback(null, rows)));
    }
}

async function withSqlRenderRs(body: () => Promise<void> | void) {
    const previous = Deno.env.get("SQL_TRANSLATOR");
    const previousSink = setTranslatorLogSink(() => {});
    Deno.env.set("SQL_TRANSLATOR", "sqlrender-rs");
    try {
        await loadSqlRenderRs();
        await body();
    } finally {
        setTranslatorLogSink(previousSink);
        if (previous === undefined) Deno.env.delete("SQL_TRANSLATOR");
        else Deno.env.set("SQL_TRANSLATOR", previous);
    }
}

Deno.test("parseSql throws a SqlTranslationError for an untranslatable statement", async () => {
    await withSqlRenderRs(() => {
        const parseSql = createTrexParseSql("pub__srcdb");
        const err = assertThrows(
            () => parseSql(UNSUPPORTED.replace("%s", "?"), "cdm", "vocab", "results", [{ value: "x", type: "text" }]),
            SqlTranslationError
        );
        assertEquals(err.kind, "Unsupported");
        assert(err.construct);
    });
});

Deno.test("parseSql resolves $$SCHEMA_DIRECT_CONN$$ to the direct connection's schema", async () => {
    await withSqlRenderRs(() => {
        const out = createTrexParseSql("pub__srcdb")(
            SUPPORTED.replace("%s", "?"),
            "cdm",
            "vocab",
            "results",
            [{ value: 1, type: "integer" }]
        );
        assert(/pub__srcdb\.("cdm"|cdm)\.("person"|person)/.test(out), out);
        assert(out.includes("$1"), out);
    });
});

Deno.test("a translation error in parseSql fails that query only and reaches the 500 body", async () => {
    await withSqlRenderRs(async () => {
        const connection: any = new TrexConnectionContract({ duckdb: createTrexParseSql("pub__srcdb") });

        const err = await assertRejects(() =>
            QueryObject.format(UNSUPPORTED, "search text").executeQuery(connection)
        );
        assertEquals((err as Error).name, "SqlTranslationError");
        const body = MRIEndpointErrorHandler({ err: err as Error, language: "en" });
        assertEquals(body.translationError?.kind, "Unsupported");
        assertEquals(body.translationError?.construct, (err as SqlTranslationError).construct);
        assert(!JSON.stringify(body).includes("search text"));

        // The same connection (and worker) keeps serving queries.
        const result = await QueryObject.format(SUPPORTED, "1990").executeQuery(connection);
        assertEquals(result.data, [{ person_id: 1 }]);
        assertEquals(connection.executed.length, 1);
    });
});

Deno.test("a translation error on the streaming path still names the construct in the 500 body", async () => {
    await withSqlRenderRs(() => {
        const connection: any = new TrexConnectionContract({ duckdb: createTrexParseSql("pub__srcdb") });
        const query = QueryObject.format(UNSUPPORTED, "search text")._prepareQuery();
        let reported: Error | null = null;
        connection.executeStreamQuery(query.sql, query.placeholders, (err) => {
            reported = err;
        });
        assert(reported);
        assertEquals((reported as Error).name, "Error");
        const body = MRIEndpointErrorHandler({ err: reported as Error, language: "en" });
        assertEquals(body.translationError?.kind, "Unsupported");
        assert(body.translationError?.construct);
        assert(!JSON.stringify(body).includes("search text"));
    });
});
