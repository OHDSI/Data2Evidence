// A flow run was requested on a Prefect work queue that no worker is polling,
// so it would wait in the Scheduled/Late state indefinitely.
export class WorkerUnavailableError extends Error {
  readonly status = 503;

  constructor(readonly workQueue: string) {
    super(
      `No dataflow worker is running for the '${workQueue}' work queue. ` +
        `With the d2e CLI, unset D2E_${workQueue.toUpperCase()}_WORKER and start without --no-${workQueue}; ` +
        `with docker compose, enable the '${workQueue}' profile; ` +
        `with Helm, set dataflowWorker.${workQueue}.enabled to true.`,
    );
    this.name = "WorkerUnavailableError";
  }
}
