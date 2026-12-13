// A flow run was requested on a Prefect work queue that no worker is polling,
// so it would wait in the Scheduled/Late state indefinitely.
export class WorkerUnavailableError extends Error {
  readonly status = 503;

  constructor(readonly workQueue: string) {
    super(
      `No dataflow worker is running for the '${workQueue}' work queue. ` +
        `Start it with \`d2e --${workQueue} start\` (docker compose profile '${workQueue}') ` +
        `or set dataflowWorker.${workQueue}.enabled in the Helm values.`,
    );
    this.name = "WorkerUnavailableError";
  }
}
