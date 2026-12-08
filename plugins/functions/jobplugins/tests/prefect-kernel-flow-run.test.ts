import "./_setup.ts";
import { assertEquals, assertRejects } from "@std/assert";
import { stub } from "@std/testing/mock";
import {
  createMockRequest,
  createMockResponse,
} from "../../_shared/testing/http-doubles.ts";
import { findHandlerChain } from "../../_shared/testing/router-helpers.ts";
import { PrefectAPI } from "../src/api/PrefectAPI.ts";
import { PrefectController } from "../src/controllers/PrefectController.ts";

const RUN_ID = "3f2504e0-4f89-11d3-9a0c-0305e82c3301";
const STRATEGUS_DEPLOYMENT_ID = "a1111111-1111-4111-8111-111111111111";
const OTHER_DEPLOYMENT_ID = "b2222222-2222-4222-8222-222222222222";
const AUTH = { authorization: "Bearer test-token" };

const STATUS_PATH = "/jupyter-kernel/flow-run/:id/status";
const CANCEL_PATH = "/jupyter-kernel/flow-run/:id/cancellation";

function prefectRun(overrides: Record<string, unknown> = {}) {
  return {
    id: RUN_ID,
    name: "jupyter-kernel-dataset-analysis",
    deployment_id: STRATEGUS_DEPLOYMENT_ID,
    parameters: {
      json_graph: { analysisSpecification: { secret: "do not leak" } },
      options: { mode: "kernel", datasetId: "dataset-1" },
    },
    state: { type: "RUNNING", name: "Running", message: "Flow run is running" },
    created: "2026-12-08T01:00:00Z",
    start_time: "2026-12-08T01:00:05Z",
    end_time: null,
    total_run_time: 123.4,
    ...overrides,
  };
}

/**
 * Stub every Prefect call the new routes can make, so no test touches the
 * network. `run` is what Prefect returns for the id (null means 404).
 */
function stubPrefect(run: unknown, cancelResult: unknown = {}) {
  // The token each PrefectAPI instance was constructed with, per call.
  const tokens: Record<string, string[]> = {
    getFlowRunOrNull: [],
    getDeployment: [],
    cancelFlowRun: [],
  };
  const getFlowRunOrNull = stub(
    PrefectAPI.prototype,
    "getFlowRunOrNull",
    function (this: { token: string }) {
      tokens.getFlowRunOrNull.push(this.token);
      return Promise.resolve(run);
    },
  );
  const getDeployment = stub(
    PrefectAPI.prototype,
    "getDeployment",
    function (this: { token: string }, deploymentName: string, flowName: string) {
      tokens.getDeployment.push(this.token);
      // The start route creates the run on strategus_plugin/strategus_plugin.
      assertEquals(deploymentName, "strategus_plugin");
      assertEquals(flowName, "strategus_plugin");
      return Promise.resolve({
        deploymentId: STRATEGUS_DEPLOYMENT_ID,
        infrastructureDocId: "infra-1",
      });
    },
  );
  const cancelFlowRun = stub(
    PrefectAPI.prototype,
    "cancelFlowRun",
    function (this: { token: string }) {
      tokens.cancelFlowRun.push(this.token);
      return Promise.resolve(cancelResult);
    },
  );
  return {
    tokens,
    getFlowRunOrNull,
    getDeployment,
    cancelFlowRun,
    restore() {
      getFlowRunOrNull.restore();
      getDeployment.restore();
      cancelFlowRun.restore();
    },
  };
}

/** Run a route's whole chain (id validator first, then the handler). */
async function call(method: string, path: string, id: string) {
  const chain = findHandlerChain(new PrefectController().router, method, path);
  const req = createMockRequest({ params: { id }, headers: AUTH });
  const { res, captured } = createMockResponse();
  for (const middleware of chain) {
    let advanced = false;
    await middleware(req, res, () => {
      advanced = true;
    });
    if (!advanced && (captured.jsonCalled || captured.sendCalled)) break;
  }
  return captured;
}

Deno.test("_setup SERVICE_ROUTES satisfies PrefectAPI", () => {
  new PrefectAPI("Bearer t");
});

