"""Build scoped packages from Git objects. Verify the exact archive before each use."""

import argparse
import hashlib
import io
import json
import subprocess
import sys
import tarfile
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
PINS = json.loads((HERE / "pins.json").read_bytes())
PACKAGES = PINS["packages"]


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def prepare(sibyl, d2e, output):
    # Exclude untracked files and edits from both checkouts.
    snapshot = subprocess.check_output(
        [
            "git",
            "-C",
            sibyl,
            "archive",
            PINS["sibyl"],
            "execution/build/package.py",
            "execution/hades",
            "execution/cohort_discovery",
            "execution/NOTICE.md",
            "execution/adapters/d2e",
            "execution/upstream.json",
            "execution/SibylRunner/R/prepared.R",
        ]
    )
    with tempfile.TemporaryDirectory() as tmp:
        with tarfile.open(fileobj=io.BytesIO(snapshot)) as source:
            source.extractall(tmp, filter="data")
        root = Path(tmp) / "execution"
        require(
            json.loads((root / "upstream.json").read_bytes())["commit"] == PINS["d2e"],
            "Unexpected D2E adapter baseline",
        )
        subprocess.run(
            [
                sys.executable,
                root / "build/package.py",
                "--d2e",
                d2e,
                "--version",
                PINS["version"],
                "--output",
                output,
            ],
            check=True,
        )
    for name in PACKAGES:
        verify(name, output)


def verify(name, artifacts):
    pin = PACKAGES[name]
    payload = (artifacts / f"{name}-{PINS['version']}.tgz").read_bytes()
    require(
        hashlib.sha256(payload).hexdigest() == pin["sha256"], f"{name} digest mismatch"
    )
    with tarfile.open(fileobj=io.BytesIO(payload)) as archive:
        metadata = json.load(archive.extractfile("package/package.json"))
    require(
        metadata["name"] == "@ohdsi/" + name and metadata["version"] == PINS["version"],
        "Unexpected scoped package",
    )
    group = metadata["trex"]["flow"]
    require(group["workQueue"] == "studies", "Unexpected queue")
    require(
        [f["name"] for f in group["flows"]] == pin["flows"], "Unexpected flow inventory"
    )
    for flow in group["flows"]:
        require(flow["command"] == "/app/run-flow.sh " + name, "Unexpected command")
    return payload, group["flows"]


def stage(name, artifacts, target, cache):
    payload, flows = verify(name, artifacts)
    baked = cache / name.removeprefix("sibyl-") / "baked"
    require((baked / ".d2e-env-ready").is_file(), "No baked runtime")
    with tarfile.open(fileobj=io.BytesIO(payload)) as archive:
        archive.extractall(target, filter="data")
    root = target / "package"
    inputs = ["pyproject.toml", "pixi.lock"]
    if name == "sibyl-hades-flow":
        inputs += ["renv.lock", "renv.aarch64.lock", "setup_r.sh", "rprofile_java.R"]
    else:
        inputs += ["setup_assets.sh"]
    for item in inputs:
        require(
            (baked / item).read_bytes() == (root / item).read_bytes(),
            f"{name}: baked runtime differs at {item}",
        )
    # Mirror the private-run layout used by run-flow.sh. Never select the newest
    # cached installation or merge legacy Python sources into a candidate run.
    envs = baked / ".pixi/envs"
    require((envs / "default").is_dir(), "Missing default environment")
    if name == "sibyl-cohort-discovery-flow":
        require((envs / "bunny").is_dir(), "Missing Bunny environment")
    (root / ".pixi").mkdir()
    (root / ".pixi/envs").symlink_to(envs.resolve(), target_is_directory=True)
    return flows


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sibyl", required=True, type=Path)
    parser.add_argument("--d2e", required=True, type=Path)
    parser.add_argument("--output", type=Path, default=HERE / "artifacts")
    args = parser.parse_args()
    prepare(args.sibyl, args.d2e, args.output)
