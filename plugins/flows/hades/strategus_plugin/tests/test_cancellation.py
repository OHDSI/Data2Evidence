import logging
from unittest.mock import MagicMock, patch

import pytest
from prefect.client.schemas.objects import StateType

from flows.hades.strategus_plugin.cancellation import (
    FlowRunCancelledError,
    ensure_flow_run_not_cancelled,
)

FLOW_RUN_ID = "11111111-2222-3333-4444-555555555555"


def _client_returning(state_type):
    client = MagicMock()
    client.read_flow_run.return_value = MagicMock(state=MagicMock(type=state_type) if state_type else None)
    # get_client(sync_client=True) is used as a context manager
    client.__enter__.return_value = client
    return client


def _patch_client(client):
    return patch("flows.hades.strategus_plugin.cancellation.get_client", return_value=client)


@pytest.fixture
def temp_dir(tmp_path):
    folder = tmp_path / FLOW_RUN_ID
    (folder / "results").mkdir(parents=True)
    (folder / "results" / "file.csv").write_text("a,b\n1,2\n")
    return folder


@pytest.mark.parametrize("state_type", [StateType.RUNNING, StateType.PENDING, None])
def test_not_cancelled_passes_and_keeps_temp_folder(state_type, temp_dir):
    client = _client_returning(state_type)
    with _patch_client(client):
        ensure_flow_run_not_cancelled(FLOW_RUN_ID, MagicMock(), str(temp_dir))
    client.read_flow_run.assert_called_once_with(FLOW_RUN_ID)
    assert temp_dir.exists()


@pytest.mark.parametrize("state_type", [StateType.CANCELLING, StateType.CANCELLED])
def test_cancelled_raises_and_removes_temp_folder(state_type, temp_dir):
    client = _client_returning(state_type)
    logger = MagicMock()
    with _patch_client(client):
        with pytest.raises(FlowRunCancelledError) as exc_info:
            ensure_flow_run_not_cancelled(FLOW_RUN_ID, logger, str(temp_dir))
    assert str(exc_info.value) == f"Flow run {FLOW_RUN_ID} was cancelled; results were not created"
    assert not temp_dir.exists()
    logger.warning.assert_called_once()


def test_cancelled_without_temp_folder_still_raises():
    with _patch_client(_client_returning(StateType.CANCELLING)):
        with pytest.raises(FlowRunCancelledError):
            ensure_flow_run_not_cancelled(FLOW_RUN_ID, MagicMock())


def test_cancelled_with_empty_cleanup_dir_removes_nothing_and_still_raises(temp_dir, monkeypatch):
    removed = []
    monkeypatch.setattr("flows.hades.strategus_plugin.cancellation.shutil.rmtree", lambda *a, **k: removed.append(a))
    with _patch_client(_client_returning(StateType.CANCELLING)):
        with pytest.raises(FlowRunCancelledError):
            ensure_flow_run_not_cancelled(FLOW_RUN_ID, MagicMock(), cleanup_dir="")
    assert removed == []
    assert temp_dir.exists()


def test_cancelled_with_missing_temp_folder_still_raises(tmp_path):
    with _patch_client(_client_returning(StateType.CANCELLED)):
        with pytest.raises(FlowRunCancelledError):
            ensure_flow_run_not_cancelled(FLOW_RUN_ID, MagicMock(), str(tmp_path / "does-not-exist"))


def test_api_error_fails_open_with_warning(temp_dir):
    client = _client_returning(StateType.RUNNING)
    client.read_flow_run.side_effect = RuntimeError("api down")
    logger = MagicMock()
    with _patch_client(client):
        ensure_flow_run_not_cancelled(FLOW_RUN_ID, logger, str(temp_dir))
    logger.warning.assert_called_once()
    assert "api down" in logger.warning.call_args.args[0]
    assert temp_dir.exists()


def test_client_creation_error_fails_open(temp_dir, caplog):
    with patch("flows.hades.strategus_plugin.cancellation.get_client", side_effect=RuntimeError("no api")):
        with caplog.at_level(logging.WARNING):
            ensure_flow_run_not_cancelled(FLOW_RUN_ID, cleanup_dir=str(temp_dir))
    assert temp_dir.exists()
    assert "Could not read the state" in caplog.text


def test_cancelled_error_is_not_caught_by_except_exception():
    # The flow wraps upload steps in `except Exception`; the stop signal must pass through them.
    with _patch_client(_client_returning(StateType.CANCELLING)):
        with pytest.raises(FlowRunCancelledError):
            try:
                ensure_flow_run_not_cancelled(FLOW_RUN_ID, MagicMock())
            except Exception:  # pragma: no cover - must not be reached
                pytest.fail("FlowRunCancelledError was swallowed by except Exception")