Deno.test("status maps a running Strategus kernel run and leaves out parameters", async () => {
  const prefect = stubPrefect(prefectRun());
  try {
    const captured = await call("get", STATUS_PATH, RUN_ID);

    assertEquals(captured.statusCode, 200);
    assertEquals(captured.body, {
      flowRunId: RUN_ID,
      name: "jupyter-kernel-dataset-analysis",
      state: "RUNNING",
      stateName: "Running",
      message: "Flow run is running",
      createdAt: "2026-12-08T01:00:00Z",
      startTime: "2026-12-08T01:00:05Z",
      endTime: null,
      durationSeconds: 123.4,
    });
    assertEquals("parameters" in (captured.body as object), false);
    assertEquals(prefect.getFlowRunOrNull.calls[0].args[0], RUN_ID);
  } finally {
    prefect.restore();
  }
});

Deno.test("status shows the live estimated run time for a RUNNING run", async () => {
  const prefect = stubPrefect(
    prefectRun({ total_run_time: 0, estimated_run_time: 42.5 }),
  );
  try {
    const captured = await call("get", STATUS_PATH, RUN_ID);

    assertEquals(captured.statusCode, 200);
    assertEquals((captured.body as { durationSeconds: number }).durationSeconds, 42.5);
  } finally {
    prefect.restore();
  }
});

Deno.test("status falls back to total_run_time when there is no estimated_run_time", async () => {
  const prefect = stubPrefect(
    prefectRun({
      state: { type: "COMPLETED", name: "Completed" },
      total_run_time: 99.5,
    }),
  );
  try {
    const captured = await call("get", STATUS_PATH, RUN_ID);

    assertEquals(captured.statusCode, 200);
    assertEquals((captured.body as { durationSeconds: number }).durationSeconds, 99.5);
  } finally {
    prefect.restore();
  }
});

Deno.test("status returns null for a missing message and start time", async () => {
  const prefect = stubPrefect(
    prefectRun({
      state: { type: "SCHEDULED", name: "Scheduled" },
      start_time: null,
      total_run_time: 0,
    }),
  );
  try {
    const captured = await call("get", STATUS_PATH, RUN_ID);

    assertEquals(captured.statusCode, 200);
    const body = captured.body as Record<string, unknown>;
    assertEquals(body.state, "SCHEDULED");
    assertEquals(body.message, null);
    assertEquals(body.startTime, null);
    assertEquals(body.endTime, null);
    assertEquals(body.durationSeconds, 0);
  } finally {
    prefect.restore();
  }
});

Deno.test("status returns 404 when Prefect has no such run", async () => {
  const prefect = stubPrefect(null);
  try {
    const captured = await call("get", STATUS_PATH, RUN_ID);

    assertEquals(captured.statusCode, 404);
    assertEquals(captured.body, { message: "Strategus flow run not found" });
  } finally {
    prefect.restore();
  }
});

Deno.test("status returns 404 for a run from another deployment", async () => {
  const prefect = stubPrefect(prefectRun({ deployment_id: OTHER_DEPLOYMENT_ID }));
  try {
    const captured = await call("get", STATUS_PATH, RUN_ID);

    assertEquals(captured.statusCode, 404);
    assertEquals(captured.body, { message: "Strategus flow run not found" });
  } finally {
    prefect.restore();
  }
});

for (const mode of ["drop-results", "upload", undefined]) {
  Deno.test(`status returns 404 for a Strategus run with options.mode ${mode}`, async () => {
    const prefect = stubPrefect(
      prefectRun({ parameters: { json_graph: {}, options: { mode } } }),
    );
    try {
      const captured = await call("get", STATUS_PATH, RUN_ID);

      assertEquals(captured.statusCode, 404);
      assertEquals(captured.body, { message: "Strategus flow run not found" });
    } finally {
      prefect.restore();
    }
  });
}

Deno.test("status returns 404 for a run with no parameters", async () => {
  const prefect = stubPrefect(prefectRun({ parameters: undefined }));
  try {
    const captured = await call("get", STATUS_PATH, RUN_ID);

    assertEquals(captured.statusCode, 404);
  } finally {
    prefect.restore();
  }
});

