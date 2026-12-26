import { createApi } from "@reduxjs/toolkit/dist/query/react";
import type { FetchBaseQueryError } from "@reduxjs/toolkit/dist/query";
import {
  CreateFromTemplateDto,
  DataflowDto,
  DataflowItemDto,
  DeleteDataflowDto,
  DeleteDataflowResponseDto,
  DeleteDataflowRevisionDto,
  DeleteDataflowRevisionResponseDto,
  DuplicateDataflowDto,
  DuplicateDataflowResponseDto,
  FlowRunStateDto,
  LatestDataflowItemDto,
  NodeResultDto,
  OverwriteFromRemoteResponseDto,
  RemoteDiffCheckResponseDto,
  SaveDataflowDto,
  SaveDataflowResponseDto,
  TemplateDto,
  TemplateFhirDto,
  TestDataflowDto,
} from "../types";
import { createBaseQueryFn } from "./base-query";
import {
  ScanDataDBConnectionForm,
  ScannedSchemaState,
} from "~/features/flow/types/white-rabbit";

/** What `GET dataflow/node/file` returns: the stored file, base64-encoded. */
// One file stored on a node, as GET dataflow/node/file/list returns it (#3624).
export interface NodeStoredFileDto {
  name: string;
  // Formatted by the storage service, e.g. "4.5 MB" (1024-based).
  size: string;
  // The upper-case extension, e.g. "CSV"; the White Rabbit scan uses only these.
  type: string;
}

export interface NodeFileDownloadDto {
  fileName: string;
  contentType?: string;
  contentDisposition?: string;
  data: string;
}

// Shown when a dataflow save fails without a readable reason (#3624). Generic for now,
// until UX confirms the wording.
export const DATAFLOW_SAVE_FAILED_MESSAGE =
  "The dataflow couldn't be saved. Try again later.";

// The HTTP status of a failed request. When the response body can't be read (trex cuts off
// the body of its 413 for a too-large save), RTK reports "PARSING_ERROR" and keeps the real
// status in originalStatus.
export const httpStatusOf = (error: unknown): number | undefined => {
  const e = error as { status?: unknown; originalStatus?: unknown } | undefined;
  if (typeof e?.status === "number") return e.status;
  return typeof e?.originalStatus === "number" ? e.originalStatus : undefined;
};

const jobs = createBaseQueryFn("jobplugins/");
const etl = createBaseQueryFn("etl-api/");
const baseQuery: ReturnType<typeof createBaseQueryFn> = (args, api, options) => {
  const url = typeof args === "string" ? args : args.url;
  return (url.startsWith("prefect/") ? jobs : etl)(args, api, options);
};

