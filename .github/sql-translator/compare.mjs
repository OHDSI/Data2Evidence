#!/usr/bin/env node
// Compares the HTTP test runs made under SQL_TRANSLATOR=legacy, shadow and sqlrender-rs (the
// default). "sqlrender-rs-analytics" is sqlrender-rs for analytics-svc only, after a legacy setup.
//
//   node compare.mjs <results dir> <summary.md> <report.json>
//
// <results dir>/<mode>/ holds what _test-http-duckdb.yml captured for that mode: outcomes.json,
// responses.jsonl, events.jsonl, load.json. Missing modes are reported as missing.
//
// Exit code 1 when shadow mode is not invisible (the translator failed to load, shadow produced
// no events, or a test that passes under legacy does not pass under shadow), or when the default
// sqlrender-rs mode falls behind legacy (no outcomes, a load failure, or a test that passes under
// legacy does not pass under sqlrender-rs). Text and response differences are reported, never
// fatal; sqlrender-rs-analytics is informational.

import fs from "node:fs";
import path from "node:path";

const [resultsDir, summaryFile, reportFile] = process.argv.slice(2);
if (!resultsDir || !summaryFile || !reportFile) {
  console.error("usage: compare.mjs <results dir> <summary.md> <report.json>");
  process.exit(2);
}

const RS_MODES = {
  "sqlrender-rs": "every function translates with sqlrender-rs (the default), dataset setup and config writes included",
  "sqlrender-rs-analytics": "sqlrender-rs translates for analytics-svc only; dataset setup and config (every other function) stay on legacy",
};
const MODES = ["legacy", "shadow", ...Object.keys(RS_MODES)];

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}

