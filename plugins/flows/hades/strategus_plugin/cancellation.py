import logging
import shutil

from prefect.client.orchestration import get_client
from prefect.client.schemas.objects import StateType
from prefect.exceptions import Abort

CANCEL_STATE_TYPES = {StateType.CANCELLING, StateType.CANCELLED}


class FlowRunCancelledError(Abort):
    """Raised when the flow run was cancelled while the analysis was running.

    It subclasses Prefect's ``Abort`` on purpose. Once a run is CANCELLING the server
    only accepts CANCELLED, so ending the flow with a normal exception would make the
    engine propose FAILED (rejected by the server), print an error traceback and exit
    with code 1. ``Abort`` proposes no state: the run stays CANCELLING, the engine only
    logs "aborted by orchestrator" (not the message) and exits cleanly. The message is
    shown only by the ``logger.warning`` call in ``ensure_flow_run_not_cancelled``. Like
    every Prefect signal it is a BaseException, so ``except Exception`` blocks do not
    swallow it.
    """


def ensure_flow_run_not_cancelled(flow_run_id: str, logger=None, cleanup_dir: str | None = None) -> None:
    """Stop the flow before results are zipped or uploaded when the run is being cancelled.

    Reads the state of ``flow_run_id`` (the root flow run, the one the user cancels) from
    the Prefect API. If it is CANCELLING or CANCELLED, removes ``cleanup_dir`` (the run's
    temp folder) and raises ``FlowRunCancelledError``. If the state cannot be read, logs a
    warning and returns, so a good result is not lost because the API is down.
    """
    logger = logger or logging.getLogger(__name__)
    try:
        with get_client(sync_client=True) as client:
            flow_run = client.read_flow_run(flow_run_id)
        state_type = flow_run.state.type if flow_run.state else None
    except Exception as e:
        logger.warning(f"Could not read the state of flow run {flow_run_id}, continuing without the cancel check: {e!r}")
        return

    if state_type not in CANCEL_STATE_TYPES:
        return

    if cleanup_dir:
        shutil.rmtree(cleanup_dir, ignore_errors=True)
    message = f"Flow run {flow_run_id} was cancelled; results were not created"
    logger.warning(message)
    raise FlowRunCancelledError(message)
