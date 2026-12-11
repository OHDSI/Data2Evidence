#!/usr/bin/env node
import dotenv from 'dotenv';
import fs from "node:fs/promises";
import { execFileSync } from 'node:child_process';

const args = process.argv.slice(2);
const vIndex_envfile = args.indexOf("-n");
let envfile;
if (vIndex_envfile !== -1 && !args[vIndex_envfile + 1].startsWith("-")) {
  envfile = args[vIndex_envfile + 1];
} else {
  envfile = ".env";
}
try {
  await fs.access(envfile);
  dotenv.config({ path: envfile, debug: false, quiet: true });
} catch {
  console.log(`FATAL ${envfile} not found`);
  process.exit(1);
}

const HANA_CONTAINER = process.env.HANA_CONTAINER_NAME || "hana";
const HANA_SQL_ADDRESS = "localhost:39041";
const EXPECTED_PERSON_COUNT = 2694;

const hanaPassword = process.env.HANA_SYSTEM_PASSWORD;
if (!hanaPassword) {
  console.log(`HANA_SYSTEM_PASSWORD is not set in ${envfile}`);
  process.exit(1);
}

// The password reaches hdbsql through the container environment, never argv.
function hdbsql(sql) {
  return execFileSync(
    "docker",
    [
      "exec", "-e", "HDBPW", HANA_CONTAINER, "sh", "-c",
      `. /usr/sap/HXE/HDB90/HDBSettings.sh >/dev/null; hdbsql -n ${HANA_SQL_ADDRESS} -u SYSTEM -p "$HDBPW" -j -a -x "$0"`,
      sql,
    ],
    { env: { ...process.env, HDBPW: hanaPassword }, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  ).trim();
}

function count(schema, table) {
  const value = Number.parseInt(hdbsql(`SELECT COUNT(*) FROM "${schema}"."${table}"`), 10);
  return Number.isNaN(value) ? -1 : value;
}

let schema;
try {
  schema = hdbsql(
    "SELECT SCHEMA_NAME FROM SYS.SCHEMAS WHERE SCHEMA_NAME LIKE 'CDM_DEMOHANA_%' ORDER BY SCHEMA_NAME DESC LIMIT 1",
  ).replace(/"/g, "");
} catch (error) {
  console.log(`Failed to query HANA in container '${HANA_CONTAINER}': ${error.stderr || error.message}`);
  process.exit(1);
}
if (!/^[A-Z0-9_]+$/.test(schema)) {
  console.log(`No HANA demo CDM schema (CDM_DEMOHANA_*) found`);
  process.exit(1);
}

let counts;
try {
  counts = {
    PERSON: count(schema, "PERSON"),
    OBSERVATION_PERIOD: count(schema, "OBSERVATION_PERIOD"),
    CONCEPT: count(schema, "CONCEPT"),
  };
} catch (error) {
  console.log(`Failed to count rows in HANA schema ${schema}: ${error.stderr || error.message}`);
  process.exit(1);
}
console.log(`HANA demo data in ${schema}: ${JSON.stringify(counts)}`);

if (counts.PERSON !== EXPECTED_PERSON_COUNT || counts.OBSERVATION_PERIOD <= 0 || counts.CONCEPT <= 0) {
  console.log(`HANA demo data check failed: expected PERSON = ${EXPECTED_PERSON_COUNT}, OBSERVATION_PERIOD > 0 and CONCEPT > 0`);
  process.exit(1);
}
console.log(`HANA demo data check passed.`);
