import React from "react";
import { NodeProps } from "reactflow";
import { useBooleanHelper } from "~/features/flow/hooks";
import { NodeDataState } from "../../../../types";
import { ResultsDrawer } from "../../../Flow/FlowRunResults/ResultsDrawer";
import { NodeLayout } from "../../NodeLayout/NodeLayout";
import { CsvDrawer } from "./CsvDrawer";
import "./CsvNode.scss";

export interface CsvNodeData extends NodeDataState {
  file: string;
  /** Size in bytes, stored since #3624; absent on older nodes. */
  fileSize?: number;
  delimiter: string;
  hasheader: boolean;
  columns: string[];
  encoding?: string;
}

export const CsvNode = (node: NodeProps<CsvNodeData>) => {
  const { data } = node;
  const [settingVisible, openSetting, closeSetting] = useBooleanHelper(false);
  const [resultVisible, openResult, closeResult] = useBooleanHelper(false);

  return (
    <>
      <NodeLayout<CsvNodeData>
        className="csv-node"
        name={data.name}
        onSettingClick={openSetting}
        resultType={data.error ? "error" : "success"}
        onResultClick={data.result ? openResult : null}
        node={node}
        LeftHandle={null}
      >
        {data.description}
      </NodeLayout>
      <CsvDrawer
        node={node}
        title="Configure CSV"
        className="csv-drawer"
        open={settingVisible}
        onClose={closeSetting}
      />
      <ResultsDrawer
        open={resultVisible}
        onClose={closeResult}
        title={data.name}
        error={data.error}
        message={data.error ? data.errorMessage : data.result}
        createdDate={data.resultDate}
      />
    </>
  );
};
