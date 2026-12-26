"""Build the TREX compatibility packages from the exact worker release."""

import argparse
import io
import json
import shutil
import tarfile
import tempfile
from pathlib import Path

from artifacts import HERE, PINS, prepare, require, runtime_inputs, verify

GENERATED = (
    "flows",
    "_shared_flow_utils",
    "__init__.py",
    "adapters",
    "SibylRunner",
    "NOTICE.md",
    "LICENSE",
)


def bridge(group, clean):
    metadata = json.loads((group / "package.json").read_bytes())
    name = {
        "@data2evidence/hades-flow": "sibyl-hades-flow",
        "@data2evidence/cohort-discovery-flow": "sibyl-cohort-discovery-flow",
    }[metadata["name"]]
    marker = group / ".sibyl-staged"
    if marker.exists():
        for item in GENERATED:
            path = group / item
            if path.is_dir():
                shutil.rmtree(path)
            else:
                path.unlink(missing_ok=True)
        marker.unlink()
    if clean:
        return
    require(
        not any((group / item).exists() for item in GENERATED),
        "Unexpected files in staging area",
    )
    source = HERE / "artifacts"
    if not (source / f"{name}-{PINS['version']}.tgz").is_file():
        prepare(source)
    payload, flows = verify(name, source)
    for flow in flows:
        flow["command"] = "/app/run-flow.sh " + name.removeprefix("sibyl-")
    require(flows == metadata["trex"]["flow"]["flows"], "TREX contract drift")
    with tempfile.TemporaryDirectory(dir=group) as tmp:
        with tarfile.open(fileobj=io.BytesIO(payload)) as archive:
            archive.extractall(tmp, filter="data")
        package = Path(tmp) / "package"
        for item in runtime_inputs(name):
            require(
                (group / item).read_bytes() == (package / item).read_bytes(),
                f"Runtime drift at {item}",
            )
        marker.touch()
        for item in GENERATED:
            if (package / item).exists():
                (package / item).rename(group / item)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--clean", action="store_true")
    bridge(Path.cwd(), parser.parse_args().clean)
