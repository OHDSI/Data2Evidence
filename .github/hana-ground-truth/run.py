"""Run the HANA statement corpus of sqlrender-rs natively on HANA Express over Eunomia.

Loads the Eunomia GiBleed CDM (synthetic data) into HANA, runs every statement of
fixtures/hana/corpus.jsonl with fixed parameter values per parameter type, and writes one
JSON file per statement id with the rows HANA returns, or HANA's error for a statement it
rejects. Parameter values are never written to the output.

usage: run.py --corpus corpus.jsonl --eunomia <dir of CSVs> --ddl53 <pg ddl> --ddl54 <pg ddl>
              --out <dir> [--meta key=value ...]
"""

import argparse
import csv
import datetime
import decimal
import json
import math
import os
import re
import sys
import threading
import time
from collections import Counter, OrderedDict

from hdbcli import dbapi

DATA = "EUNOMIA"  # base tables, upper-case columns
CDM = "CDM"
VOCAB = "VOCAB"
RESULTS = "RESULTS"
PLACEHOLDERS = {"$$SCHEMA$$": CDM, "$$VOCAB_SCHEMA$$": VOCAB, "$$RESULT_SCHEMA$$": RESULTS}

VOCAB_TABLES = {
    "CONCEPT", "VOCABULARY", "DOMAIN", "CONCEPT_CLASS", "CONCEPT_RELATIONSHIP", "RELATIONSHIP",
    "CONCEPT_SYNONYM", "CONCEPT_ANCESTOR", "SOURCE_TO_CONCEPT_MAP", "DRUG_STRENGTH",
}
# Created separately in RESULTS (and CDM.COHORT) with derived content.
SKIP_TABLES = {"COHORT", "COHORT_DEFINITION", "ATTRIBUTE_DEFINITION"}

# Synthetic values, one per parameter type.
PARAM_VALUES = {
    "text": "1",
    "integer": 10,
    "time": datetime.datetime(2000, 1, 1, 0, 0, 0),
}

# The plugin queries read the patient list from this temporary table.
PLUGIN_TABLE = '"#MRI_PLUGIN_abc123"'
PLUGIN_PATIENTS = 10  # the PLUGIN_PATIENTS smallest person ids

STATEMENT_TIMEOUT_S = 180

HANA_TYPES = {
    1: "TINYINT", 2: "SMALLINT", 3: "INTEGER", 4: "BIGINT", 5: "DECIMAL", 6: "REAL", 7: "DOUBLE",
    8: "CHAR", 9: "VARCHAR", 10: "NCHAR", 11: "NVARCHAR", 12: "BINARY", 13: "VARBINARY",
    14: "DATE", 15: "TIME", 16: "TIMESTAMP", 25: "CLOB", 26: "NCLOB", 27: "BLOB", 28: "BOOLEAN",
    29: "STRING", 30: "NSTRING", 47: "SMALLDECIMAL", 51: "TEXT", 52: "SHORTTEXT",
    55: "ALPHANUM", 61: "LONGDATE", 62: "SECONDDATE", 63: "DAYDATE", 64: "SECONDTIME",
}


def log(*a):
    print(*a, file=sys.stderr, flush=True)


# ------------------------------------------------------------------ CDM DDL


def parse_pg_ddl(path):
    """{TABLE: OrderedDict(COLUMN: pg type)} from an OMOP CDM PostgreSQL DDL file."""
    tables = OrderedDict()
    cur = None
    for line in open(path, encoding="utf-8"):
        m = re.match(r"\s*CREATE TABLE @cdmDatabaseSchema\.(\w+)", line)
        if m:
            cur = tables.setdefault(m.group(1).upper(), OrderedDict())
            continue
        m = re.match(r"\s+(\w+)\s+(\w+(?:\(\d+\))?)", line)
        if cur is not None and m:
            cur.setdefault(m.group(1).upper(), m.group(2).lower())
        if ");" in line:
            cur = None
    return tables


