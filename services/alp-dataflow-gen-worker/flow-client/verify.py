"""Run from outside the source tree against the installed wheel."""
from importlib.metadata import distribution
from pathlib import Path
import sys

dist = distribution("d2e-flow-client")
root = Path(dist.locate_file("_shared_flow_utils")).resolve()
assert root.is_relative_to(Path(sys.prefix).resolve()), root
sources = list(root.rglob("*.py"))
assert not any("tests" in p.parts for p in sources)
for path in sources:
    compile(path.read_bytes(), str(path), "exec")
for module in (
    "dao/DBDao", "dao/daobase", "dao/ibisdao", "dao/trexdao", "dao/sqlalchemydao",
    "logger/logger", "types", "rutils", "api/BaseAPI", "api/PortalServerAPI",
    "api/StrategusResultsAPI", "api/StrategusAnalysisAPI", "api/WebAPI",
    "api/AnalyticsSvcAPI", "api/StrategusResultsStorageAPI", "api/PrefectAPI",
):
    assert (root / f"{module}.py").is_file(), module
for dialect in ("hana", "postgres", "trex"):
    assert (root / "sql_scripts" / dialect / "results_schema.sql").read_text().strip()
print(f"Verified d2e-flow-client {dist.version} ({len(sources)} modules)")
