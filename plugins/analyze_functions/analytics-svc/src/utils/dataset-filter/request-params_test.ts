import * as assert from "@std/assert";
import { readJsonParam } from "./request-params.ts";

const filterParams = { age: { gte: 18, lte: 65 }, domains: ["death"] };

Deno.test("readJsonParam reads JSON values from a POST body", () => {
    const req = { method: "POST", body: { filterParams }, query: {} };
    assert.assertEquals(readJsonParam(req, "filterParams"), filterParams);
});

Deno.test("readJsonParam decodes URI-encoded JSON from a GET query", () => {
    const req = {
        method: "GET",
        body: {},
        query: {
            filterParams: encodeURIComponent(JSON.stringify(filterParams)),
        },
    };
    assert.assertEquals(readJsonParam(req, "filterParams"), filterParams);
});