Deno.test("status returns 500 when Prefect fails", async () => {
  const prefect = stubPrefect(null);
  prefect.getFlowRunOrNull.restore();
  const failing = stub(
    PrefectAPI.prototype,
    "getFlowRunOrNull",
    () => Promise.reject(new Error("Prefect is down")),
  );
  try {
    const captured = await call("get", STATUS_PATH, RUN_ID);

    assertEquals(captured.statusCode, 500);
    assertEquals(typeof (captured.body as { message: string }).message, "string");
  } finally {
    failing.restore();
    prefect.getDeployment.restore();
    prefect.cancelFlowRun.restore();
  }
});

for (const path of [STATUS_PATH, CANCEL_PATH]) {
  Deno.test(`${path} rejects a bad id with 400 and never calls Prefect`, async () => {
    const prefect = stubPrefect(prefectRun());
    try {
      const method = path === STATUS_PATH ? "get" : "post";
      const captured = await call(method, path, "not-a-uuid");

      assertEquals(captured.statusCode, 400);
      assertEquals(prefect.getFlowRunOrNull.calls.length, 0);
      assertEquals(prefect.cancelFlowRun.calls.length, 0);
    } finally {
      prefect.restore();
    }
  });
}

for (const state of ["COMPLETED", "FAILED", "CRASHED", "CANCELLED"]) {
  Deno.test(`cancel returns 409 for a ${state} run and does not cancel`, async () => {
    const prefect = stubPrefect(
      prefectRun({ state: { type: state, name: state } }),
    );
    try {
      const captured = await call("post", CANCEL_PATH, RUN_ID);

      assertEquals(captured.statusCode, 409);
      assertEquals(captured.body, {
        message: `Flow run already finished with state ${state}`,
      });
      assertEquals(prefect.cancelFlowRun.calls.length, 0);
    } finally {
      prefect.restore();
    }
  });
}

for (const state of ["SCHEDULED", "PENDING", "RUNNING", "PAUSED"]) {
  Deno.test(`cancel returns 200 for a ${state} run and asks Prefect once`, async () => {
    const prefect = stubPrefect(
      prefectRun({ state: { type: state, name: state } }),
      { status: "ACCEPT", state: { type: "CANCELLING", name: "Cancelling" } },
    );
    try {
      const captured = await call("post", CANCEL_PATH, RUN_ID);

      assertEquals(captured.statusCode, 200);
      assertEquals(captured.body, {
        flowRunId: RUN_ID,
        state: "CANCELLING",
        status: "Flow run cancellation requested",
      });
      assertEquals(prefect.cancelFlowRun.calls.length, 1);
      assertEquals(prefect.cancelFlowRun.calls[0].args[0], RUN_ID);
    } finally {
      prefect.restore();
    }
  });
}

Deno.test("cancel of a RUNNING run reports CANCELLING when Prefect gives no state", async () => {
  const prefect = stubPrefect(prefectRun(), { status: "ACCEPT" });
  try {
    const captured = await call("post", CANCEL_PATH, RUN_ID);

    assertEquals(captured.statusCode, 200);
    assertEquals(captured.body, {
      flowRunId: RUN_ID,
      state: "CANCELLING",
      status: "Flow run cancellation requested",
    });
  } finally {
    prefect.restore();
  }
});

Deno.test("cancel of a SCHEDULED run says cancelled when Prefect rejects with state CANCELLED", async () => {
  // Real Prefect shape: BypassCancellingFlowRunsWithNoInfra
  const prefect = stubPrefect(
    prefectRun({ state: { type: "SCHEDULED", name: "Scheduled" } }),
    {
      status: "REJECT",
      state: { type: "CANCELLED", name: "Cancelled" },
      details: {
        type: "reject_details",
        reason: "Scheduled flow run has no infrastructure to terminate.",
      },
    },
  );
  try {
    const captured = await call("post", CANCEL_PATH, RUN_ID);

    assertEquals(captured.statusCode, 200);
    assertEquals(captured.body, {
      flowRunId: RUN_ID,
      state: "CANCELLED",
      status: "Flow run cancelled",
    });
    assertEquals(prefect.cancelFlowRun.calls.length, 1);
  } finally {
    prefect.restore();
  }
});

