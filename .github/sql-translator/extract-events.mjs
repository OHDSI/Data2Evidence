#!/usr/bin/env node
// Pulls the SQL translator's structured events out of a trex container log.
//
//   node extract-events.mjs <trex.log> <out dir>
//
// Writes <out dir>/events.jsonl (one parsed event per line) and <out dir>/load.json (wasm load
// failures, SQL_TRANSLATOR warnings, lines that looked like events but did not parse, and the
// worker boot times trex logs per function). Only these leave the log; the rest is not copied.

import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";

const [logFile, outDir] = process.argv.slice(2);
if (!logFile || !outDir) {
  console.error("usage: extract-events.mjs <trex.log> <out dir>");
  process.exit(2);
}
fs.mkdirSync(outDir, { recursive: true });

const EVENT_MARKER = '{"event":"sql_translator_';
const LOAD_MARKER = "sqlrender-rs could not be loaded";
const LOADED = /sqlrender-rs loaded in (\d+) ms/;
const MODE_MARKER = "is not one of legacy, shadow, sqlrender-rs";

const events = fs.createWriteStream(path.join(outDir, "events.jsonl"));
const load = { loadFailures: [], loadMs: [], modeWarnings: 0, unparsed: 0, events: 0, boots: {} };
const ANSI = /\x1b\[[0-9;]*m/g;
let boot = null;

function parseEvent(text) {
  try {
    return JSON.parse(text);
  } catch {
    const end = text.lastIndexOf("}");
    if (end < 0) return null;
    try {
      return JSON.parse(text.slice(0, end + 1));
    } catch {
      return null;
    }
  }
}

const rl = readline.createInterface({ input: fs.createReadStream(logFile), crlfDelay: Infinity });
for await (const raw of rl) {
  const line = raw.replace(ANSI, "");
  // trex's multi-line worker Boot event: event_type, then boot_time, then service_path.
  if (/event_type: "Boot"/.test(line)) boot = {};
  else if (boot) {
    const ms = /boot_time: (\d+)/.exec(line);
    if (ms) boot.ms = Number(ms[1]);
    const sp = /service_path: "([^"]+)"/.exec(line);
    if (sp) {
      if (boot.ms !== undefined) (load.boots[sp[1]] ??= []).push(boot.ms);
      boot = null;
    }
  }
  const at = line.indexOf(EVENT_MARKER);
  if (at >= 0) {
    const event = parseEvent(line.slice(at));
    if (event) {
      events.write(JSON.stringify(event) + "\n");
      load.events++;
    } else {
      load.unparsed++;
    }
    continue;
  }
  const l = line.indexOf(LOAD_MARKER);
  if (l >= 0) {
    load.loadFailures.push(line.slice(l, l + 500));
    continue;
  }
  const loaded = LOADED.exec(line);
  if (loaded) load.loadMs.push(Number(loaded[1]));
  if (line.includes(MODE_MARKER)) load.modeWarnings++;
}
events.end();
fs.writeFileSync(path.join(outDir, "load.json"), JSON.stringify(load, null, 1));
console.log(
  `boots=${Object.values(load.boots).flat().length} events=${load.events} unparsed=${load.unparsed} loadFailures=${load.loadFailures.length} modeWarnings=${load.modeWarnings}`,
);
