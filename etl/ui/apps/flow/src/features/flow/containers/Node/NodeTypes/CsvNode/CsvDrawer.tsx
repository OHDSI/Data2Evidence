import FormHelperText from "@mui/material/FormHelperText";
import {
  Autocomplete,
  Box,
  Button,
  Checkbox,
  Chip,
  TextField,
  TextInput,
} from "@portal/components";
import React, {
  ChangeEvent,
  FC,
  useCallback,
  useEffect,
  useState,
} from "react";
import { useSelector } from "react-redux";
import { NodeProps } from "reactflow";
import { useFormData } from "~/features/flow/hooks";
import {
  markStatusAsDraft,
  selectNodeById,
  selectNodes,
  setNode,
} from "~/features/flow/reducers";
import { isDuplicateNodeName } from "~/features/flow/utils";
import { KeyValue, NodeState } from "~/features/flow/types";
import { RootState, dispatch } from "~/store";
import { NodeDrawer, NodeDrawerProps } from "../../NodeDrawer/NodeDrawer";
import { NodeFileField } from "../../NodeFileField/NodeFileField";
import { NodeChoiceMap } from "../../NodeTypes";
import { CsvNodeData } from "./CsvNode";

export interface CsvDrawerProps extends Omit<NodeDrawerProps, "children"> {
  node: NodeProps<CsvNodeData>;
  onClose: () => void;
}

const DelimiterOptions: KeyValue[] = [
  { key: ",", value: "Comma" },
  { key: "/t", value: "Tab" },
];

interface FormData extends CsvNodeData {}

interface FormError {
  name: { duplicate: boolean };
}

const EMPTY_FORM_DATA: FormData = {
  name: "",
  description: "",
  file: "",
  delimiter: ",",
  hasheader: true,
  columns: [],
  encoding: "utf-8",
};

const EMPTY_FORM_ERROR: FormError = {
  name: { duplicate: false },
};

export const CsvDrawer: FC<CsvDrawerProps> = ({ node, onClose, ...props }) => {
  const { formData, setFormData, onFormDataChange } =
    useFormData<FormData>(EMPTY_FORM_DATA);
  const nodeState = useSelector((state: RootState) =>
    selectNodeById(state, node.id),
  );
  const [formError, setFormError] = useState<FormError>(EMPTY_FORM_ERROR);
  const allNodes = useSelector(selectNodes);

  useEffect(() => {
    if (node.data) {
      setFormData({
        name: node.data.name,
        description: node.data.description,
        file: node.data.file,
        fileSize: node.data.fileSize,
        delimiter: node.data.delimiter,
        hasheader: node.data.hasheader,
        columns: node.data.columns,
        encoding: node.data.encoding || "utf-8",
      });
    } else {
      setFormData({
        ...EMPTY_FORM_DATA,
        ...NodeChoiceMap["csv_node"].defaultData,
      });
    }
  }, [node.data]);

  const handleOk = useCallback(() => {
    if (isDuplicateNodeName(allNodes, node.id, formData.name || "")) {
      setFormError({ name: { duplicate: true } });
      return;
    }
    setFormError(EMPTY_FORM_ERROR);
    const updated: NodeState<CsvNodeData> = {
      ...nodeState,
      data: formData,
    };
    dispatch(setNode(updated));
    dispatch(markStatusAsDraft());

    typeof onClose === "function" && onClose();
  }, [formData, allNodes, node.id, nodeState, onClose]);

  const handleClose = useCallback(() => {
    setFormError(EMPTY_FORM_ERROR);
    typeof onClose === "function" && onClose();
  }, [onClose]);

  return (
    <NodeDrawer
      {...props}
      width="500px"
      onOk={handleOk}
      onClose={handleClose}
    >
      <Box mb={4}>
        <TextInput
          label="Name"
          value={formData.name}
          onChange={(e: ChangeEvent<HTMLInputElement>) =>
            onFormDataChange({ name: e.target.value })
          }
        />
        {formError.name.duplicate && (
          <FormHelperText error>
            Duplicate node name exists, please use another name
          </FormHelperText>
        )}
      </Box>
      <Box mb={4}>
        <TextInput
          label="Description"
          value={formData.description}
          onChange={(e: ChangeEvent<HTMLInputElement>) =>
            onFormDataChange({ description: e.target.value })
          }
        />
      </Box>
      <Box mb={4}>
        <NodeFileField
          nodeId={node.id}
          formData={formData}
          onFormDataChange={onFormDataChange}
          accept=".csv"
          supportedTypes="CSV"
          autoSaveComment="Auto-saved after CSV upload"
        />
      </Box>
      <Box mb={4}>
        <TextInput
          label="Delimiter"
          value={formData.delimiter}
          onChange={(e: ChangeEvent<HTMLInputElement>) =>
            onFormDataChange({ delimiter: e.target.value })
          }
          placeholder="e.g. , or ; or \t"
        />
      </Box>
      <Box mb={4}>
        <Checkbox
          checked={formData.hasheader}
          label="Does the CSV has header?"
          onChange={(e: ChangeEvent<HTMLInputElement>) =>
            onFormDataChange({ hasheader: e.target.checked })
          }
        />
      </Box>
      {!formData.hasheader && (
        <Box mb={4}>
          <Autocomplete<string, true, undefined, true>
            multiple
            freeSolo
            options={[]}
            value={formData.columns}
            onChange={(event, columns: string[]) =>
              onFormDataChange({ columns })
            }
            renderInput={(params) => (
              <TextField {...params} label="Columns" variant="standard" />
            )}
            renderTags={(value: string[], getTagProps) =>
              value.map((option: string, index: number) => (
                <Chip
                  key={option}
                  variant="filled"
                  label={option}
                  {...getTagProps({ index })}
                />
              ))
            }
          />
        </Box>
      )}
    </NodeDrawer>
  );
};