def hana_type(pg):
    if pg in ("integer",):
        return "INTEGER"
    if pg == "bigint":
        return "BIGINT"
    if pg == "date":
        return "DATE"
    if pg == "timestamp":
        return "TIMESTAMP"
    if pg == "numeric":
        return "DOUBLE"
    if pg == "text":
        return "NVARCHAR(5000)"
    m = re.match(r"varchar\((\d+)\)", pg)
    if m:
        return f"NVARCHAR({m.group(1)})"
    raise ValueError(pg)


def convert(value, typ):
    if value == "":
        return None
    if typ in ("INTEGER", "BIGINT"):
        return int(value)
    if typ == "DOUBLE":
        return float(value)
    if typ == "DATE":
        return datetime.date.fromisoformat(value[:10])
    if typ == "TIMESTAMP":
        v = value.rstrip("Z").replace("T", " ")
        return datetime.datetime.fromisoformat(v)
    return value


# ------------------------------------------------------------------ setup


def ex(cur, sql, quiet=False):
    try:
        cur.execute(sql)
        return True
    except dbapi.Error as e:
        if not quiet:
            log(f"setup: {e.errorcode} {e.errortext} :: {sql[:200]}")
        return False


def load(conn, eunomia_dir, ddl53, ddl54):
    t54 = parse_pg_ddl(ddl54)
    t53 = parse_pg_ddl(ddl53)
    tables = OrderedDict()
    for src in (t54, t53):
        for t, cols in src.items():
            if t in SKIP_TABLES:
                continue
            dst = tables.setdefault(t, OrderedDict())
            for c, ty in cols.items():
                dst.setdefault(c, hana_type(ty))

    cur = conn.cursor()
    for s in (DATA, CDM, VOCAB, RESULTS):
        ex(cur, f"DROP SCHEMA {s} CASCADE", quiet=True)
        ex(cur, f"CREATE SCHEMA {s}")

    for t, cols in tables.items():
        coldefs = ", ".join(f'"{c}" {ty}' for c, ty in cols.items())
        ex(cur, f'CREATE COLUMN TABLE {DATA}."{t}" ({coldefs})')
        path = os.path.join(eunomia_dir, f"{t}.csv")
        n = 0
        if os.path.exists(path):
            with open(path, newline="", encoding="utf-8") as fh:
                reader = csv.reader(fh)
                header = [h.upper() for h in next(reader)]
                keep = [i for i, h in enumerate(header) if h in cols]
                names = [header[i] for i in keep]
                types = [cols[h] for h in names]
                sql = (f'INSERT INTO {DATA}."{t}" ({", ".join(f"{chr(34)}{h}{chr(34)}" for h in names)}) '
                       f'VALUES ({", ".join("?" for _ in names)})')
                batch = []
                for row in reader:
                    batch.append(tuple(convert(row[i], ty) for i, ty in zip(keep, types)))
                    if len(batch) >= 20000:
                        cur.executemany(sql, batch)
                        n += len(batch)
                        batch = []
                if batch:
                    cur.executemany(sql, batch)
                    n += len(batch)
        conn.commit()
        log(f"loaded {t}: {n} rows")

        # D2E configs address the CDM with upper- and lower-case quoted table and column
        # names; expose every table under both names with every column under both cases.
        sel = []
        for c in cols:
            sel.append(f'"{c}"')
            if c.lower() != c:
                sel.append(f'"{c}" AS "{c.lower()}"')
        target = VOCAB if t in VOCAB_TABLES else CDM
        for name in {t, t.lower()}:
            ex(cur, f'CREATE VIEW {target}."{name}" AS SELECT {", ".join(sel)} FROM {DATA}."{t}"')

    derived(cur)
    conn.commit()
    return tables


def both_case_table(cur, schema, name, cols):
    """Column table with upper-case columns and lower-case generated twins."""
    defs = [f'"{c}" {ty}' for c, ty in cols]
    twins = [f'"{c.lower()}" {ty} GENERATED ALWAYS AS "{c}"' for c, ty in cols
             if c.lower() != c and ty != "NCLOB"]
    if not ex(cur, f'CREATE COLUMN TABLE {schema}."{name}" ({", ".join(defs + twins)})'):
        ex(cur, f'CREATE COLUMN TABLE {schema}."{name}" ({", ".join(defs)})')


