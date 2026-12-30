import { assertEquals } from "@std/assert";

const datasets = [
  { id: "no-cdm", schemaOption: "no_cdm", dialect: null, schemaName: null, vocabSchemaName: null, studyDetail: { name: "A" } },
  { id: "omop", schemaOption: "create_cdm", dialect: "postgres", schemaName: "cdm", vocabSchemaName: "vocab", studyDetail: { name: "B" } },
];

Deno.test("a dataset without a CDM does not break the source list", async () => {
  // Set before the imports, which read SERVICE_ROUTES at load time.
  Deno.env.set(
    "SERVICE_ROUTES",
    JSON.stringify({
      ...JSON.parse(Deno.env.get("SERVICE_ROUTES") || "{}"),
      portalServer: "http://localhost:0",
    }),
  );
  // deno-lint-ignore no-explicit-any
  const g = globalThis as any;
  const originalTrex = g.Trex;
  g.Trex = { tokioChannel: () => ({ get: () => Promise.resolve({ data: datasets }) }) };
  try {
    const { getSources } = await import("./source.service.ts");
    const { SourcesResponseDto } = await import("../dto/source.ts");
    const sources = SourcesResponseDto.parse(await getSources("Bearer t"));
    assertEquals(sources.map((s) => s.sourceKey), ["omop"]);
  } finally {
    g.Trex = originalTrex;
  }
});
