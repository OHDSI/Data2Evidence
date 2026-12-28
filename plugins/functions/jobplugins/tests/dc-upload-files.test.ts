import "./_setup.ts";
import { assertEquals } from "@std/assert";
import { strToU8, zipSync } from "fflate";
import { DcUploadError, findAchillesTables, type UploadedFile } from "../src/services/DcUploadFiles.ts";

const RESULTS = `analysis_id,stratum_1,stratum_2,stratum_3,stratum_4,stratum_5,count_value
0,Synthea synthetic health database,1.7.2,2026-12-10,,,2694
1,,,,,,2694
`;
const DIST =
  `analysis_id,stratum_1,stratum_2,stratum_3,stratum_4,stratum_5,count_value,min_value,max_value,avg_value,stdev_value,median_value,p10_value,p25_value,p75_value,p90_value
0,Synthea,,,,,2694,,,,,,,,,
103,,,,,,2694,0,1,0.00074239049740163326,0.02,0,0,0,0,0
`;
const ANALYSIS =
  `analysis_id,analysis_name,stratum_1_name,stratum_2_name,stratum_3_name,stratum_4_name,stratum_5_name,is_default,category
2,"Persons, by ""gender""
and more",gender_concept_id,"","","","",1,Person
`;
// What R's write.csv makes of the same table: row numbers, quotes, upper case, NA and 1e+05.
const R_RESULTS = `"","ANALYSIS_ID","STRATUM_1","STRATUM_2","STRATUM_3","STRATUM_4","STRATUM_5","COUNT_VALUE"\r
"1",1,NA,NA,NA,NA,NA,1e+05\r
`;

const file = (originalname: string, content: string | Uint8Array, mimetype = ""): UploadedFile => ({
  originalname,
  mimetype,
  buffer: typeof content === "string" ? strToU8(content) : content,
});
const zip = (entries: Record<string, string>) =>
  file("achilles.zip", zipSync(Object.fromEntries(Object.entries(entries).map(([k, v]) => [k, strToU8(v)]))));
const csvs = (results = RESULTS, dist = DIST, analysis = ANALYSIS) => [
  file("a.csv", results),
  file("b.csv", dist),
  file("c.csv", analysis),
];
const errorOf = (run: () => unknown) => {
  try {
    run();
  } catch (error) {
    return error instanceof DcUploadError ? [error.code, ...(error.missing ?? [])].join(" ") : `unexpected: ${error}`;
  }
  return "no error";
};

Deno.test("tables are recognised by their columns, whatever the file names", () => {
  assertEquals(findAchillesTables(csvs()), {
    achilles_results: { file: "a.csv" },
    achilles_results_dist: { file: "b.csv" },
    achilles_analysis: { file: "c.csv" },
  });
  const packed = zip({
    "export/one.csv": RESULTS,
    "export/two.csv": DIST,
    "export/three.CSV": ANALYSIS,
    "export/heel.csv": "rule_id,warning\n1,x\n",
    "export/readme.txt": "hi",
    "__MACOSX/export/._one.csv": "\0\x05",
  });
  assertEquals(findAchillesTables([packed]), {
    achilles_results: { file: "achilles.zip", entry: "export/one.csv" },
    achilles_results_dist: { file: "achilles.zip", entry: "export/two.csv" },
    achilles_analysis: { file: "achilles.zip", entry: "export/three.CSV" },
  });
});

Deno.test("content checks accept R's CSVs and tell damaged, wrong and incomplete files apart", () => {
  const good = zip({ "a.csv": RESULTS, "b.csv": DIST, "c.csv": ANALYSIS });
  const cases: [string, UploadedFile[]][] = [
    ["no error", csvs(R_RESULTS)],
    ["no error", csvs("\uFEFF" + RESULTS.trimEnd())],
    ["no error", csvs(RESULTS, DIST.split("\n")[0])],
    ["missing achilles_analysis", [zip({ "a.csv": RESULTS, "b.csv": DIST })]],
    ["invalid", [zip({ "readme.txt": "hi" })]],
    ["invalid", [...csvs(), file("d.csv", RESULTS)]],
    ["invalid", csvs(`${RESULTS}1,,,,,,many\n`)],
    ["corrupt", [file("a.zip", "not a zip, but long enough to look for one")]],
    ["corrupt", [file("a.zip", good.buffer.subarray(0, 200))]],
    ["corrupt", csvs(`${RESULTS}1,"open,,,,,1\n`)],
  ];
  cases.forEach(([expected, upload], i) => assertEquals(errorOf(() => findAchillesTables(upload)), expected, `case ${i}`));
});

Deno.test("a zip that unpacks to too much is refused while unpacking", () => {
  const packed = zip({ "a.csv": RESULTS + "1,,,,,,1\n".repeat(200_000) });
  assertEquals(errorOf(() => findAchillesTables([packed], 100_000)), "unpacked-size");
});