def derived(cur):
    """Objects D2E queries reference that Eunomia does not have (listed in the README)."""
    cohort_cols = [("COHORT_DEFINITION_ID", "INTEGER"), ("SUBJECT_ID", "INTEGER"),
                   ("COHORT_START_DATE", "DATE"), ("COHORT_END_DATE", "DATE")]
    # Cohort 1: first gastrointestinal hemorrhage (concept 192671) per person.
    cohort_rows = (f"SELECT 1, PERSON_ID, MIN(CONDITION_START_DATE), MIN(CONDITION_START_DATE) "
                   f"FROM {DATA}.CONDITION_OCCURRENCE WHERE CONDITION_CONCEPT_ID = 192671 GROUP BY PERSON_ID")
    for schema in (RESULTS, CDM):
        both_case_table(cur, schema, "COHORT", cohort_cols)
        ex(cur, f'INSERT INTO {schema}."COHORT" (COHORT_DEFINITION_ID, SUBJECT_ID, COHORT_START_DATE, '
                f'COHORT_END_DATE) {cohort_rows}')

    cd_cols = [("COHORT_DEFINITION_ID", "INTEGER"), ("COHORT_DEFINITION_NAME", "NVARCHAR(255)"),
               ("COHORT_DEFINITION_DESCRIPTION", "NVARCHAR(5000)"), ("DEFINITION_TYPE_CONCEPT_ID", "INTEGER"),
               ("COHORT_DEFINITION_SYNTAX", "NCLOB"), ("SUBJECT_CONCEPT_ID", "INTEGER"),
               ("COHORT_INITIATION_DATE", "DATE")]
    both_case_table(cur, RESULTS, "COHORT_DEFINITION", cd_cols)
    ex(cur, f"INSERT INTO {RESULTS}.COHORT_DEFINITION (COHORT_DEFINITION_ID, COHORT_DEFINITION_NAME, "
            f"COHORT_DEFINITION_DESCRIPTION, DEFINITION_TYPE_CONCEPT_ID, COHORT_DEFINITION_SYNTAX, "
            f"SUBJECT_CONCEPT_ID, COHORT_INITIATION_DATE) VALUES (1, 'GI bleed', 'First GI bleed', 0, "
            f"'{{\"name\":\"GI bleed\"}}', 0, '2020-01-01')")

    # D2E GDM views (questionnaires, consent): not part of OMOP, created empty.
    ex(cur, f'CREATE COLUMN TABLE {CDM}."VIEW::GDM.CONSENT_BASE" (PERSON_ID INTEGER, '
            'CONSENT_DETAIL_ID BIGINT, PARENT_CONSENT_DETAIL_ID BIGINT, ATTRIBUTE_GROUP_ID BIGINT, '
            'ATTRIBUTE NVARCHAR(255), "TYPE" NVARCHAR(255), "VALUE" NVARCHAR(255), '
            'STATUS NVARCHAR(255), CREATED_AT TIMESTAMP)')
    ex(cur, f'CREATE COLUMN TABLE {CDM}."VIEW::GDM.QUESTIONNAIRE_RESPONSE_BASE" (PERSON_ID INTEGER, '
            'ID NVARCHAR(255), ITEM_ID NVARCHAR(255), LINK_ID NVARCHAR(255), "TEXT" NVARCHAR(255), '
            '"VALUE" NVARCHAR(255), VALUE_TYPE NVARCHAR(255), VALUECODING_CODE NVARCHAR(255), '
            '"LANGUAGE" NVARCHAR(255), STATUS NVARCHAR(255), AUTHORED TIMESTAMP, '
            'QUESTIONNAIRE_REFERENCE NVARCHAR(255), QUESTIONNAIRE_VERSION NVARCHAR(255), '
            'EXTENSION_EFFECTIVE_DATE_URL NVARCHAR(255), EXTENSION_VALUEDATE NVARCHAR(255))')

    # Achilles results, derived: analysis 1 (persons) and 3 (persons by year of birth).
    ex(cur, f"CREATE COLUMN TABLE {CDM}.ACHILLES_RESULTS (ANALYSIS_ID INTEGER, STRATUM_1 NVARCHAR(255), "
            "STRATUM_2 NVARCHAR(255), STRATUM_3 NVARCHAR(255), STRATUM_4 NVARCHAR(255), "
            "STRATUM_5 NVARCHAR(255), COUNT_VALUE BIGINT)")
    ex(cur, f"INSERT INTO {CDM}.ACHILLES_RESULTS (ANALYSIS_ID, COUNT_VALUE) "
            f"SELECT 1, COUNT(*) FROM {DATA}.PERSON")
    ex(cur, f"INSERT INTO {CDM}.ACHILLES_RESULTS (ANALYSIS_ID, STRATUM_1, COUNT_VALUE) "
            f"SELECT 3, TO_NVARCHAR(YEAR_OF_BIRTH), COUNT(*) FROM {DATA}.PERSON GROUP BY YEAR_OF_BIRTH")

    # Generic date-range table of the Property/Operator templates, derived from visits.
    ex(cur, f'CREATE VIEW {CDM}."visit" AS SELECT PERSON_ID AS "patient_id", '
            f'VISIT_START_DATE AS "start", VISIT_END_DATE AS "end" FROM {DATA}.VISIT_OCCURRENCE')

    # One-row table the config-expression fragments select from.
    ex(cur, f'CREATE COLUMN TABLE {CDM}."t" (ID INTEGER)')
    ex(cur, f'INSERT INTO {CDM}."t" VALUES (1)')

    # Mock-config tables of the DomainValuesSvc spec, empty.
    ex(cur, f'CREATE COLUMN TABLE {CDM}."FACT_TABLE" ("PATIENT_ID" INTEGER)')
    ex(cur, f'CREATE COLUMN TABLE {CDM}."DIM_TABLE" ("PATIENT_ID" INTEGER, "DIM_ID" INTEGER, '
            '"DIM_VALUE" NVARCHAR(255))')
    ex(cur, f'CREATE COLUMN TABLE {CDM}."DIM_ATTRIBUTE_TABLE" ("DIM_ID" INTEGER, '
            '"ATTRIBUTE_VALUE" NVARCHAR(255))')

    # MRI config store (FFHConfig upsert target).
    ex(cur, f'CREATE COLUMN TABLE {CDM}."ConfigDbModels_UserDefaultConfig" ("User" NVARCHAR(256) NOT NULL, '
            '"ConfigType" NVARCHAR(40) NOT NULL, "ConfigId" NVARCHAR(40), "ConfigVersion" NVARCHAR(20), '
            'PRIMARY KEY ("User", "ConfigType"))')


