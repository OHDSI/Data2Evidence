import React, { FC, useCallback, useEffect, useState } from "react";
import { useSelector } from "react-redux";
import classNames from "classnames";
import { Box, IconButton, Tooltip } from "@portal/components";
import Snackbar from "@mui/material/Snackbar";
import PlayCircleOutlineIcon from "@mui/icons-material/PlayCircleOutline";
import ReplayIcon from "@mui/icons-material/Replay";
import { RootState, dispatch } from "~/store";
import {
  useCancelFlowRunMutation,
  useGetLatestDataflowByIdQuery,
  useLazyGetFlowRunStateByIdQuery,
  useRunDataflowMutation,
  useRunTestDataflowMutation,
} from "~/features/flow/slices";
import { selectFlowNodes } from "~/features/flow/selectors";
import {
  clearNodesResult,
  selectEdges,
  setFlowRunState,
  setSaveFlowDialog,
} from "~/features/flow/reducers";
import { FlowRunState } from "~/features/flow/types";
import { useFlowRunState, usePollingEffect } from "~/features/flow/hooks";

export const RunFlowButton: FC = () => {
  const dataflowId = useSelector((state: RootState) => state.flow.dataflowId);
  const isNew = dataflowId == null;
  const isTestMode = useSelector((state: RootState) => state.flow.isTestMode);

  const status = useSelector((state: RootState) => state.flow.status);
  const [runAfterSaved, setRunAfterSaved] = useState(false);

  const nodes = useSelector(selectFlowNodes);
  const edges = useSelector(selectEdges);
  const { data: dataflow } = useGetLatestDataflowByIdQuery(dataflowId, {
    skip: !dataflowId,
  });
  const variables = useSelector((state: RootState) => state.flow.variables);
  const importLibs = useSelector((state: RootState) => state.flow.importLibs);
  const databases = useSelector((state: RootState) => state.flow.databases);
  const schemas = useSelector((state: RootState) => state.flow.schemas);

  const flowRunId = dataflow?.canvas?.lastFlowRunId || "";
  const { flowRunState, isStoppedState } = useFlowRunState(flowRunId);

  const [runDataflow, { isLoading: isRunning }] = useRunDataflowMutation();
  const [runTestDataflow, { isLoading: testFlowLoading }] =
    useRunTestDataflowMutation();
  const [cancelFlowRun, { isLoading: isCancelling }] =
    useCancelFlowRunMutation();

  const [getFlowRunStateById, { isFetching: isFetchingFlowRunState }] =
    useLazyGetFlowRunStateByIdQuery();

  const isFlowRunError =
    !isRunning &&
    !isFetchingFlowRunState &&
    ["FAILED", "CRASHED"].includes(flowRunState?.state_type);

  const isWaitingForResult = flowRunState?.id && !isStoppedState;
  const classes = classNames("run-flow-button", {
    "run-flow-button--running": isWaitingForResult,
  });

  const fetchFlowRunState = useCallback(async () => {
    if (!flowRunId) return;

    try {
      const payload = await getFlowRunStateById(flowRunId).unwrap();
      if (payload) {
        dispatch(setFlowRunState(payload as FlowRunState));
      }
    } catch (error) {
      console.error("Error when polling dataflow result", error);
    }
  }, [flowRunId]);

  const [runError, setRunError] = useState("");
  const runFlow = useCallback(async () => {
    dispatch(clearNodesResult());

    setRunError("");
    const result = isTestMode
      ? await runTestDataflow({ dataflow: { nodes, edges, variables, importLibs, databases, schemas } })
      : await runDataflow(dataflowId);
    if (result.error) {
      setRunError("status" in result.error && result.error.status === 503
        ? "No ETL worker is available. Your flow can still be edited and saved."
        : "Unable to start the flow. Please try again.");
    }
  }, [dataflowId, isTestMode, nodes, edges, variables, importLibs, databases, schemas]);

  const handleRun = useCallback(async () => {
    if (status === "draft") {
      dispatch(setSaveFlowDialog({ visible: true, dataflowId }));
      setRunAfterSaved(true);
    } else {
      await runFlow();
    }
  }, [dataflowId, runFlow, status]);

  const handleCancel = useCallback(async () => {
    await cancelFlowRun(flowRunId);
    fetchFlowRunState();
  }, [flowRunId]);

  useEffect(() => {
    if (runAfterSaved && status === "saved") {
      setRunAfterSaved(false);
      runFlow();
    }
  }, [runAfterSaved, status]);

  usePollingEffect(fetchFlowRunState, [fetchFlowRunState], {
    isEnabled: !isStoppedState || isCancelling,
  });

  if (isNew && !isTestMode) return;

  return (
    <Box display="flex" flexDirection="column" alignItems="flex-end">
      <Snackbar open={!!runError} message={runError} autoHideDuration={8000} onClose={() => setRunError("")} />
      <Tooltip
        title={
          isWaitingForResult
            ? "Running"
            : isFlowRunError
            ? flowRunState.state_name
            : "Run flow"
        }
      >
        <div>
          <IconButton
            className={classes}
            startIcon={<PlayCircleOutlineIcon sx={{ width: 28, height: 30 }} />}
            onClick={handleRun}
            color={isFlowRunError ? "error" : "primary"}
            loading={
              isRunning ||
              testFlowLoading ||
              isFetchingFlowRunState ||
              isWaitingForResult
            }
          />
        </div>
      </Tooltip>
      {isWaitingForResult && (
        <Tooltip title="Cancel run">
          <div>
            <IconButton
              startIcon={<ReplayIcon sx={{ width: 28, height: 30 }} />}
              onClick={handleCancel}
              loading={isCancelling}
            />
          </div>
        </Tooltip>
      )}
    </Box>
  );
};
