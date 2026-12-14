#!/usr/bin/env node
// Pulls the SQL translator's structured events out of a trex container log.
//
//   node extract-events.mjs <trex.log> <out dir>
//
// Writes <out dir>/events.jsonl (one parsed event per line) and <out dir>/load.json (wasm load
// failures, SQL_TRANSLATOR warnings, lines that looked like events but did not parse). Only the
// events and the load messages leave the log; the rest of it is not copied.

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
const MODE_MARKER = "is not one of legacy, shadow, sqlrender-rs";

const events = fs.createWriteStream(path.join(outDir, "events.jsonl"));
const load = { loadFailures: [], modeWarnings: 0, unparsed: 0, events: 0 };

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
for await (const line of rl) {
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
  if (line.includes(MODE_MARKER)) load.modeWarnings++;
}
events.end();
fs.writeFileSync(path.join(outDir, "load.json"), JSON.stringify(load, null, 1));
console.log(
  `events=${load.events} unparsed=${load.unparsed} loadFailures=${load.loadFailures.length} modeWarnings=${load.modeWarnings}`,
);