export const dataflowApiSlice = createApi({
  reducerPath: "dataflowApi",
  baseQuery,
  tagTypes: [
    "Dataflow",
    "DataflowRevision",
    "DataflowResult",
    "DataflowState",
    "Template",
  ],
  endpoints: (builder) => ({
    getDataflows: builder.query<DataflowDto[], void>({
      query: () => "dataflow/list",
      providesTags: (result) =>
        result
          ? [
              ...result.map(({ id }) => ({ type: "Dataflow", id } as const)),
              { type: "Dataflow", id: "LIST" },
            ]
          : [{ type: "Dataflow", id: "LIST" }],
    }),
    getLatestDataflowById: builder.query<LatestDataflowItemDto, string>({
      query: (id) => `dataflow/${id}/latest`,
      providesTags: (result, error, id) => [
        { type: "Dataflow", id },
        { type: "Dataflow", id: "LIST" },
      ],
    }),
    // Get dataflow with all the revisions
    getDataflowById: builder.query<DataflowItemDto, string>({
      query: (id) => `dataflow/${id}`,
      providesTags: (result, error, id) => [{ type: "DataflowRevision", id }],
    }),
    getFlowRunResultsById: builder.query<NodeResultDto[], string>({
      query: (dataflowId) => {
        return `dataflow/${dataflowId}/flow-run-results`;
      },
      providesTags: (result) =>
        result
          ? [
              ...result.map(({ nodeName }) => ({
                type: "DataflowResult" as const,
                id: nodeName,
              })),
              { type: "DataflowResult", id: "LIST" },
            ]
          : [{ type: "DataflowResult", id: "LIST" }],
    }),
    saveDataflow: builder.mutation<SaveDataflowResponseDto, SaveDataflowDto>({
      query: (dataflow) => ({
        url: "dataflow",
        method: "POST",
        body: dataflow,
      }),
      transformErrorResponse: (error: FetchBaseQueryError) => {
        // Not every failure has a JSON body: a save that is too large (413) gets an HTML
        // page, and a network failure has no body. Give those a generic message instead
        // of failing here, so the caller can still show something (#3624).
        const data = "data" in error ? error.data : undefined;
        if (!data || typeof data !== "object") {
          return {
            ...error,
            data: {
              statusCode: httpStatusOf(error),
              message: [DATAFLOW_SAVE_FAILED_MESSAGE],
            },
          };
        }
        const body = data as { message: string | string[] };
        const nodeDataRegex = /^dataflow.nodes.([0-9]+).data./;
        const dataflowRegex = /^dataflow./;

        const messages = Array.isArray(body.message) ? body.message : [body.message];

        body.message = messages.map((msg) => {
          if (nodeDataRegex.test(msg)) {
            return msg.replace(nodeDataRegex, "");
          } else if (dataflowRegex.test(msg)) {
            return msg.replace(dataflowRegex, "");
          }
          return msg;
        });
        return error;
      },
      invalidatesTags: (result, error, { id }) =>
        !id
          ? // create new flow
            [{ type: "Dataflow", id: "LIST" }]
          : // update existing flow
            [
              { type: "Dataflow", id },
              { type: "DataflowRevision", id },
            ],
    }),
    duplicateDataflow: builder.mutation<
      DuplicateDataflowResponseDto,
      DuplicateDataflowDto
    >({
      query: ({ id, revisionId, name }) => ({
        url: `dataflow/duplicate/${id}/${revisionId}`,
        method: "POST",
        body: { name },
      }),
      invalidatesTags: (result, error, { id }) => [
        { type: "Dataflow", id: "LIST" },
      ],
    }),
    deleteDataflow: builder.mutation<
      DeleteDataflowResponseDto,
      DeleteDataflowDto
    >({
      query: ({ id }) => ({
        url: `dataflow/${id}`,
        method: "DELETE",
      }),
      invalidatesTags: (result, error, { id }) => [{ type: "Dataflow", id }],
    }),
    deleteDataflowRevision: builder.mutation<
      DeleteDataflowRevisionResponseDto,
      DeleteDataflowRevisionDto
    >({
      query: ({ id, revisionId }) => ({
        url: `dataflow/${id}/${revisionId}`,
        method: "DELETE",
      }),
      invalidatesTags: (result, error, { id }) => [
        { type: "DataflowRevision", id },
      ],
    }),
    runDataflow: builder.mutation({
      query: (id) => ({
        url: `runs/${id}`,
        method: "POST",
      }),
      invalidatesTags: (result, error, { id }) => [
        { type: "Dataflow", id },
        { type: "DataflowState", id: "LATEST" },
        { type: "DataflowResult", id: "LIST" },
      ],
    }),
    runTestDataflow: builder.mutation({
      query: (testFlow: TestDataflowDto) => ({
        url: `runs/test`,
        method: "POST",
        body: testFlow,
      }),
    }),
    cancelFlowRun: builder.mutation({
      query: (flowRunId) => ({
        url: `prefect/flow-run/${flowRunId}/cancellation`,
        method: "POST",
      }),
    }),
    getFlowRunStateById: builder.query<FlowRunStateDto, string>({
      query: (flowRunId) => `prefect/flow-run/${flowRunId}/state`,
      providesTags: (result, error, id) => [
        { type: "DataflowState", id: "LATEST" },
      ],
    }),
    uploadNodeCsvFile: builder.mutation<
      { status: string },
      { nodeId: string; file: File }
    >({
      query: ({ nodeId, file }) => {
        const formData = new FormData();
        formData.append("file", file);

        return {
          url: `dataflow/node/file?nodeId=${nodeId}`,
          method: "POST",
          body: formData,
        };
      },
      invalidatesTags: [{ type: "Dataflow", id: "LIST" }],
    }),
    deleteNodeCsvFile: builder.mutation<
      { status: string },
      { nodeId: string; fileName: string }
    >({
      query: ({ nodeId, fileName }) => ({
        url: `dataflow/node/file?nodeId=${nodeId}&fileName=${encodeURIComponent(fileName)}`,
        method: "DELETE",
      }),
      invalidatesTags: [{ type: "Dataflow", id: "LIST" }],
    }),
    uploadNodeFile: builder.mutation<
      { status: string },
      { nodeId: string; file: File; file_type?: string }
    >({
      query: ({ nodeId, file }) => {
        const formData = new FormData();
        formData.append("file", file);

        return {
          url: `dataflow/node/file?nodeId=${nodeId}`,
          method: "POST",
          body: formData,
        };
      },
      invalidatesTags: [{ type: "Dataflow", id: "LIST" }],
    }),
    deleteNodeFile: builder.mutation<
      { status: string },
      { nodeId: string; fileName: string; file_type?: string }
    >({
      query: ({ nodeId, fileName }) => ({
        url: `dataflow/node/file?nodeId=${nodeId}&fileName=${encodeURIComponent(fileName)}`,
        method: "DELETE",
      }),
      invalidatesTags: [{ type: "Dataflow", id: "LIST" }],
    }),
    // A mutation rather than a query, so the file's base64 content isn't kept in
    // the RTK Query cache after the download.
    downloadNodeFile: builder.mutation<
      NodeFileDownloadDto,
      { nodeId: string; fileName: string }
    >({
      query: ({ nodeId, fileName }) => ({
        url: `dataflow/node/file?nodeId=${nodeId}&fileName=${encodeURIComponent(fileName)}`,
        method: "GET",
      }),
    }),
    // The files stored on a node (#3624): name, a formatted size such as "4.5 MB"
    // (1024-based) and the upper-case extension as type, e.g. "CSV".
    listNodeFiles: builder.query<NodeStoredFileDto[], string>({
      query: (nodeId) => `dataflow/node/file/list?nodeId=${encodeURIComponent(nodeId)}`,
    }),
    checkRemoteDiff: builder.query<RemoteDiffCheckResponseDto, string>({
      query: (id) => `dataflow/${id}/remote-diff-check`,
      providesTags: (result, error, id) => [
        { type: "Dataflow", id },
        { type: "DataflowRevision", id },
      ],
    }),
    overwriteCanvasFromRemote: builder.mutation<
      OverwriteFromRemoteResponseDto,
      { id: string }
    >({
      query: ({ id }) => ({
        url: `dataflow/${id}/overwrite-from-remote`,
        method: "POST",
      }),
      invalidatesTags: (result, error, { id }) => [
        { type: "Dataflow", id },
        { type: "DataflowRevision", id },
        { type: "Dataflow", id: "LIST" },
      ],
    }),
    getTemplates: builder.query<TemplateDto[], void>({
      query: () => "dataflow/templates",
      providesTags: ["Template"],
    }),
    getFhirStructureMapTemplates: builder.query<TemplateFhirDto[], void>({
      query: () => "dataflow/templates/fhir",
      providesTags: ["Template"],
    }),
    createCanvasFromTemplate: builder.mutation<
      SaveDataflowResponseDto,
      CreateFromTemplateDto
    >({
      query: ({ templateId, name, comment }) => ({
        url: `dataflow/templates/${templateId}`,
        method: "POST",
        body: { name, comment },
      }),
      invalidatesTags: [{ type: "Dataflow", id: "LIST" }],
    }),
    createDBScanReport: builder.mutation<
      any,
      {
        postgresqlForm: ScanDataDBConnectionForm;
        tablesToScan: string[];
        nodeId: string;
      }
    >({
      query: ({ postgresqlForm, tablesToScan, nodeId }) => {
        const iniSettings = {
          ...postgresqlForm,
          server_location: `${postgresqlForm.server}:${postgresqlForm.port}/${postgresqlForm.database}`,
          tables_to_scan: tablesToScan.join(","),
          database: postgresqlForm.schema,
          node_id: nodeId,
        };

        const data = {
          options: {
            data: iniSettings,
            run_type: "SCAN_REPORT_DB",
          },
        };
        return {
          url: "white-rabbit/flow-run",
          method: "POST",
          body: data,
        };
      },
    }),
    createScanReport: builder.mutation<
      any,
      { nodeId: string; fileNames: string[]; delimiter: string }
    >({
      query: ({ nodeId, fileNames, delimiter = "," }) => ({
        url: "white-rabbit/flow-run",
        method: "POST",
        body: {
          options: {
            data: {
              node_id: nodeId,
              files: fileNames,
              settings: { delimiter },
            },
            run_type: "SCAN_REPORT_FILES",
          },
        },
      }),
    }),
    getFlowRunStatus: builder.query<
      {
        state_name: string;
        id: string;
      },
      string
    >({
      query: (flowRunId) => {
        return `white-rabbit/results/${flowRunId}`;
      },
    }),
    getSourceSchemaByFlowRunId: builder.query<any, string>({
      query: (flowRunId) => {
        return `perseus/artifacts/${flowRunId}`;
      },
    }),
  }),
});

export const {
  useGetDataflowsQuery,
  useGetDataflowByIdQuery, // Get dataflow with all the revisions
  useGetLatestDataflowByIdQuery,
  useSaveDataflowMutation,
  useDuplicateDataflowMutation,
  useDeleteDataflowMutation,
  useDeleteDataflowRevisionMutation,
  useRunDataflowMutation,
  useRunTestDataflowMutation,
  useCancelFlowRunMutation,
  useLazyGetFlowRunResultsByIdQuery,
  useLazyGetFlowRunStateByIdQuery,
  useUploadNodeCsvFileMutation,
  useDeleteNodeCsvFileMutation,
  useUploadNodeFileMutation,
  useDeleteNodeFileMutation,
  useDownloadNodeFileMutation,
  useListNodeFilesQuery,
  useCheckRemoteDiffQuery,
  useOverwriteCanvasFromRemoteMutation,
  useGetTemplatesQuery,
  useGetFhirStructureMapTemplatesQuery,
  useCreateCanvasFromTemplateMutation,
  useCreateDBScanReportMutation,
  useCreateScanReportMutation,
  useLazyGetFlowRunStatusQuery,
  useLazyGetSourceSchemaByFlowRunIdQuery,
} = dataflowApiSlice;
