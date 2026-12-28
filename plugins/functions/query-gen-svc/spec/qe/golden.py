"""Run from query-gen-svc with Deno and Python DuckDB installed."""
import json
import os
from collections import Counter
from pathlib import Path
import subprocess

import duckdb

patients = [
    # ID, gender, age, concept
    (1, "F", 17, 10),
    (2, "M", 18, 20),
    (3, "F", 19, 10),
    (4, "M", 65, 30),
    (5, "F", 66, None),
    (6, "M", None, 20),
]
db = duckdb.connect(":memory:")
db.execute('''CREATE TABLE "legacy.cdw.db.models::DWViews.Patient"
              (PatientID INTEGER, GenderValue VARCHAR, Age INTEGER, Code INTEGER)''')
db.executemany('INSERT INTO "legacy.cdw.db.models::DWViews.Patient" VALUES (?,?,?,?)', patients)
cases = json.loads(Path(__file__).with_name("cohorts.json").read_text())
expected = {case["name"]: case["ids"] for case in cases}
output = subprocess.check_output(
    ["deno", "run", "--sloppy-imports", "--allow-read", "--allow-env", "--no-check", "spec/qe/golden.ts"],
    env=dict(os.environ, SQL_RETURN_ON="false", USE_LIKE_SEARCH="false",
             LOCAL_DEBUG="false", SERVICE_ROUTES="{}", SQL_TRANSLATOR="legacy"),
    text=True,
)
queries = json.loads(output.splitlines()[-1])
assert len(expected) == len(cases) > 0
pending = {(name, axis) for name in expected for axis in ("subject", "gender")}
for query in queries:
    name, axis = query["name"], query["axis"]
    pending.remove((name, axis))
    ids = expected[name]
    groups = Counter((pid if axis == "subject" else gender)
                     for pid, gender, _, _ in patients if pid in ids)
    assert sum(groups.values()) == len(ids), name
    target = sorted(groups.items()) or [(None, None)]
    for translator in ("legacy", "rust"):
        result = db.execute(query[translator], query["params"])
        columns = [col[0] for col in result.description]
        rows = [dict(zip(columns, row)) for row in result.fetchall()]
        counts = sorted((r["patient.attributes." + axis], r["patient.attributes.pcount"]) for r in rows)
        assert counts == target, (name, translator, axis, counts, target)
        assert all(r["totalpcount"] == len(ids) for r in rows), (name, translator, rows)
assert not pending, pending
print(f"{len(cases)} cohorts passed across {2 * len(queries)} DuckDB queries")
