import assert from "node:assert/strict";
import axios from "axios";
import { env, services } from "../env";
import { HTTPMethod } from "../types";
import { FhirServerAPI } from "./FhirServerAPI.ts";

Deno.test("protected readiness and repeated search filters use gateway credentials", async () => {
  const saved = [services.fhirServer, env.FHIR__API_KEY];
  const original = axios.defaults.adapter;
  try {
    services.fhirServer = "http://trex:8094";
    env.FHIR__API_KEY = "current";
    const urls: string[] = [];
    axios.defaults.adapter = async (config) => {
      assert.equal(config.maxRedirects, 0);
      urls.push(axios.getUri(config));
      if (!config.url?.endsWith("/health")) {
        if (config.headers.get("X-FHIR-API-Key") !== "current") throw new Error("gateway rejected");
        assert.equal(config.headers.get("Authorization"), "Bearer user");
      }
      return { status: 200, data: [], statusText: "OK", config, headers: {} };
    };
    const api = new FhirServerAPI("Bearer user");
    await api.healthCheck();
    assert.equal(urls[1], "http://trex:8094/datasets");
    await api.forwardRequest("demo", HTTPMethod.GET, "Patient",
      { _lastUpdated: ["ge2020-01-01", "lt2021-01-01"] }, {},
      { "x-FhIr-API-kEy": "client", "AUTHORIZATION": "client" });
    assert.deepEqual(new URL(urls[2]).searchParams.getAll("_lastUpdated[]"), ["ge2020-01-01", "lt2021-01-01"]);
    env.FHIR__API_KEY = "expired";
    await assert.rejects(api.healthCheck(), /gateway rejected/);
  } finally {
    axios.defaults.adapter = original;
    [services.fhirServer, env.FHIR__API_KEY] = saved;
  }
});
