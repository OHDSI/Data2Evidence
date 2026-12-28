import React, { FC, useCallback, useEffect, useMemo, useRef } from "react";
import { IconButton } from "@mui/material";
import ArrowBackOutlinedIcon from "@mui/icons-material/ArrowBackOutlined";
import { Node, NodeProps } from "reactflow";
import { useSelector, shallowEqual } from "react-redux";
import { useFormData } from "~/features/flow/hooks";
import { NodeState, NodeDataState, SaveDataflowDto } from "~/features/flow/types";
import { selectFlowNodes, selectSourceNodes } from "~/features/flow/selectors";
import {
  httpStatusOf,
  useGetLatestDataflowByIdQuery,
  useSaveDataflowMutation,
} from "~/features/flow/slices/dataflow-slice";
import { dispatch, RootState } from "~/store";
import { pluginMetadata } from "~/FlowApp";
import {
  markStatusAsDraft,
  markStatusAsSaved,
  replaceEdges,
  selectEdges,
  selectNodeById,
  setNode,
  setSaveFlowDialog,
} from "~/features/flow/reducers";
import { NodeDrawer, NodeDrawerProps } from "../../NodeDrawer/NodeDrawer";
import { PluginRenderer } from "../../../Plugin/PluginRenderer";
import { NodeChoiceMap } from "../../NodeTypes";
import { ConceptMappingNodeData } from "./ConceptMappingNode";
import "./ConceptMappingNode.scss";

export interface ConceptMappingDrawerProps
  extends Omit<NodeDrawerProps, "children"> {
  node: NodeProps<ConceptMappingNodeData>;
  onClose: () => void;
}

interface FormData extends ConceptMappingNodeData {}

const EMPTY_FORM_DATA: FormData = {
  name: "",
  description: "",
  data: {},
};

