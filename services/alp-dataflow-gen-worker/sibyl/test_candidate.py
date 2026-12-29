"""Run after artifacts.py. No live services or deployment writes."""

import copy
import json
import shutil
import subprocess
import tarfile
import tempfile
import unittest
from pathlib import Path
from uuid import uuid4

from artifacts import HERE, PACKAGES, PINS, runtime_inputs, stage, verify
from deployment import ARCHIVES, check_run, plan, register

HADES = "sibyl-hades-flow"
POOL = "process-pool"


class CandidateTest(unittest.TestCase):
    def setUp(self):
        self.flow = verify(HADES, ARCHIVES)[1][0]
        self.run = {"deployment_id": str(uuid4()), "flow_id": str(uuid4())}
        self.expected = plan(HADES, self.flow, POOL)
        self.deployment = dict(
            self.expected, id=self.run["deployment_id"], flow_id=self.run["flow_id"]
        )
        self.env = {
            "PREFECT__FLOW_RUN_ID": uuid4().hex,
            "SIBYL_FLOW_SHA256": PACKAGES[HADES]["sha256"],
        }

    def test_legacy_contracts_and_unscheduled_plans(self):
        for package, group in [
            (HADES, "hades"),
            ("sibyl-cohort-discovery-flow", "cohort_discovery"),
        ]:
            path = HERE.parents[2] / "plugins/flows" / group / "package.json"
            adapted = copy.deepcopy(
                json.loads(path.read_text())["trex"]["flow"]["flows"]
            )
            for flow in adapted:
                flow["command"] = "/app/run-flow.sh " + package
                spec = plan(package, flow, POOL)
                self.assertTrue(spec["paused"])
                self.assertEqual(spec["schedules"], [])
                self.assertEqual(spec["work_queue_name"], "studies")
                self.assertNotIn("plugin_artifact", spec["job_variables"])
            self.assertEqual(verify(package, ARCHIVES)[1], adapted)

    def test_release_matches_worker_runtime_inputs(self):
        for package, directory in [
            (HADES, "hades"),
            ("sibyl-cohort-discovery-flow", "cohort_discovery"),
        ]:
            source = HERE.parents[2] / "plugins/flows" / directory
            with tarfile.open(ARCHIVES / f"{package}-{PINS['version']}.tgz") as tar:
                for filename in runtime_inputs(package):
                    with self.subTest(package=package, filename=filename):
                        self.assertEqual(
                            tar.extractfile("package/" + filename).read(),
                            (source / filename).read_bytes(),
                        )

    def test_exact_archive_and_runtime_only(self):
        for package in PACKAGES:
            with tempfile.TemporaryDirectory() as tmp:
                cache = Path(tmp)
                legacy = cache / package.removeprefix("sibyl-") / "baked"
                for env in ("default", "bunny"):
                    (legacy / ".pixi/envs" / env).mkdir(parents=True)
                (legacy / ".d2e-env-ready").touch()
                # Build the mock provisioned environment from the candidate's
                # actual lock inputs, without installing 10+ GB of runtimes.
                filename = f"{package}-{PINS['version']}.tgz"
                with tarfile.open(ARCHIVES / filename) as tar:
                    for member in tar:
                        if member.name.count("/") == 1:
                            (legacy / Path(member.name).name).write_bytes(
                                tar.extractfile(member).read()
                            )
                (legacy / "unrelated.py").touch()
                target = cache / "private"
                stage(package, ARCHIVES, target, cache)
                self.assertFalse((target / "package/unrelated.py").exists())
                self.assertTrue(
                    (target / "package/.pixi/envs").samefile(legacy / ".pixi/envs")
                )
                (legacy / "pixi.lock").write_text("changed")
                with self.assertRaisesRegex(ValueError, "pixi.lock"):
                    stage(package, ARCHIVES, cache / "second", cache)
                (cache / filename).write_bytes(
                    (ARCHIVES / filename).read_bytes() + b"x"
                )
                with self.assertRaisesRegex(ValueError, "digest mismatch"):
                    stage(package, cache, cache / "third", cache)
                self.assertFalse((cache / "third").exists())

    def test_no_fallback_on_stale_or_unverified_deployment(self):
        def lookup(path):
            return self.run if path.startswith("/flow_runs/") else self.deployment

        check_run(HADES, [self.flow], self.env, lookup)
        for updates in [
            {"name": "strategus_plugin"},
            {"schedules": [{"active": True}]},
            {"work_queue_name": "default"},
            {"entrypoint": "other"},
            {"job_variables": {"command": "/app/run-flow.sh hades-flow"}},
            {"pull_steps": [{"another": "source"}]},
            {"version": "other"},
            {"id": str(uuid4())},
        ]:
            with self.subTest(updates=updates):
                original = self.deployment
                self.deployment = dict(original, **updates)
                with self.assertRaises(ValueError):
                    check_run(HADES, [self.flow], self.env, lookup)
                self.deployment = original
        with self.assertRaises(ValueError):
            check_run(
                HADES, [self.flow], dict(self.env, SIBYL_FLOW_SHA256="a" * 64), lookup
            )
        with self.assertRaises(ConnectionError):
            check_run(HADES, [self.flow], self.env, lambda _: self.fail_lookup())

    def test_runtime_entrypoint_must_match_selected_flow(self):
        def lookup(path):
            return self.run if path.startswith("/flow_runs/") else self.deployment

        flows = verify(HADES, ARCHIVES)[1]
        for value in ("", self.flow["entrypoint"]):
            env = dict(self.env, PREFECT__FLOW_ENTRYPOINT=value)
            check_run(HADES, flows, env, lookup)
        # Even another verified flow from the same archive is a mismatch.
        for value in (flows[1]["entrypoint"], "unrelated.py:main"):
            env = dict(self.env, PREFECT__FLOW_ENTRYPOINT=value)
            with self.assertRaisesRegex(ValueError, "Runtime entrypoint"):
                check_run(HADES, flows, env, lookup)

    def fail_lookup(self):
        raise ConnectionError()

    def test_wrapper_keeps_legacy_argv_and_refuses_candidate_overrides(self):
        with tempfile.TemporaryDirectory() as tmp:
            wrapper = Path(tmp) / "run-flow.sh"
            shutil.copy(HERE / "run-flow.sh", wrapper)
            legacy = Path(tmp) / "run-flow-legacy.sh"
            legacy.write_text('#!/bin/sh\necho "legacy: $*"\n')
            legacy.chmod(0o755)
            result = subprocess.run(
                [wrapper, "hades-flow", "default"],
                env={},
                capture_output=True,
                check=True,
            )
            self.assertEqual(result.stdout, b"legacy: hades-flow default\n")
            for args, env in [
                (["hades-flow"], self.env),
                (["sibyl-unknown"], {}),
                ([HADES, "default"], {}),
                ([HADES], {"D2E_FLOWS_RUN_OVERLAY": "runs/other"}),
                ([HADES], {"D2E_FLOWS_DEV_DIR": tmp}),
            ]:
                result = subprocess.run(
                    [wrapper, *args], env=env, check=False, capture_output=True
                )
                self.assertEqual(result.returncode, 1)
                self.assertEqual(result.stdout, b"")

    def test_studies_runtime_for_smoke_and_execution(self):
        with tempfile.TemporaryDirectory() as tmp:
            pixi = Path(tmp) / "pixi"
            pixi.write_text('#!/bin/sh\nprintf "%s\\n" "$@"\n')
            pixi.chmod(0o755)
            for package in ("cohort-discovery-flow", "sibyl-cohort-discovery-flow", HADES):
                for program in ("prefect", "python"):
                    with self.subTest(package=package, program=program):
                        argv = subprocess.check_output(
                            [HERE / "run-studies.sh", package, program, "arg with space"],
                            env={"PATH": f"{tmp}:/usr/bin:/bin"},
                            cwd=tmp,
                            text=True,
                        ).splitlines()
                        expected = program
                        if package.endswith("cohort-discovery-flow"):
                            expected = f"/var/lib/d2e-flows/hades-flow/baked/.pixi/envs/default/bin/{program}"
                        self.assertEqual(argv[-2:], [expected, "arg with space"])
                        self.assertEqual(
                            Path(argv[argv.index("--manifest-path") + 1]),
                            Path(tmp).resolve() / "pyproject.toml",
                        )

    def test_create_only_and_refuse_drift(self):
        writes = []

        def request(path, data=None, optional=False):
            if path == "/deployments/name/strategus_plugin/strategus_plugin":
                return self.deployment
            if data:
                self.assertEqual(path, "/deployments/")
                writes.append(data)
            elif not writes:
                self.assertTrue(optional)
                return None
            return self.deployment

        for _ in range(2):
            self.assertEqual(
                register(HADES, self.flow, POOL, request), self.run["deployment_id"]
            )
        self.assertEqual(writes, [dict(self.expected, flow_id=self.run["flow_id"])])
        self.deployment["paused"] = False
        with self.assertRaisesRegex(ValueError, "paused"):
            register(HADES, self.flow, POOL, request)
        self.assertEqual(len(writes), 1)


if __name__ == "__main__":
    unittest.main()
