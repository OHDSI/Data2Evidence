import { Knex } from "knex";
import { env } from "../../env";

// The seed only inserts missing configs, so configs that are already stored keep their
// similarity search filters. Rewrite the shipped filters to a "contains" search.
const contains = (expression: string) =>
  `lower(${expression}) LIKE lower('%@SEARCH_QUERY%') ESCAPE '!'`;
const similar = (expression: string, threshold: string) =>
  `JARO_SIMILARITY(${expression}, '@SEARCH_QUERY') >= ${threshold}`;

const NAME = "@REF.CONCEPT_NAME";
const CODE = "@REF.CONCEPT_CODE";
const COHORT_NAME = "@RESULT_COHORT_DEF.cohort_definition_name";
const varchar = (column: string) => `CAST(${column} AS VARCHAR)`;

const SIMILAR_NAME =
  `JARO_SIMILARITY(lower(${NAME}), lower('@SEARCH_QUERY')) >= 0.65`;

// Fields that list a code or an ID but were searched by name only.
const NAME_AND_VALUE: Record<string, string> = {
  [CODE]: `(${contains(NAME)} OR ${contains(CODE)})`,
  "CAST (@REF.CONCEPT_ID AS VARCHAR)": `(${contains(NAME)} OR ${
    contains(varchar("@REF.CONCEPT_ID"))
  })`,
};

const ETHNICITY_ID =
  "@REF.DOMAIN_ID = 'Ethnicity' AND @REF.STANDARD_CONCEPT = 'S' AND ";
const REWRITES: [string, string][] = [
  [SIMILAR_NAME, contains(NAME)],
  // Listed before the general ID filter because its threshold differs.
  [
    ETHNICITY_ID + similar(varchar("@REF.CONCEPT_ID"), "0.65"),
    ETHNICITY_ID + contains(varchar("@REF.CONCEPT_ID")),
  ],
  ...["@REF.CONCEPT_ID", CODE, "@REF.concept_cd"].map((
    column,
  ): [string, string] => [
    similar(varchar(column), "0.85"),
    contains(varchar(column)),
  ]),
  [
    `JARO_SIMILARITY(${COHORT_NAME}, '%@SEARCH_QUERY%') >= 0.5`,
    contains(COHORT_NAME),
  ],
];

type Attribute = { referenceFilter?: unknown; referenceExpression?: unknown };

function toContains(attribute: Attribute): string {
  const filter = attribute.referenceFilter as string;
  const both = NAME_AND_VALUE[String(attribute.referenceExpression)];
  return REWRITES.reduce(
    (result, [from, to]) => result.replaceAll(from, () => to),
    both ? filter.replaceAll(SIMILAR_NAME, () => both) : filter,
  );
}

function toSimilar(attribute: Attribute): string {
  const filter = Object.values(NAME_AND_VALUE).reduce(
    (result, both) => result.replaceAll(both, () => SIMILAR_NAME),
    attribute.referenceFilter as string,
  );
  return REWRITES.reduce(
    (result, [from, to]) => result.replaceAll(to, () => from),
    filter,
  );
}

function rewriteFilters(
  node: unknown,
  rewrite: (attribute: Attribute) => string,
): boolean {
  if (!node || typeof node !== "object") return false;
  let changed = false;
  const attribute = node as Attribute;
  if (typeof attribute.referenceFilter === "string") {
    const filter = rewrite(attribute);
    changed = filter !== attribute.referenceFilter;
    attribute.referenceFilter = filter;
  }
  for (const child of Object.values(node)) {
    changed = rewriteFilters(child, rewrite) || changed;
  }
  return changed;
}

async function migrate(
  knex: Knex,
  marker: string,
  rewrite: (attribute: Attribute) => string,
): Promise<void> {
  const table = () =>
    knex.withSchema(env.PG_SCHEMA).table("ConfigDbModels_Config");
  const rows = await table()
    .select("Id", "Version", "Data")
    .whereRaw(`strpos("Data", ?) > 0`, [marker]);
  for (const { Id, Version, Data } of rows) {
    let config: unknown;
    try {
      config = JSON.parse(Data);
    } catch {
      console.warn(`Config ${Id} version ${Version} is not valid JSON, skipped`);
      continue;
    }
    if (rewriteFilters(config, rewrite)) {
      await table()
        .where({ Id, Version })
        .update({ Data: JSON.stringify(config) });
    }
  }
}

export async function up(knex: Knex): Promise<void> {
  await migrate(knex, "JARO_SIMILARITY", toContains);
}

export async function down(knex: Knex): Promise<void> {
  await migrate(knex, "ESCAPE '!'", toSimilar);
}