function readJsonl(file) {
  if (!fs.existsSync(file)) return null;
  return fs
    .readFileSync(file, "utf8")
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => {
      try {
        return JSON.parse(l);
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

const runs = {};
for (const mode of MODES) {
  const dir = path.join(resultsDir, mode);
  const outcomes = readJson(path.join(dir, "outcomes.json"), null);
  runs[mode] = {
    present: fs.existsSync(dir),
    outcomes,
    responses: readJsonl(path.join(dir, "responses.jsonl")) ?? [],
    events: readJsonl(path.join(dir, "events.jsonl")) ?? [],
    load: readJson(path.join(dir, "load.json"), null),
    compileSize: fs.existsSync(path.join(dir, "compile-size.txt"))
      ? fs.readFileSync(path.join(dir, "compile-size.txt"), "utf8")
      : null,
  };
}

const cell = (s) =>
  String(s ?? "").replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/\r?\n|\r/g, " ");
// Truncates the escaped text, but never between a backslash and the character it escapes.
const short = (s, n = 160) => {
  const t = cell(s);
  if (t.length <= n) return t;
  let end = n - 1;
  let backslashes = 0;
  while (backslashes < end && t[end - 1 - backslashes] === "\\") backslashes++;
  if (backslashes % 2 === 1) end--;
  return t.slice(0, end) + "…";
};

// Token list with whitespace, keyword case and the optional AS keyword removed, and parameters
// written as their index (`$n` is n, the k-th `?` is k), to separate cosmetic differences from
// ones that can change the result. Quoted identifiers and string literals are kept as written.
const cosmetic = (s) => {
  let ordinal = 0;
  return (String(s ?? "").match(/"(?:[^"]|"")*"|'(?:[^']|'')*'|\$\d+|\?|[A-Za-z_][A-Za-z_0-9]*|\d+(?:\.\d+)?|\S/g) ?? [])
    .map((t) => {
      if (t[0] === '"' || t[0] === "'") return t;
      if (t === "?") return `$${++ordinal}`;
      if (/^\$\d+$/.test(t)) return t;
      return t.toLowerCase();
    })
    .filter((t) => t !== "as")
    .join(" ");
};

// ---------- events ----------
function eventStats(events) {
  const byOutcome = {};
  const errors = {};
  const diffs = new Map();
  let notLoaded = 0;
  let cosmeticOnly = 0;
  for (const e of events) {
    const key = `${e.target}|${e.outcome}`;
    byOutcome[key] ??= { target: e.target, outcome: e.outcome, events: 0, hashes: new Set() };
    byOutcome[key].events++;
    byOutcome[key].hashes.add(e.statementHash);
    if (e.outcome === "error") {
      if (e.kind === "NotLoaded") notLoaded++;
      const ek = `${e.target}|${e.kind}|${e.construct ?? ""}`;
      errors[ek] ??= { target: e.target, kind: e.kind, construct: e.construct ?? "", events: 0, hashes: new Set() };
      errors[ek].events++;
      errors[ek].hashes.add(e.statementHash);
    }
    if (e.outcome === "different" && !diffs.has(`${e.target}|${e.statementHash}`)) {
      const isCosmetic = cosmetic(e.legacy) === cosmetic(e.sqlrenderRs);
      if (isCosmetic) cosmeticOnly++;
      diffs.set(`${e.target}|${e.statementHash}`, {
        target: e.target,
        statementHash: e.statementHash,
        cosmeticOnly: isCosmetic,
        paramTypes: e.paramTypes,
        statement: e.statement,
        legacy: e.legacy,
        sqlrenderRs: e.sqlrenderRs,
      });
    }
  }
  return { byOutcome, errors, diffs, notLoaded, cosmeticOnly };
}

// ---------- outcomes ----------
function outcomeMap(outcomes) {
  const m = new Map();
  for (const o of outcomes ?? []) m.set(o.title, o);
  return m;
}

function responsesByTest(responses) {
  const m = new Map();
  for (const r of responses) {
    const k = r.test ?? "(outside tests)";
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(r);
  }
  return m;
}

const sig = (list) => (list ?? []).map((r) => `${r.method} ${r.path} ${r.status} ${r.bodyHash}`).join("\n");

function compareTo(base, other) {
  const b = outcomeMap(runs[base].outcomes);
  const o = outcomeMap(runs[other].outcomes);
  const br = responsesByTest(runs[base].responses);
  const or = responsesByTest(runs[other].responses);
  const titles = new Set([...b.keys(), ...o.keys(), ...br.keys(), ...or.keys()]);
  const outcomeDiffs = [];
  const responseDiffs = [];
  for (const t of [...titles].sort()) {
    const bs = b.get(t)?.state ?? "missing";
    const os = o.get(t)?.state ?? "missing";
    const constructs = [
      ...new Set(
        (or.get(t) ?? [])
          .filter((r) => r.translationError)
          .map((r) => `${r.translationError.kind}${r.translationError.construct ? `: ${r.translationError.construct}` : ""}`),
      ),
    ];
    if (bs !== os && (b.has(t) || o.has(t))) {
      outcomeDiffs.push({ title: t, [base]: bs, [other]: os, error: o.get(t)?.error, constructs });
    }
    const a = br.get(t) ?? [];
    const c = or.get(t) ?? [];
    const indices = [];
    for (let i = 0; i < Math.max(a.length, c.length); i++) {
      if (sig([a[i]].filter(Boolean)) !== sig([c[i]].filter(Boolean))) indices.push(i);
    }
    if (indices.length) {
      responseDiffs.push(withFirst({ title: t, responses: [a.length, c.length], indices, a, c, constructs }, base, other));
    }
  }
  return { outcomeDiffs, responseDiffs };
}

// The response lists are kept for re-filtering but left out of report.json.
function withFirst(d, base, other) {
  const at = d.indices[0];
  const out = {
    title: d.title,
    responses: d.responses,
    indices: d.indices,
    first: { [base]: d.a[at] ?? null, [other]: d.c[at] ?? null },
    constructs: d.constructs,
  };
  Object.defineProperty(out, "lists", { value: { a: d.a, c: d.c }, enumerable: false });
  return out;
}

const counts = (outcomes) => {
  const c = { passed: 0, failed: 0, pending: 0 };
  for (const o of outcomes ?? []) c[o.state] = (c[o.state] ?? 0) + 1;
  return c;
};

// ---------- build ----------
const report = { modes: {}, gate: { ok: true, reasons: [] } };
const md = [];
md.push("# SQL translator: legacy vs shadow vs sqlrender-rs (HTTP tests, DuckDB/PostgreSQL)");
md.push("");

for (const mode of MODES) {
  const r = runs[mode];
  report.modes[mode] = {
    present: r.present,
    tests: counts(r.outcomes),
    responses: r.responses.length,
    events: r.events.length,
    load: r.load,
  };
}

// Shadow gate
const shadow = runs.shadow;
const legacy = runs.legacy;
const fail = (msg) => {
  report.gate.ok = false;
  report.gate.reasons.push(msg);
};
if (!shadow.present || !shadow.outcomes) fail("shadow run produced no test outcomes");
if (!legacy.present || !legacy.outcomes) fail("legacy run produced no test outcomes, so shadow cannot be checked against it");
if (shadow.load?.loadFailures?.length) fail(`sqlrender-rs failed to load in shadow mode (${shadow.load.loadFailures.length} times)`);
const shadowStats = eventStats(shadow.events);
if (shadowStats.notLoaded) fail(`${shadowStats.notLoaded} shadow events report NotLoaded`);
if (shadow.present && shadow.events.length === 0) fail("shadow mode logged no translator events (SQL_TRANSLATOR not applied, or logs not captured)");
if (legacy.events.length) fail(`legacy mode logged ${legacy.events.length} translator events`);
let shadowCmp = { outcomeDiffs: [], responseDiffs: [] };
if (shadow.outcomes && legacy.outcomes) {
  shadowCmp = compareTo("legacy", "shadow");
  const broken = shadowCmp.outcomeDiffs.filter((d) => d.legacy === "passed");
  if (broken.length) fail(`${broken.length} tests pass under legacy but not under shadow`);
}

// sqlrender-rs is the default: it must pass whatever legacy passes.
const rs = runs["sqlrender-rs"];
if (!rs.present || !rs.outcomes) fail("sqlrender-rs run produced no test outcomes");
if (rs.load?.loadFailures?.length) fail(`sqlrender-rs failed to load in sqlrender-rs mode (${rs.load.loadFailures.length} times)`);
if (rs.outcomes && legacy.outcomes) {
  const broken = compareTo("legacy", "sqlrender-rs").outcomeDiffs.filter((d) => d.legacy === "passed");
  if (broken.length) fail(`${broken.length} tests pass under legacy but not under sqlrender-rs`);
}

md.push(`## Gate (shadow invisible, sqlrender-rs passes what legacy passes): ${report.gate.ok ? "PASS" : "FAIL"}`);
for (const r of report.gate.reasons) md.push(`- ${r}`);
const legacyFailed = (legacy.outcomes ?? []).filter((o) => o.state === "failed");
if (legacyFailed.length) {
  md.push(
    `- Warning (not fatal): ${legacyFailed.length} tests fail under legacy, so they cannot show a difference: ${legacyFailed
      .slice(0, 10)
      .map((o) => short(o.title, 80))
      .join("; ")}`,
  );
}
md.push("");

md.push("## Runs");
md.push("| mode | passed | failed | pending | responses | translator events | wasm load failures | wasm load ms (per worker) |");
md.push("|---|---|---|---|---|---|---|---|");
for (const mode of MODES) {
  const m = report.modes[mode];
  if (!m.present) {
    md.push(`| ${mode} | missing | | | | | | |`);
    continue;
  }
  md.push(
    `| ${mode} | ${m.tests.passed} | ${m.tests.failed} | ${m.tests.pending} | ${m.responses} | ${m.events} | ${m.load?.loadFailures?.length ?? "?"} | ${(m.load?.loadMs ?? []).join(", ")} |`,
  );
}
md.push("");
for (const mode of MODES) {
  for (const f of runs[mode].load?.loadFailures ?? []) md.push(`- ${mode}: \`${short(f, 300)}\``);
}
md.push("");

function median(xs) {
  const v = [...xs].sort((a, b) => a - b);
  return v.length ? v[Math.floor((v.length - 1) / 2)] : null;
}

// Worker boot times trex logs per function, and the size of its compiled copy of the functions.
function bootTables() {
  const services = new Set();
  for (const mode of MODES) for (const s of Object.keys(runs[mode].load?.boots ?? {})) services.add(s);
  const d2e = [...services].filter((s) => /\/(d2e-functions|analyze)\//.test(s)).sort();
  if (d2e.length) {
    md.push("## Worker boot time (ms, median / max / boots)");
    md.push(`| function | ${MODES.join(" | ")} |`);
    md.push(`|---|${MODES.map(() => "---").join("|")}|`);
    for (const s of d2e) {
      const cells = MODES.map((m) => {
        const v = runs[m].load?.boots?.[s];
        return v?.length ? `${median(v)} / ${Math.max(...v)} / ${v.length}` : "";
      });
      md.push(`| ${s.split(/\/(?:d2e-functions|analyze)\//)[1]} | ${cells.join(" | ")} |`);
    }
    md.push("");
  }
  const sizes = MODES.filter((m) => runs[m].compileSize);
  if (sizes.length) {
    md.push("## trex compile directory (KiB)");
    for (const m of sizes) {
      md.push(`- ${m}: ${runs[m].compileSize.split("\n").filter((l) => /sb-compile-trex(\/d2e-functions)?\/?$|sqlrender_wasm_bg/.test(l)).map((l) => l.trim().replace(/\s+/, " ")).join("; ")}`);
    }
    md.push("");
  }
  report.boots = Object.fromEntries(MODES.map((m) => [m, runs[m].load?.boots ?? {}]));
}

function eventTables(title, stats) {
  md.push(`## ${title}`);
  md.push("| target | outcome | events | distinct statements |");
  md.push("|---|---|---|---|");
  for (const v of Object.values(stats.byOutcome).sort((a, b) => `${a.target}${a.outcome}`.localeCompare(`${b.target}${b.outcome}`))) {
    md.push(`| ${v.target} | ${v.outcome} | ${v.events} | ${v.hashes.size} |`);
  }
  if (stats.diffs.size) {
    md.push("");
    md.push(
      `Text differences: ${stats.diffs.size} distinct statements, ${stats.cosmeticOnly} of them only in keyword case, whitespace or the optional AS.`,
    );
  }
  const errs = Object.values(stats.errors).sort((a, b) => b.events - a.events);
  if (errs.length) {
    md.push("");
    md.push("| target | kind | construct | events | distinct statements | statement hashes (first 5) |");
    md.push("|---|---|---|---|---|---|");
    for (const e of errs) {
      md.push(
        `| ${e.target} | ${e.kind} | ${cell(e.construct)} | ${e.events} | ${e.hashes.size} | ${[...e.hashes].slice(0, 5).join(" ")} |`,
      );
    }
  }
  md.push("");
}

bootTables();
eventTables("Shadow events", shadowStats);
const rsStats = {};
for (const mode of Object.keys(RS_MODES)) {
  rsStats[mode] = eventStats(runs[mode].events);
  if (runs[mode].present) eventTables(`${mode} mode: translation errors`, rsStats[mode]);
}

function diffTables(title, cmp, other) {
  if (title) md.push(`## ${title}`);
  if (!cmp.outcomeDiffs.length) md.push("No test outcome differs from legacy.");
  else {
    md.push(`| test | legacy | ${other} | translation error in responses | ${other} failure (first 200 chars) |`);
    md.push("|---|---|---|---|---|");
    for (const d of cmp.outcomeDiffs) {
      md.push(`| ${short(d.title)} | ${d.legacy} | ${d[other]} | ${cell(d.constructs.join("; "))} | ${short(d.error, 200)} |`);
    }
  }
  md.push("");
  md.push(`Tests whose responses differ from legacy (status or body hash, debug fields excluded): ${cmp.responseDiffs.length}`);
  if (cmp.responseDiffs.length) {
    md.push("");
    md.push(`| test | responses (legacy/${other}) | first differing request | legacy | ${other} | translation error |`);
    md.push("|---|---|---|---|---|---|");
    for (const d of cmp.responseDiffs) {
      const l = d.first.legacy;
      const o = d.first[other];
      const req = l ? `${l.method} ${l.path}` : o ? `${o.method} ${o.path}` : "";
      md.push(
        `| ${short(d.title)} | ${d.responses[0]}/${d.responses[1]} | ${cell(req)} | ${l ? `${l.status} ${l.bodyHash}` : "-"} | ${o ? `${o.status} ${o.bodyHash}` : "-"} | ${cell(d.constructs.join("; "))} |`,
      );
    }
  }
  md.push("");
}

diffTables("Shadow vs legacy (must not differ in outcome)", shadowCmp, "shadow");

function isConfigVersionTypeOnly(parts, metaTypes, [legacyVersion, otherVersion]) {
  if (parts.some((p) => p !== "meta")) return false;
  if (metaTypes.length !== 1 || metaTypes[0] !== "configVersion: number → string") return false;
  try {
    return String(JSON.parse(legacyVersion)) === JSON.parse(otherVersion);
  } catch {
    return false;
  }
}

// For config responses the capture records per-part hashes, meta field types and the config
// version: list which parts differ, so a body difference has a cause without logging the body.
function configDiffs(cmp, mode) {
  const rows = [];
  for (const d of cmp.responseDiffs) {
    for (const i of d.indices) {
      const l = d.lists.a[i]?.config;
      const o = d.lists.c[i]?.config;
      if (!l || !o) continue;
      const parts = [...new Set([...Object.keys(l.parts ?? {}), ...Object.keys(o.parts ?? {})])]
        .filter((k) => l.parts?.[k] !== o.parts?.[k]);
      const metaTypes = [...new Set([...Object.keys(l.metaTypes ?? {}), ...Object.keys(o.metaTypes ?? {})])]
        .filter((k) => l.metaTypes?.[k] !== o.metaTypes?.[k])
        .map((k) => `${k}: ${l.metaTypes?.[k] ?? "-"} → ${o.metaTypes?.[k] ?? "-"}`);
      const configVersion = [l.configVersion ?? "-", o.configVersion ?? "-"];
      rows.push({
        title: d.title,
        index: i,
        parts,
        metaTypes,
        configVersion,
        // meta.configVersion is a string under sqlrender-rs, as HANA returns it (the Version
        // column is text); legacy's regex drops TO_VARCHAR and returns a number.
        expected: isConfigVersionTypeOnly(parts, metaTypes, configVersion),
      });
    }
  }
  cmp.configDiffs = rows;
  if (!rows.length) return;
  md.push(`Config responses that differ (${mode}): which top-level parts differ, meta type changes, meta.configVersion`);
  md.push("");
  md.push(`| test | differing parts | meta type changes | configVersion legacy → ${mode} | expected |`);
  md.push("|---|---|---|---|---|");
  for (const r of rows) {
    md.push(`| ${short(r.title)} | ${cell(r.parts.join(", "))} | ${cell(r.metaTypes.join("; "))} | ${cell(`${r.configVersion[0]} → ${r.configVersion[1]}`)} | ${r.expected ? "yes" : ""} |`);
  }
  md.push("");
}

// A response that also differs between legacy and shadow (which returns legacy SQL) at the
// same position in the same test is run-to-run noise, not a translator difference.
const noisy = new Set(shadowCmp.responseDiffs.flatMap((d) => d.indices.map((i) => `${d.title}#${i}`)));
const rsCmps = {};
for (const [mode, scope] of Object.entries(RS_MODES)) {
  if (!(runs[mode].outcomes && legacy.outcomes)) {
    md.push(`## ${mode} vs legacy`);
    md.push(runs[mode].present ? "Not compared: a run produced no outcomes." : "Not run.");
    md.push("");
    continue;
  }
  const cmp = compareTo("legacy", mode);
  let noiseResponses = 0;
  const noiseTests = new Set();
  cmp.responseDiffs = cmp.responseDiffs
    .map((d) => {
      // A changed status is never noise.
      const kept = d.indices.filter(
        (i) => !noisy.has(`${d.title}#${i}`) || d.lists.a[i]?.status !== d.lists.c[i]?.status,
      );
      noiseResponses += d.indices.length - kept.length;
      if (kept.length < d.indices.length) noiseTests.add(d.title);
      if (!kept.length) return null;
      return withFirst({ ...d, indices: kept, a: d.lists.a, c: d.lists.c }, "legacy", mode);
    })
    .filter(Boolean);
  cmp.responseNoise = { tests: noiseTests.size, responses: noiseResponses };
  rsCmps[mode] = cmp;
  md.push(`## ${mode} vs legacy (result equality, informational)`);
  md.push(
    `Scope: ${scope}; ${noiseResponses} responses in ${noiseTests.size} tests are ` +
      `excluded as noise (same status, and the body differs between legacy and shadow too).`,
  );
  md.push("");
  diffTables("", cmp, mode);
  configDiffs(cmp, mode);
}

report.shadow = {
  events: Object.values(shadowStats.byOutcome).map((v) => ({ ...v, hashes: v.hashes.size })),
  errors: Object.values(shadowStats.errors).map((v) => ({ ...v, hashes: [...v.hashes] })),
  textDiffs: shadowStats.diffs.size,
  cosmeticOnly: shadowStats.cosmeticOnly,
  outcomeDiffs: shadowCmp.outcomeDiffs,
  responseDiffs: shadowCmp.responseDiffs,
};
report.sqlrenderRs = Object.fromEntries(
  Object.keys(RS_MODES).map((mode) => [
    mode,
    {
      errors: Object.values(rsStats[mode].errors).map((v) => ({ ...v, hashes: [...v.hashes] })),
      outcomeDiffs: rsCmps[mode]?.outcomeDiffs ?? [],
      responseDiffs: rsCmps[mode]?.responseDiffs ?? [],
      responseNoise: rsCmps[mode]?.responseNoise ?? null,
      configDiffs: rsCmps[mode]?.configDiffs ?? [],
    },
  ]),
);

fs.writeFileSync(summaryFile, md.join("\n") + "\n");
fs.writeFileSync(reportFile, JSON.stringify(report, null, 1));
fs.writeFileSync(
  path.join(path.dirname(reportFile), "shadow-diffs.jsonl"),
  [...shadowStats.diffs.values()].map((d) => JSON.stringify(d)).join("\n") + "\n",
);
console.log(md.join("\n"));
process.exit(report.gate.ok ? 0 : 1);