export const ConceptMappingDrawer: FC<ConceptMappingDrawerProps> = ({
  node,
  onClose,
  ...props
}) => {
  const { formData, setFormData, onFormDataChange } =
    useFormData<FormData>(EMPTY_FORM_DATA);
  const nodeState = useSelector((state: RootState) =>
    selectNodeById(state, node.id)
  );
  const sourceNodes = useSelector(
    (state: RootState) => selectSourceNodes(state, node.id) as Node<NodeDataState>[],
    shallowEqual
  );
  const upstream = sourceNodes[0];
  const edges = useSelector(selectEdges);
  const dataflowId = useSelector((state: RootState) => state.flow.dataflowId);
  const nodes = useSelector(selectFlowNodes);
  // The flow settings as edited now, not as last saved: an auto-save mustn't undo an Apply (#3624).
  const variables = useSelector((state: RootState) => state.flow.variables);
  const importLibs = useSelector((state: RootState) => state.flow.importLibs);
  const databases = useSelector((state: RootState) => state.flow.databases);
  const schemas = useSelector((state: RootState) => state.flow.schemas);
  const [saveDataflow] = useSaveDataflowMutation();
  const { data: dataflow } = useGetLatestDataflowByIdQuery(dataflowId, {
    skip: !dataflowId,
  });

  // Auto-save (#3624): after the plugin stores or deletes the source CSV, it hands over the
  // node data to save, as the CSV and File nodes save the dataflow after an upload or delete.
  // Resolves to how the save went, so the plugin can undo a source the flow can't hold and
  // say why: "too-large" when the server rejects the save for its size (HTTP 413). The node on the canvas only changes once the
  // save worked. The latest values are read from a ref so the callback stays stable.
  const latest = useRef({ formData, nodeState, nodes, edges, dataflow, dataflowId, variables, importLibs, databases, schemas });
  latest.current = { formData, nodeState, nodes, edges, dataflow, dataflowId, variables, importLibs, databases, schemas };
  const onRequestAutoSave = useCallback(
    async (data: ConceptMappingNodeData["data"]): Promise<"saved" | "too-large" | "failed"> => {
      const { formData, nodeState, nodes, edges, dataflow, dataflowId, variables, importLibs, databases, schemas } =
        latest.current;
      const updated: NodeState<ConceptMappingNodeData> = {
        ...nodeState,
        data: { ...formData, data },
      };
      const dataflowData: SaveDataflowDto = {
        id: dataflowId,
        name: dataflow?.canvas?.name,
        dataflow: {
          ...dataflow?.flow,
          nodes: nodes.map((n) => (n.id === updated.id ? updated : n)),
          edges,
          variables,
          importLibs,
          databases,
          schemas,
          comment: "Auto-saved after concept mapping source file change",
        },
      };
      const result = await saveDataflow(dataflowData);
      if ("error" in result) {
        console.error("Concept mapping auto-save failed:", result.error);
        return httpStatusOf(result.error) === 413 ? "too-large" : "failed";
      }
      dispatch(setNode(updated));
      dispatch(markStatusAsSaved());
      return "saved";
    },
    [saveDataflow]
  );

  // Disconnects this Concept Mapping node from its upstream source by removing every edge
  // whose target is this node (its incoming connection) - triggered from the plugin's
  // connected-node card (the unlink icon).
  const onDisconnectSource = useCallback(() => {
    dispatch(replaceEdges(edges.filter((e) => e.target !== node.id)));
    dispatch(markStatusAsDraft());
  }, [edges, node.id]);

  useEffect(() => {
    if (node.data) {
      setFormData({
        name: node.data.name,
        description: node.data.description,
        data: node.data.data,
      });
    } else {
      setFormData({
        ...EMPTY_FORM_DATA,
        ...NodeChoiceMap["concept_mapping_node"].defaultData,
      });
    }
  }, [node.data]);

  // No "Apply" button: the node auto-persists on close. Closing the drawer commits the
  // latest formData into the redux node (mirrors DataMappingDrawer's persist-on-close).
  const persistAndClose = useCallback(() => {
    const updated: NodeState<ConceptMappingNodeData> = {
      ...nodeState,
      data: formData,
    };
    dispatch(setNode(updated));
    dispatch(markStatusAsDraft());

    typeof onClose === "function" && onClose();
  }, [formData]);

  // Persists the node, closes the drawer, and prompts the user to save the dataflow
  // canvas by opening the shared SaveFlowDialog (same dialog RunFlowButton/ExportFlowButton use).
  const saveAndClose = useCallback(() => {
    const updated: NodeState<ConceptMappingNodeData> = {
      ...nodeState,
      data: formData,
    };
    dispatch(setNode(updated));
    dispatch(markStatusAsDraft());
    typeof onClose === "function" && onClose();
    dispatch(setSaveFlowDialog({ visible: true, dataflowId }));
  }, [formData, nodeState, onClose, dataflowId]);

  const pluginData = useMemo(() => {
    const sourceNode = upstream
      ? {
          name: upstream.data?.name ?? "",
          type: upstream.type ?? "",
          description: upstream.data?.description ?? "",
          map: (upstream.data as any)?.map,
          result: (upstream.data as any)?.result,
        }
      : undefined;
    return {
      mappingSuggestion: pluginMetadata.data.mappingSuggestion,
      data: node.data.data,
      sourceNode,
      onChange: (data: any) => onFormDataChange({ data }),
      onDisconnectSource,
      onSaveAndClose: saveAndClose,
      dataflowId,
      nodeId: node.id,
      onRequestAutoSave,
    };
  }, [
    node.data.data,
    pluginMetadata.data.mappingSuggestion,
    upstream,
    onDisconnectSource,
    saveAndClose,
    dataflowId,
    node.id,
    onRequestAutoSave,
  ]);

  // The wizard's current step lives inside the plugin, but it streams back here via the
  // plugin's onChange (formData.data.wizard). Read it so the header can show a back arrow
  // once the user has left Step 1; the arrow itself dispatches a window event the plugin's
  // StepFlow listens for (it owns the step transition).
  const currentStep = (formData.data as any)?.wizard?.currentStep ?? 0;
  const headerLeft =
    currentStep > 0 ? (
      <IconButton
        aria-label="back"
        onClick={() => window.dispatchEvent(new CustomEvent("concept-mapping-back"))}
        sx={{ mr: 1, color: "inherit" }}
      >
        <ArrowBackOutlinedIcon />
      </IconButton>
    ) : undefined;

  return (
    <NodeDrawer
      {...props}
      disableEnforceFocus
      // Width/positioning are fully controlled by SCSS now (see .concept-mapping-drawer
      // .MuiDrawer-paper in ConceptMappingNode.scss) - no `width` prop here.
      hideFooter
      headerLeft={headerLeft}
      onClose={persistAndClose}
    >
      <PluginRenderer
        path="/resources/concept-mapping/module.js"
        userId={pluginMetadata.userId}
        getToken={pluginMetadata.getToken}
        data={pluginData}
      />
    </NodeDrawer>
  );
};
