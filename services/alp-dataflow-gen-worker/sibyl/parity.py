"""Exercise an isolated studies queue. Never change schedules or deployments."""

import argparse
import json
import os
import subprocess
import time
from pathlib import Path

from artifacts import PACKAGES, require, verify
from deployment import ARCHIVES, api, check_deployment, plan


def wait(run, request, timeout, auth=None):
    # Match jobplugins' short-lived Prefect input. Never embed tokens in
    # parameters, result snapshots or logs. The flow may consume it first.
    path = f"/flow_runs/{run['id']}/input"
    pending = bool(auth)

    def cleanup():
        nonlocal pending
        if pending:
            request(path + "/authtoken", optional=True, method="DELETE")
            pending = False

    try:
        expires = time.monotonic() + 300
        if auth:
            request(path, {"key": "authtoken", "value": json.dumps(auth)})
        poll(run, request, timeout, expires, cleanup)
    finally:
        cleanup()


def poll(run, request, timeout, expires, cleanup):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if time.monotonic() >= expires:
            cleanup()
        actual = request("/flow_runs/" + run["id"])
        require(actual["deployment_id"] == run["deployment_id"], "Wrong deployment")
        state = actual["state_type"]
        if state == "COMPLETED":
            return
        require(
            state in ("SCHEDULED", "PENDING", "RUNNING"), f"Unexpected state {state}"
        )
        time.sleep(5)
    raise TimeoutError(f"Inspect unfinished run {run['id']} before retrying")


def discovery(run_id, request):
    rows = request(
        "/artifacts/filter",
        {
            "flow_runs": {"id": {"any_": [run_id]}},
            "artifacts": {"key": {"any_": ["cohort-discovery-result"]}},
        },
    )
    require(
        len(rows) == 1 and rows[0]["flow_run_id"] == run_id,
        "Missing or ambiguous discovery result",
    )
    result = json.loads(
        rows[0]["data"].strip().removeprefix("```json").removesuffix("```")
    )
    require(
        not result["errors"]
        and (
            result["availability"].get("count") is not None
            or any(result["distributions"].values())
        ),
        "Invalid discovery result",
    )
    result["metadata"].pop("generatedAt", None)
    return result


def exercise(fixtures, snapshot, pool, timeout, request=api, auth=None):
    cases = []
    for package in PACKAGES:
        for flow in verify(package, ARCHIVES)[1]:
            name = flow["name"]
            path = f"/deployments/name/{name}/"
            original = request(path + name)
            candidate = request(path + "sibyl_" + name)
            check_deployment(candidate, plan(package, flow, pool))
            require(
                original["flow_id"] == candidate["flow_id"]
                and original["work_pool_name"] == pool
                and original["work_queue_name"] == "studies"
                and original["entrypoint"] == flow["entrypoint"]
                and original["id"] != candidate["id"],
                "Unexpected baseline",
            )
            require(
                isinstance(fixtures[name], dict) and fixtures[name],
                "Missing synthetic parameters",
            )
            cases.append((name, original, candidate))
    for name, original, candidate in cases:
        for phase, deployment in zip(
            ("baseline", "candidate", "rollback"), (original, candidate, original)
        ):
            run = request(
                f"/deployments/{deployment['id']}/create_flow_run",
                {"parameters": fixtures[name], "tags": ["sibyl-parity", phase]},
            )
            print(name, phase, run["id"], flush=True)
            require(run["deployment_id"] == deployment["id"], "Wrong run")
            wait(run, request, timeout, auth if name == "strategus_plugin" else None)
            result = (
                discovery(run["id"], request)
                if name == "cohort_discovery_plugin"
                else snapshot(name, run["id"])
            )
            require(isinstance(result, (dict, list)) and result, "Empty snapshot")
            encoded = json.dumps(result, sort_keys=True, allow_nan=False)
            if phase == "baseline":
                baseline = encoded
            else:
                require(encoded == baseline, f"{name} {phase} output differs")
        current = request("/deployments/" + original["id"])
        for key in ("id", "flow_id", "paused", "schedules", "job_variables"):
            require(original[key] == current[key], f"Original {key} changed")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--isolated-synthetic", action="store_true", required=True)
    parser.add_argument("--parameters", type=Path, required=True)
    parser.add_argument("--snapshot", required=True)
    parser.add_argument("--pool", default="process-pool")
    parser.add_argument("--timeout", type=int, default=3600)
    args = parser.parse_args()

    def export(name, run_id):
        return json.loads(
            subprocess.check_output([args.snapshot, name, run_id], timeout=120)
        )

    parameters = json.loads(args.parameters.read_text())
    auth = None
    if not parameters["strategus_plugin"].get("options", {}).get("test_mode"):
        auth = {
            "token": os.environ.pop("D2E_AUTHORIZATION", ""),
            "thirdpartytoken": os.environ.pop("D2E_THIRD_PARTY_TOKEN", ""),
            "thirdpartyrefreshtoken": os.environ.pop(
                "D2E_THIRD_PARTY_REFRESH_TOKEN", ""
            ),
        }
        require(auth["token"], "Set D2E_AUTHORIZATION for the synthetic D2E user")
    exercise(parameters, export, args.pool, args.timeout, auth=auth)