def session_setup(conn):
    cur = conn.cursor()
    ex(cur, f"SET SCHEMA {CDM}")
    defs = '"PERSON_ID" INTEGER, "person_id" INTEGER GENERATED ALWAYS AS "PERSON_ID"'
    if not ex(cur, f"CREATE LOCAL TEMPORARY COLUMN TABLE {PLUGIN_TABLE} ({defs})"):
        ex(cur, f'CREATE LOCAL TEMPORARY COLUMN TABLE {PLUGIN_TABLE} ("PERSON_ID" INTEGER, "person_id" INTEGER)')
        ex(cur, f'INSERT INTO {PLUGIN_TABLE} SELECT TOP {PLUGIN_PATIENTS} PERSON_ID, PERSON_ID '
                f'FROM {DATA}.PERSON ORDER BY PERSON_ID')
    else:
        ex(cur, f'INSERT INTO {PLUGIN_TABLE} ("PERSON_ID") SELECT TOP {PLUGIN_PATIENTS} PERSON_ID '
                f'FROM {DATA}.PERSON ORDER BY PERSON_ID')
    conn.commit()


# ------------------------------------------------------------------ run


def jsonable(v):
    if v is None or isinstance(v, (bool, int, str)):
        return v
    if isinstance(v, float):
        return v if math.isfinite(v) else str(v)
    if isinstance(v, decimal.Decimal):
        return str(v.normalize()) if v == v.to_integral_value() else str(v)
    if isinstance(v, datetime.datetime):
        return v.isoformat(sep=" ")
    if isinstance(v, (datetime.date, datetime.time)):
        return v.isoformat()
    if isinstance(v, (bytes, bytearray, memoryview)):
        return bytes(v).hex()
    if hasattr(v, "read"):
        return jsonable(v.read())
    return str(v)