Deno.test("cancel returns 200 when Prefect rejects because the run is already CANCELLING", async () => {
  const prefect = stubPrefect(prefectRun(), {
    status: "REJECT",
    state: { type: "CANCELLING", name: "Cancelling" },
    details: { type: "reject_details", reason: "Already cancelling." },
  });
  try {
    const captured = await call("post", CANCEL_PATH, RUN_ID);

    assertEquals(captured.statusCode, 200);
    assertEquals(captured.body, {
      flowRunId: RUN_ID,
      state: "CANCELLING",
      status: "Flow run cancellation requested",
    });
  } finally {
    prefect.restore();
  }
});

for (const returned of [{ type: "COMPLETED", name: "Completed" }, null]) {
  Deno.test(`cancel returns 409 when Prefect rejects with state ${returned?.type ?? "null"}`, async () => {
    const prefect = stubPrefect(prefectRun(), {
      status: "REJECT",
      state: returned,
      details: { type: "reject_details", reason: "Run is in a final state" },
    });
    try {
      const captured = await call("post", CANCEL_PATH, RUN_ID);

      assertEquals(captured.statusCode, 409);
      assertEquals(captured.body, {
        message: "Flow run could not be cancelled: Run is in a final state",
      });
    } finally {
      prefect.restore();
    }
  });
}

Deno.test("cancel of a CANCELLING run returns 200 and does not call Prefect again", async () => {
  const prefect = stubPrefect(
    prefectRun({ state: { type: "CANCELLING", name: "Cancelling" } }),
  );
  try {
    const captured = await call("post", CANCEL_PATH, RUN_ID);

    assertEquals(captured.statusCode, 200);
    assertEquals(captured.body, {
      flowRunId: RUN_ID,
      state: "CANCELLING",
      status: "Flow run cancellation requested",
    });
    assertEquals(prefect.cancelFlowRun.calls.length, 0);
  } finally {
    prefect.restore();
  }
});

Deno.test("cancel returns 409 with the reason when Prefect rejects the new state", async () => {
  const prefect = stubPrefect(prefectRun(), {
    status: "REJECT",
    details: { type: "reject_details", reason: "Run is in a final state" },
  });
  try {
    const captured = await call("post", CANCEL_PATH, RUN_ID);

    assertEquals(captured.statusCode, 409);
    assertEquals(captured.body, {
      message: "Flow run could not be cancelled: Run is in a final state",
    });
    assertEquals(prefect.cancelFlowRun.calls.length, 1);
  } finally {
    prefect.restore();
  }
});

Deno.test("cancel falls back to the Prefect status when a rejection has no reason", async () => {
  const prefect = stubPrefect(prefectRun(), { status: "ABORT", details: {} });
  try {
    const captured = await call("post", CANCEL_PATH, RUN_ID);

    assertEquals(captured.statusCode, 409);
    assertEquals(captured.body, {
      message: "Flow run could not be cancelled: ABORT",
    });
  } finally {
    prefect.restore();
  }
});

Deno.test("status returns 500 when looking up the deployment fails", async () => {
  const prefect = stubPrefect(prefectRun());
  prefect.getDeployment.restore();
  const failing = stub(
    PrefectAPI.prototype,
    "getDeployment",
    () => Promise.reject(new Error("Error while getting deployment")),
  );
  try {
    const captured = await call("get", STATUS_PATH, RUN_ID);

    assertEquals(captured.statusCode, 500);
    assertEquals(captured.body, { message: "Internal error occurred" });
  } finally {
    failing.restore();
    prefect.getFlowRunOrNull.restore();
    prefect.cancelFlowRun.restore();
  }
});

Deno.test("the caller's Authorization token is used for every Prefect call", async () => {
  const prefect = stubPrefect(prefectRun());
  try {
    await call("get", STATUS_PATH, RUN_ID);
    await call("post", CANCEL_PATH, RUN_ID);

    assertEquals(prefect.tokens.getFlowRunOrNull, [
      AUTH.authorization,
      AUTH.authorization,
    ]);
    assertEquals(prefect.tokens.getDeployment, [
      AUTH.authorization,
      AUTH.authorization,
    ]);
    assertEquals(prefect.tokens.cancelFlowRun, [AUTH.authorization]);
  } finally {
    prefect.restore();
  }
});

