import * as assert from "@std/assert";
import { CohortIdSequenceDAO } from "./CohortIdSequenceDAO.ts";

Deno.test("next returns the sequence value as a number", async () => {
    const queries: string[] = [];
    const dao = new CohortIdSequenceDAO((run) =>
        run({
            query: (sql) => {
                queries.push(sql);
                // `pg` returns a bigint as a string.
                return Promise.resolve({ rows: [{ id: "61" }] });
            },
        })
    );

    assert.assertStrictEquals(await dao.next(), 61);
    assert.assertEquals(queries, [
        "SELECT nextval('webapi.cohort_definition_sequence') AS id",
    ]);
});

Deno.test("next throws when the query fails", async () => {
    const dao = new CohortIdSequenceDAO((run) =>
        run({ query: () => Promise.reject(new Error("permission denied")) })
    );

    await assert.assertRejects(() => dao.next(), Error, "permission denied");
});
