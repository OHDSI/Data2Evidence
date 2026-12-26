"""Candidate Prefect plans, explicit create-only registration and launcher checks."""

import argparse
import base64
import json
import os
import subprocess
import tempfile
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from uuid import UUID

from artifacts import HERE, PACKAGES, PINS, require, stage, verify

ARCHIVES = HERE / "artifacts"
CACHE = Path("/var/lib/d2e-flows")


def api(path, data=None, *, optional=False):
    url = os.environ["PREFECT_API_URL"].rstrip("/") + path
    headers = {"Content-Type": "application/json"}
    if key := os.getenv("PREFECT_API_KEY"):
        headers["Authorization"] = "Bearer " + key
    elif auth := os.getenv("PREFECT_API_AUTH_STRING"):
        headers["Authorization"] = "Basic " + base64.b64encode(auth.encode()).decode()
    req = Request(url, json.dumps(data).encode() if data else None, headers)
    try:
        with urlopen(req, timeout=15) as response:
            return json.load(response)
    except HTTPError as exc:
        if optional and exc.code == 404:
            return None
        raise


def plan(name, flow, pool):
    return {
        "name": "sibyl_" + flow["name"],
        "version": PINS["version"],
        "work_pool_name": pool,
        "work_queue_name": "studies",
        "entrypoint": flow["entrypoint"],
        "parameter_openapi_schema": flow["parameter_openapi_schema"],
        "schedules": [],
        "paused": True,
        "job_variables": {
            "command": flow["command"],
            "env": {"SIBYL_FLOW_SHA256": PACKAGES[name]["sha256"]},
        },
    }


def check_deployment(actual, expected):
    for key, value in expected.items():
        require(actual.get(key) == value, f"Candidate deployment mismatch: {key}")
    require(
        not any(actual.get(k) for k in ("path", "pull_steps", "storage_document_id")),
        "Candidate must execute from the verified working directory",
    )


def register(name, flow, pool, request=api):
    # Prefect POST /deployments is an upsert. Never send it for an existing
    # name. The legacy flow ID is reused, its deployment is never changed.
    original = flow["name"]
    expected = plan(name, flow, pool)
    legacy = request(f"/deployments/name/{original}/{original}")
    require(
        legacy["work_pool_name"] == pool and legacy["work_queue_name"] == "studies",
        "Expected a legacy studies process deployment in this pool",
    )
    expected["flow_id"] = legacy["flow_id"]
    path = f"/deployments/name/{original}/{expected['name']}"
    found = request(path, optional=True)
    if found is None:
        created = request("/deployments/", expected)
        found = request(path)
        require(found["id"] == created["id"], "Deployment changed during registration")
    check_deployment(found, expected)
    return found["id"]


def check_run(name, flows, env, request=api):
    require(
        env.get("SIBYL_FLOW_SHA256") == PACKAGES[name]["sha256"],
        "Missing or wrong flow digest",
    )
    run = request("/flow_runs/" + str(UUID(env["PREFECT__FLOW_RUN_ID"])))
    dep = request("/deployments/" + str(UUID(run["deployment_id"])))
    flow = next((f for f in flows if "sibyl_" + f["name"] == dep["name"]), None)
    require(
        flow is not None
        and dep["id"] == run["deployment_id"]
        and run["flow_id"] == dep["flow_id"],
        "Wrong candidate flow",
    )
    pool = env.get("D2E_WORKER_POOL") or env.get("PREFECT_POOL") or "process-pool"
    check_deployment(dep, plan(name, flow, pool))
    # Prefect gives a nonempty run-level override priority over the deployment.
    override = env.get("PREFECT__FLOW_ENTRYPOINT")
    require(
        not override or override == flow["entrypoint"],
        "Runtime entrypoint differs from verified Sibyl flow",
    )


def smoke():
    for name in PACKAGES:
        with tempfile.TemporaryDirectory() as tmp:
            flows = stage(name, ARCHIVES, Path(tmp), CACHE)
            for flow in flows:
                subprocess.run(
                    [
                        "pixi",
                        "run",
                        "--as-is",
                        "python",
                        "-c",
                        (
                            "from importlib import import_module; import sys; "
                            "m,f=sys.argv[1].rsplit('.',1); assert callable(getattr(import_module(m),f))"
                        ),
                        flow["entrypoint"],
                    ],
                    cwd=Path(tmp) / "package",
                    check=True,
                )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument(
        "--register", choices=[f for p in PACKAGES.values() for f in p["flows"]]
    )
    mode.add_argument("--stage-run", nargs=2, metavar=("PACKAGE", "PRIVATE_DIR"))
    mode.add_argument("--smoke", action="store_true")
    parser.add_argument("--pool", default="process-pool")
    args = parser.parse_args()
    if args.stage_run:
        name, folder = args.stage_run
        flows = stage(name, ARCHIVES, Path(folder), CACHE)
        check_run(name, flows, os.environ)
        print(f"Verified {name} {PACKAGES[name]['sha256']}")
    elif args.smoke:
        smoke()
    else:
        for name in PACKAGES:
            _, flows = verify(name, ARCHIVES)
            for flow in flows:
                if args.register == flow["name"]:
                    print(register(name, flow, args.pool))
                elif not args.register:
                    print(json.dumps(plan(name, flow, args.pool)))
