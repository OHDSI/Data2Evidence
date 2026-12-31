const STRATA = [1, 2, 3, 4, 5].map((n) => `stratum_${n}`);
const DIST_VALUES = ["min", "max", "avg", "stdev", "median", "p10", "p25", "p75", "p90"].map((name) => `${name}_value`);

export const ACHILLES_TABLES = ["achilles_results", "achilles_results_dist", "achilles_analysis"] as const;
export type AchillesTable = (typeof ACHILLES_TABLES)[number];

type NumberRule = "integer" | "integer?" | "number?";
const TABLES: Record<AchillesTable, { columns: string[]; numbers: Record<string, NumberRule>; mayBeEmpty?: boolean }> = {
  achilles_results: {
    columns: ["analysis_id", ...STRATA, "count_value"],
    numbers: { analysis_id: "integer", count_value: "integer" },
  },
  achilles_results_dist: {
    columns: ["analysis_id", ...STRATA, "count_value", ...DIST_VALUES],
    numbers: {
      analysis_id: "integer",
      count_value: "integer?",
      ...Object.fromEntries(DIST_VALUES.map((column) => [column, "number?" as const])),
    },
    mayBeEmpty: true,
  },
  // is_default and category are missing from older Achilles versions.
  achilles_analysis: {
    columns: ["analysis_id", "analysis_name", ...STRATA.map((stratum) => `${stratum}_name`)],
    numbers: { analysis_id: "integer", is_default: "integer?" },
  },
};

export class CsvError extends Error {
  constructor(readonly code: "corrupt" | "invalid") {
    super(code);
  }
}

// No Achilles value is near this long; an unclosed quote would otherwise collect the whole file.
const MAX_FIELD_LENGTH = 100_000;

const NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i;

const isValidNumber = (value: string, rule: NumberRule) => {
  const text = value.trim();
  // R writes a missing value as NA.
  if (text === "" || text === "NA") return rule.endsWith("?");
  // R also writes 100000 as 1e+05, so an integer is judged by its value.
  return NUMBER.test(text) && Number.isFinite(Number(text)) && (rule === "number?" || Number.isInteger(Number(text)));
};

/** The table with these header columns. The distribution table has every results column too, so it goes first. */
function tableOf(columns: string[]): AchillesTable | undefined {
  const order: AchillesTable[] = ["achilles_results_dist", "achilles_results", "achilles_analysis"];
  return order.find((table) => TABLES[table].columns.every((column) => columns.includes(column)));
}

/**
 * Checks one Achilles CSV chunk by chunk, so a large file is never held in memory.
 * `table` stays undefined when the header isn't an Achilles table; its rows are then ignored.
 */
export class AchillesCsvChecker {
  table?: AchillesTable;
  private decoder = new TextDecoder("utf-8", { fatal: true });
  private row: string[] = [];
  private field = "";
  private state: "start" | "plain" | "quoted" | "quote-in-quoted" = "start";
  private width?: number;
  private numbers: [number, NumberRule][] = [];
  private rows = 0;

  push(bytes: Uint8Array) {
    this.parse(this.decode(bytes, true));
  }

  finish() {
    this.parse(this.decode(new Uint8Array(), false));
    if (this.state === "quoted") throw new CsvError("corrupt");
    if (this.row.length > 0 || this.state !== "start") this.endRow();
    if (this.table && this.rows === 0 && !TABLES[this.table].mayBeEmpty) throw new CsvError("invalid");
  }

  private decode(bytes: Uint8Array, stream: boolean) {
    try {
      return this.decoder.decode(bytes, { stream });
    } catch {
      throw new CsvError("corrupt");
    }
  }

  private parse(text: string) {
    for (const char of text) {
      if (this.field.length > MAX_FIELD_LENGTH) throw new CsvError("corrupt");
      if (this.state === "quoted") {
        if (char === '"') this.state = "quote-in-quoted";
        else this.field += char;
      } else if (char === '"' && this.state === "quote-in-quoted") {
        this.field += char;
        this.state = "quoted";
      } else if (char === '"' && this.state === "start") {
        this.state = "quoted";
      } else if (char === ",") {
        this.endField();
      } else if (char === "\n") {
        this.endRow();
      } else if (char !== "\r") {
        if (this.state === "quote-in-quoted") throw new CsvError("corrupt");
        this.field += char;
        this.state = "plain";
      }
    }
  }

  private endField() {
    this.row.push(this.field);
    this.field = "";
    this.state = "start";
  }

  private endRow() {
    const blank = this.row.length === 0 && this.state === "start";
    this.endField();
    const row = this.row;
    this.row = [];
    if (blank) return;
    if (this.width === undefined) return this.readHeader(row);
    if (!this.table) return;
    if (row.length !== this.width) throw new CsvError("corrupt");
    if (!this.numbers.every(([index, rule]) => isValidNumber(row[index], rule))) throw new CsvError("invalid");
    this.rows++;
  }

  private readHeader(row: string[]) {
    const columns = row.map((column) => column.trim().toLowerCase());
    this.width = columns.length;
    this.table = tableOf(columns);
    if (!this.table) return;
    // A repeated column would make it unclear which one is loaded.
    const used = [...TABLES[this.table].columns, "is_default", "category"];
    if (used.some((column) => columns.indexOf(column) !== columns.lastIndexOf(column))) throw new CsvError("invalid");
    this.numbers = Object.entries(TABLES[this.table].numbers)
      .map(([column, rule]): [number, NumberRule] => [columns.indexOf(column), rule])
      .filter(([index]) => index >= 0);
  }
}