def run_statement(conn, sql, params):
    cur = conn.cursor()
    timer = threading.Timer(STATEMENT_TIMEOUT_S, conn.cancel)
    timer.start()
    try:
        values = [PARAM_VALUES[p] for p in params]
        started = time.monotonic()
        cur.execute(sql, values) if values else cur.execute(sql)
        elapsed = time.monotonic() - started
        if cur.description:
            columns = [{"name": d[0], "type": HANA_TYPES.get(d[1], str(d[1]))} for d in cur.description]
            rows = [[jsonable(v) for v in r] for r in cur.fetchall()]
            return {"status": "ok", "columns": columns, "row_count": len(rows), "rows": rows}, elapsed
        return {"status": "ok", "affected_rows": cur.rowcount}, elapsed
    except dbapi.Error as e:
        return {"status": "error", "code": e.errorcode, "error": e.errortext}, None
    finally:
        timer.cancel()
        try:
            conn.rollback()
        except dbapi.Error:
            pass


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--corpus", required=True)
    ap.add_argument("--eunomia", required=True)
    ap.add_argument("--ddl53", required=True)
    ap.add_argument("--ddl54", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--meta", action="append", default=[])
    a = ap.parse_args()

    conn = dbapi.connect(address=os.environ["HANA_HOST"], port=int(os.environ["HANA_PORT"]),
                         user=os.environ["HANA_USER"], password=os.environ["HANA_PASSWORD"])
    conn.setautocommit(False)
    load(conn, a.eunomia, a.ddl53, a.ddl54)
    session_setup(conn)

    os.makedirs(a.out, exist_ok=True)
    statements = [json.loads(line) for line in open(a.corpus, encoding="utf-8") if line.strip()]
    errors = Counter()
    ok = 0
    slow = []
    for st in statements:
        sql = st["sql"]
        for k, v in PLACEHOLDERS.items():
            sql = sql.replace(k, v)
        result, elapsed = run_statement(conn, sql, st["params"])
        if result["status"] == "ok":
            ok += 1
            if elapsed and elapsed > 10:
                slow.append((st["id"], round(elapsed, 1)))
        else:
            # Group by the message with identifiers and positions blanked out.
            key = re.sub(r'(line \d+ col \d+ \(at pos \d+\))|"[^"]*"|\b\w*[0-9]\w*\b', "_", result["error"])
            errors[f'{result["code"]}: {key[:160]}'] += 1
        doc = OrderedDict([("id", st["id"])])
        doc.update(result)
        with open(os.path.join(a.out, f'{st["id"]}.json'), "w", encoding="utf-8") as fh:
            json.dump(doc, fh, ensure_ascii=False, separators=(",", ":"))
            fh.write("\n")
        log(f'{st["id"]}: {result["status"]}'
            + (f' {result.get("row_count", result.get("affected_rows"))}' if result["status"] == "ok"
               else f' {result["code"]} {result["error"][:200]}'))

    meta = OrderedDict(kv.split("=", 1) for kv in a.meta)
    meta.update({
        "statements": len(statements),
        "ok": ok,
        "rejected": len(statements) - ok,
        "params": {k: jsonable(v) for k, v in PARAM_VALUES.items()},
        "plugin_table_patients": f"{PLUGIN_PATIENTS} smallest person_id",
        "schemas": {k: v for k, v in PLACEHOLDERS.items()},
    })
    with open(os.path.join(a.out, "_meta.json"), "w", encoding="utf-8") as fh:
        json.dump(meta, fh, indent=2)
        fh.write("\n")

    summary = [f"statements: {len(statements)}, ok: {ok}, rejected: {len(statements) - ok}", ""]
    summary += [f"{n:4d}  {k}" for k, n in errors.most_common()]
    if slow:
        summary += ["", "slower than 10 s:"] + [f"  {i}: {s} s" for i, s in slow]
    text = "\n".join(summary)
    print(text)
    with open(os.path.join(a.out, "..", "summary.txt"), "w", encoding="utf-8") as fh:
        fh.write(text + "\n")


if __name__ == "__main__":
    main()