Deno.test("cancel returns 404 when Prefect has no such run", async () => {
  const prefect = stubPrefect(null);
  try {
    const captured = await call("post", CANCEL_PATH, RUN_ID);

    assertEquals(captured.statusCode, 404);
    assertEquals(captured.body, { message: "Strategus flow run not found" });
    assertEquals(prefect.cancelFlowRun.calls.length, 0);
  } finally {
    prefect.restore();
  }
});

Deno.test("cancel returns 404 for a run from another deployment and does not cancel", async () => {
  const prefect = stubPrefect(prefectRun({ deployment_id: OTHER_DEPLOYMENT_ID }));
  try {
    const captured = await call("post", CANCEL_PATH, RUN_ID);

    assertEquals(captured.statusCode, 404);
    assertEquals(prefect.cancelFlowRun.calls.length, 0);
  } finally {
    prefect.restore();
  }
});

Deno.test("cancel returns 404 for a run whose options.mode is not kernel", async () => {
  const prefect = stubPrefect(
    prefectRun({ parameters: { json_graph: {}, options: { mode: "drop-results" } } }),
  );
  try {
    const captured = await call("post", CANCEL_PATH, RUN_ID);

    assertEquals(captured.statusCode, 404);
    assertEquals(prefect.cancelFlowRun.calls.length, 0);
  } finally {
    prefect.restore();
  }
});

Deno.test("cancel returns 500 when cancelling fails in Prefect", async () => {
  const prefect = stubPrefect(prefectRun());
  prefect.cancelFlowRun.restore();
  const failing = stub(
    PrefectAPI.prototype,
    "cancelFlowRun",
    () => Promise.reject(new Error("Error while cancelling flow run")),
  );
  try {
    const captured = await call("post", CANCEL_PATH, RUN_ID);

    assertEquals(captured.statusCode, 500);
  } finally {
    failing.restore();
    prefect.getFlowRunOrNull.restore();
    prefect.getDeployment.restore();
  }
});

Deno.test("getFlowRunOrNull returns null on 404 and throws on other failures", async () => {
  const api = new PrefectAPI("Bearer t");
  const responses = [
    new Response("{}", { status: 404 }),
    new Response("{}", { status: 500 }),
    new Response(JSON.stringify({ id: RUN_ID }), { status: 200 }),
  ];
  const fetchStub = stub(globalThis, "fetch", () =>
    Promise.resolve(responses.shift() as Response));
  const infoStub = stub(console, "info", () => {});
  try {
    assertEquals(await api.getFlowRunOrNull(RUN_ID), null);
    await assertRejects(() => api.getFlowRunOrNull(RUN_ID), Error);
    assertEquals(await api.getFlowRunOrNull(RUN_ID), { id: RUN_ID });
  } finally {
    infoStub.restore();
    fetchStub.restore();
  }
});

Deno.test("cancelFlowRun sends a CANCELLING state named Cancelling to Prefect", async () => {
  const api = new PrefectAPI("Bearer t");
  const requests: { url: string; method?: string; body?: unknown }[] = [];
  const fetchStub = stub(
    globalThis,
    "fetch",
    (url: string | URL | Request, init?: RequestInit) => {
      requests.push({
        url: String(url),
        method: init?.method,
        body: JSON.parse(String(init?.body)),
      });
      return Promise.resolve(
        new Response(
          JSON.stringify({
            status: "ACCEPT",
            state: { type: "CANCELLING", name: "Cancelling" },
          }),
          { status: 201 },
        ),
      );
    },
  );
  const logStub = stub(console, "log", () => {});
  try {
    const result = await api.cancelFlowRun(RUN_ID);

    assertEquals(requests.length, 1);
    assertEquals(requests[0].method, "POST");
    assertEquals(requests[0].url.endsWith(`/flow_runs/${RUN_ID}/set_state`), true);
    assertEquals(requests[0].body, {
      state: { type: "CANCELLING", name: "Cancelling" },
    });
    assertEquals(result.state.type, "CANCELLING");
  } finally {
    logStub.restore();
    fetchStub.restore();
  }
});
