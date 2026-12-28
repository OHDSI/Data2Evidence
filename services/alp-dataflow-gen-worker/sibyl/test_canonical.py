import unittest
from uuid import uuid4

from artifacts import PACKAGES, verify
from deployment import ARCHIVES, check_canonical


class CanonicalTest(unittest.TestCase):
    def test_active_originals_keep_schedules_and_reject_drift(self):
        for name in PACKAGES:
            flows = verify(name, ARCHIVES)[1]
            for flow in flows:
                run = {
                    "id": str(uuid4()),
                    "deployment_id": str(uuid4()),
                    "flow_id": str(uuid4()),
                }
                env = {"PREFECT__FLOW_RUN_ID": run["id"]}
                dep = {
                    "id": run["deployment_id"],
                    "flow_id": run["flow_id"],
                    "name": flow["name"],
                    "entrypoint": flow["entrypoint"],
                    "work_pool_name": "process-pool",
                    "work_queue_name": "studies",
                    "job_variables": {
                        "command": flow["command"].replace("sibyl-", ""),
                        "plugin_artifact": {"sha256": "old"},
                    },
                    "paused": False,
                    "schedules": [{"active": True}],
                }
                records = {
                    "/flow_runs/" + run["id"]: run,
                    "/deployments/" + dep["id"]: dep,
                    f"/deployments/name/{flow['name']}/{flow['name']}": dep,
                }
                check_canonical(name, flows, env, records.__getitem__)
                for key in (
                    "name",
                    "entrypoint",
                    "flow_id",
                    "work_queue_name",
                    "work_pool_name",
                    "path",
                ):
                    with self.assertRaises(ValueError):
                        check_canonical(
                            name,
                            flows,
                            env,
                            lambda path, run=run, dep=dep, key=key: (
                                run
                                if path.startswith("/flow_runs")
                                else {**dep, key: "wrong"}
                            ),
                        )
                for key in ("PREFECT__FLOW_ENTRYPOINT", "SIBYL_FLOW_SHA256"):
                    with self.assertRaises(ValueError):
                        check_canonical(
                            name, flows, {**env, key: "wrong"}, records.__getitem__
                        )


if __name__ == "__main__":
    unittest.main()
