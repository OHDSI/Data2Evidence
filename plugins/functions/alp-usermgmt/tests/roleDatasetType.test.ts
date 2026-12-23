import { assertEquals } from "jsr:@std/assert";
import { ROLES, roleDatasetType, sourceUserScopeName } from "../src/const.ts";
import { UserGroupService } from "../src/services/UserGroupService.ts";
import { DATAMART_CASES } from "../../_shared/testing/webapi-datamart-cases.ts";

// The portal reports ownsWebApiSource on every dataset it lists. A data mart is
// an `omop` row, so without the flag its researcher role would lack the scope
// for its WebAPI source.

for (const c of DATAMART_CASES) {
  Deno.test(`role type for ${c.name} is ${c.roleType}`, () => {
    const listed = { type: c.dataset.type, ownsWebApiSource: c.ownsWebApiSource };
    assertEquals(roleDatasetType(listed), c.roleType);
  });
}

Deno.test("a hana__omop dataset keeps its own type", () => {
  assertEquals(roleDatasetType({ type: "hana__omop", ownsWebApiSource: true }), "hana__omop");
});

Deno.test("a dataset listed without the flag keeps its own type", () => {
  assertEquals(roleDatasetType({ type: "omop" }), "omop");
});

async function scopesFor(dataset: { id: string; tokenStudyCode: string; type: string; ownsWebApiSource: boolean }) {
  const svc = Object.create(UserGroupService.prototype);
  svc.portalAPI = { getDatasets: () => Promise.resolve([dataset]) };
  svc.logger = { warn: () => {} };
  const built = await svc.buildLogtoRoleName({ role: ROLES.STUDY_RESEARCHER, studyId: dataset.id });
  return built.scopes as string[];
}

Deno.test("a researcher on a data mart gets the scope for its WebAPI source", async () => {
  const scopes = await scopesFor({ id: "dm-1", tokenStudyCode: "DM", type: "omop", ownsWebApiSource: true });
  assertEquals(scopes.includes(sourceUserScopeName("dm-1")), true);
});

Deno.test("a researcher on a legacy omop child gets no WebAPI source scope", async () => {
  const scopes = await scopesFor({ id: "c-1", tokenStudyCode: "C", type: "omop", ownsWebApiSource: false });
  assertEquals(scopes.includes(sourceUserScopeName("c-1")), false);
});
