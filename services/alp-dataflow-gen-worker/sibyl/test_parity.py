import json
import unittest
from uuid import uuid4

from artifacts import PACKAGES, verify
from deployment import ARCHIVES, plan
from parity import exercise, wait


class ParityTest(unittest.TestCase):
    def setUp(self):
        self.db = {}
        self.parameters = {}
        self.runs = []
        for package in PACKAGES:
            for flow in verify(package, ARCHIVES)[1]:
                name = flow["name"]
                self.parameters[name] = {"options": {"datasetId": "synthetic"}}
                for label in (name, "sibyl_" + name):
                    dep = dict(
                        plan(package, flow, "pool"),
                        name=label,
                        id=str(uuid4()),
                        flow_id=name,
                    )
                    self.db[f"/deployments/name/{name}/{label}"] = dep
                    self.db["/deployments/" + dep["id"]] = dep

    def request(self, path, body=None):
        if path.endswith("/create_flow_run"):
            dep = self.db[path.rsplit("/", 1)[0]]
            self.assertEqual(body["parameters"], self.parameters[dep["flow_id"]])
            self.runs.append(dep["name"])
            run = {
                "id": str(uuid4()),
                "deployment_id": dep["id"],
                "state_type": "COMPLETED",
            }
            self.db["/flow_runs/" + run["id"]] = run
            return run
        if path == "/artifacts/filter":
            data = {
                "metadata": {"generatedAt": len(self.runs)},
                "availability": {"count": 1},
                "errors": [],
            }
            return [
                {
                    "flow_run_id": body["flow_runs"]["id"]["any_"][0],
                    "data": json.dumps(data),
                }
            ]
        return self.db[path]

    def test_cleanup_on_failure(self):
        calls = []

        def request(path, body=None, **kwargs):
            calls.append((path, kwargs))
            return {"deployment_id": "dep", "state_type": "FAILED"}

        with self.assertRaisesRegex(ValueError, "FAILED"):
            wait(
                {"id": "run", "deployment_id": "dep"},
                request,
                1,
                {"token": "synthetic"},
            )
        self.assertEqual(
            calls[-1],
            ("/flow_runs/run/input/authtoken", {"method": "DELETE", "optional": True}),
        )

    def test_round_trip(self):
        exercise(self.parameters, lambda *_: [1], "pool", 1, self.request)
        self.assertEqual(
            self.runs,
            [
                label
                for name in self.parameters
                for label in (name, "sibyl_" + name, name)
            ],
        )

    def test_mismatch_stops_dispatch(self):
        with self.assertRaisesRegex(ValueError, "output differs"):
            exercise(
                self.parameters, lambda *_: [len(self.runs)], "pool", 1, self.request
            )
        self.assertEqual(len(self.runs), 2)

    def test_drift_prevents_all_dispatch(self):
        self.db[
            "/deployments/name/cohort_discovery_plugin/sibyl_cohort_discovery_plugin"
        ]["paused"] = False
        with self.assertRaisesRegex(ValueError, "paused"):
            exercise(self.parameters, lambda *_: [1], "pool", 1, self.request)
        self.assertFalse(self.runs)


if __name__ == "__main__":
    unittest.main()
