import os
from unittest.mock import patch

from deployment import ARCHIVES, PACKAGES, api, check_canonical, register_all, verify
from parity import wait
from prefect.settings import PREFECT_API_URL
from prefect.testing.utilities import prefect_test_harness


def test_registration():
    with prefect_test_harness(server_startup_timeout=120), patch.dict(os.environ):
        assert PREFECT_API_URL.value().startswith(
            ("http://127.0.0.1:", "http://localhost:")
        )
        os.environ["PREFECT_API_URL"] = PREFECT_API_URL.value()
        api("/work_pools/", {"name": "process-pool", "type": "process"})
        for name in PACKAGES:
            for flow in verify(name, ARCHIVES)[1]:
                f = api("/flows/", {"name": flow["name"]})
                original = api(
                    "/deployments/",
                    {
                        "name": flow["name"],
                        "job_variables": {
                            "command": flow["command"].replace("sibyl-", "")
                        },
                        "flow_id": f["id"],
                        "entrypoint": flow["entrypoint"],
                        "work_pool_name": "process-pool",
                        "work_queue_name": "studies",
                    },
                )

                run = api(
                    f"/deployments/{original['id']}/create_flow_run",
                    {"tags": ["synthetic"]},
                )
                check_canonical(name, [flow], {"PREFECT__FLOW_RUN_ID": run["id"]})

        def ids():
            return [
                api(f"/deployments/name/{flow}/sibyl_{flow}")["id"]
                for pin in PACKAGES.values()
                for flow in pin["flows"]
            ]

        register_all("process-pool", 1)
        before = ids()
        register_all("process-pool", 1)
        assert ids() == before
        for dep in before:
            run = api(
                f"/deployments/{dep}/create_flow_run",
                {"tags": ["synthetic"], "enforce_parameter_schema": False},
            )
            assert run["deployment_id"] == dep
            api(
                f"/flow_runs/{run['id']}/set_state",
                {"state": {"type": "CANCELLED", "name": "Cancelled"}},
            )
            assert api("/flow_runs/" + run["id"])["state_type"] == "CANCELLED"
            try:
                wait(run, api, 5, {"token": "synthetic"})
            except ValueError as exc:
                assert "CANCELLED" in str(exc)
            else:
                raise AssertionError("Cancelled run accepted")
            assert api(f"/flow_runs/{run['id']}/input/authtoken", optional=True) is None


if __name__ == "__main__":
    test_registration()
