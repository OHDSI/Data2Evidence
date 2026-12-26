"""Candidate Prefect plans, explicit create-only registration and launcher checks."""

import argparse
import base64
import json
import os
import subprocess
import tempfile
import time
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen
from uuid import UUID

from artifacts import HERE, PACKAGES, PINS, require, stage, verify

ARCHIVES = HERE / "artifacts"
CACHE = Path("/var/lib/d2e-flows")


def api(path, data=None, *, optional=False, method=None):
    url = os.environ["PREFECT_API_URL"].rstrip("/") + path
    headers = {"Content-Type": "application/json"}
    if key := os.getenv("PREFECT_API_KEY"):
        headers["Authorization"] = "Bearer " + key
    elif auth := os.getenv("PREFECT_API_AUTH_STRING"):
        headers["Authorization"] = "Basic " + base64.b64encode(auth.encode()).decode()
    req = Request(
        url, json.dumps(data).encode() if data else None, headers, method=method
    )
    try:
        with urlopen(req, timeout=15) as response:
            return None if response.status == 204 else json.load(response)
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


def register_all(pool, attempts=12):
    # TREX registers the original deployments independently at startup.
    for name in PACKAGES:
        _, flows = verify(name, ARCHIVES)
        for flow in flows:
            for attempt in range(attempts):
                try:
                    print(flow["name"], register(name, flow, pool), flush=True)
                    break
                except (URLError, TimeoutError) as error:
                    if isinstance(error, HTTPError) and error.code not in (
                        404,
                        502,
                        503,
                        504,
                    ):
                        raise
                    if attempt + 1 == attempts:
                        raise
                    time.sleep(5)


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


def check_canonical(name, flows, env, request=api):
    require(not env.get("SIBYL_FLOW_SHA256"), "Candidate digest on canonical run")
    run = request("/flow_runs/" + str(UUID(env["PREFECT__FLOW_RUN_ID"])))
    dep = request("/deployments/" + str(UUID(run["deployment_id"])))
    flow = next((f for f in flows if f["name"] == dep["name"]), None)
    pool = env.get("D2E_WORKER_POOL") or env.get("PREFECT_POOL") or "process-pool"
    require(
        flow is not None
        and dep["id"] == run["deployment_id"]
        and dep["flow_id"] == run["flow_id"]
        and dep["work_pool_name"] == pool
        and dep["work_queue_name"] == "studies"
        and dep["entrypoint"] == flow["entrypoint"]
        and dep["job_variables"]["command"]
        == "/app/run-flow.sh " + name.removeprefix("sibyl-")
        and not any(dep.get(k) for k in ("path", "pull_steps", "storage_document_id"))
        and not (run.get("job_variables") or {}).get("plugin_artifact"),
        "Unexpected canonical studies deployment",
    )
    require(
        not env.get("PREFECT__FLOW_ENTRYPOINT")
        or env["PREFECT__FLOW_ENTRYPOINT"] == flow["entrypoint"],
        "Unexpected canonical entrypoint",
    )
    # A TREX deployment may still advertise a D2E plugin_artifact. It is
    # intentionally never downloaded by this launcher.
    original = request(f"/deployments/name/{flow['name']}/{flow['name']}")
    require(original["id"] == dep["id"], "Canonical deployment changed")


def smoke():
    # Discovery imports DBDao lazily, after the flow starts. Check it and
    # the worker protocol here so a successful entrypoint import is sufficient.
    worker_prefect = subprocess.check_output(
        ["/opt/worker/.pixi/envs/default/bin/python", "-c",
         "from importlib.metadata import version; print(version('prefect'))"],
        text=True,
    ).strip()
    for name in PACKAGES:
        with tempfile.TemporaryDirectory() as tmp:
            flows = stage(name, ARCHIVES, Path(tmp), CACHE)
            for flow in flows:
                subprocess.run(
                    [
                        str(HERE / "run-studies.sh"),
                        name,
                        "python",
                        "-c",
                        (
                            "from importlib import import_module; import sys; "
                            "m,f=sys.argv[1].rsplit('.',1); assert callable(getattr(import_module(m),f)); "
                            "from prefect import __version__; assert __version__ == sys.argv[2]; "
                            "from adapters.d2e import DBDao; assert callable(DBDao)"
                        ),
                        flow["entrypoint"],
                        worker_prefect,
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
    mode.add_argument("--stage-canonical", nargs=2, metavar=("PACKAGE", "PRIVATE_DIR"))
    mode.add_argument("--register-all", action="store_true")
    mode.add_argument("--smoke", action="store_true")
    parser.add_argument("--pool", default="process-pool")
    args = parser.parse_args()
    if args.stage_run or args.stage_canonical:
        name, folder = args.stage_run or args.stage_canonical
        flows = stage(name, ARCHIVES, Path(folder), CACHE)
        validate = check_canonical if args.stage_canonical else check_run
        validate(name, flows, os.environ)
        print(f"Verified {name} {PACKAGES[name]['sha256']}")
    elif args.register_all:
        register_all(args.pool)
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
