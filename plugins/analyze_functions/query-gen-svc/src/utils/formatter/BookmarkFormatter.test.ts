import { assertEquals } from "@std/assert";
import { bookmarkToIFRBackend, resolveAxisPosition } from "./BookmarkFormatter";

const filter = {
  configMetadata: { id: "cfg", version: "A" },
  cards: { type: "BooleanContainer", op: "AND", content: [] },
};

Deno.test("bookmarkToIFRBackend maps categoryId axis entries", async () => {
  const ifr = await bookmarkToIFRBackend({
    filter,
    chartType: "stacked",
    axisSelection: [
      {
        attributeId: "patient.attributes.gender",
        categoryId: "x1",
        binsize: "10",
      },
      { attributeId: "n/a", categoryId: "x2", binsize: "n/a" },
      { attributeId: "patient.attributes.pcount", categoryId: "y1" },
    ],
  });
  assertEquals(ifr.axes, [
    {
      axis: "x",
      seq: 1,
      configPath: "patient",
      instanceID: "patient",
      id: "patient.attributes.gender",
      binsize: 10,
    },
    {
      axis: "y",
      seq: 1,
      configPath: "patient",
      instanceID: "patient",
      id: "patient.attributes.pcount",
    },
  ]);
});

Deno.test("bookmarkToIFRBackend maps wizard axis entries", async () => {
  const ifr = await bookmarkToIFRBackend({
    filter,
    chartType: "stacked",
    axisSelection: [
      {
        attributeId: "patient.attributes.gender",
        axis: "x1",
        configPath: "patient",
        instanceID: "patient.attributes.gender",
        seq: 0,
      },
      {
        attributeId: "n/a",
        axis: "x2",
        configPath: "n/a",
        instanceID: "n/a",
        seq: 1,
      },
      {
        attributeId: "patient.attributes.yearOfBirth",
        axis: "stack",
        configPath: "patient",
        instanceID: "patient.attributes.yearOfBirth",
        seq: 3,
      },
      {
        attributeId: "patient.attributes.pcount",
        axis: "y",
        configPath: "patient",
        instanceID: "patient.attributes.pcount",
        seq: 4,
      },
    ],
  });
  assertEquals(
    ifr.axes.map((a) => [a.axis, a.seq, a.id]),
    [
      ["x", 1, "patient.attributes.gender"],
      ["x", 4, "patient.attributes.yearOfBirth"],
      ["y", 1, "patient.attributes.pcount"],
    ],
  );
});

Deno.test("resolveAxisPosition handles each axis shape", () => {
  assertEquals(resolveAxisPosition({ categoryId: "x3" }), { axis: "x", seq: 3 });
  assertEquals(resolveAxisPosition({ measureId: "y1" }), { axis: "y", seq: 1 });
  assertEquals(resolveAxisPosition({ axis: "x2", seq: 1 }), { axis: "x", seq: 2 });
  assertEquals(resolveAxisPosition({ axis: "y", seq: 4 }), { axis: "y", seq: 1 });
  assertEquals(resolveAxisPosition({ axis: "stack", seq: 3 }), { axis: "x", seq: 4 });
  assertEquals(resolveAxisPosition({ axis: "y" }), { axis: "y", seq: 1 });
  assertEquals(resolveAxisPosition({ attributeId: "n/a" }), null);
});
