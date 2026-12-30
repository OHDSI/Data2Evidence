import assert from "node:assert/strict";
import { completePatientListRequest } from "./PatientListEndpoint.ts";

const complete = (request: unknown) =>
    JSON.parse(
        completePatientListRequest(JSON.stringify(request), "cfg", "A")
    );

Deno.test("adds config and empty axes to an IFR that lacks them", () => {
    const cards = { content: [], type: "BooleanContainer", op: "OR" };
    assert.deepEqual(complete({ cards }), {
        cards,
        configData: { configId: "cfg", configVersion: "A" },
        axes: [],
    });
});

Deno.test("keeps the config and axes an IFR already has", () => {
    const request = {
        cards: { content: [] },
        configData: { configId: "other", configVersion: "B" },
        axes: [{ id: "patient.attributes.pid" }],
    };
    assert.deepEqual(complete(request), request);
});

Deno.test("adds config metadata to a bookmark filter without it", () => {
    const result = complete({ filter: { cards: { content: [] } } });
    assert.deepEqual(result.filter.configMetadata, { id: "cfg", version: "A" });
    assert.equal(result.configData, undefined);
    assert.equal(result.axes, undefined);
});

Deno.test("keeps a bookmark's own config metadata", () => {
    const filter = { cards: {}, configMetadata: { id: "x", version: "1" } };
    assert.deepEqual(complete({ filter }).filter.configMetadata, {
        id: "x",
        version: "1",
    });
});
