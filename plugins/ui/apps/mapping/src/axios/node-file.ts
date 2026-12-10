import request from "./request";

// The flow app's node-file endpoints (jobplugins), the same ones the White Rabbit node uses (#3624).
const NODE_FILE_URL = "jobplugins/dataflow/node/file";

/** What the download returns: the stored file, base64-encoded. */
export interface NodeFileDownload {
  fileName: string;
  contentType?: string;
  data: string;
}

/** One file stored on a node, as the list returns it. */
export interface NodeStoredFile {
  name: string;
  // Formatted by the storage service, e.g. "4.5 MB" (1024-based).
  size: string;
  // The upper-case extension, e.g. "CSV"; the scan uses only these.
  type: string;
}

export class NodeFile {
  /**
   * Stores the original file on the node. `onProgress` gets 0–100 for the browser
   * sending it; `signal` cancels it while it is still being sent.
   */
  public upload = (
    nodeId: string,
    file: File,
    options: { onProgress?: (percent: number) => void; signal?: AbortSignal } = {}
  ) => {
    const formData = new FormData();
    formData.append("file", file);
    return request({
      url: NODE_FILE_URL,
      method: "POST",
      params: { nodeId },
      data: formData,
      signal: options.signal,
      onUploadProgress: (event) => {
        if (options.onProgress && event.total) {
          options.onProgress(Math.min(100, Math.round((event.loaded / event.total) * 100)));
        }
      },
    });
  };

  public list = (nodeId: string) => {
    return request<NodeStoredFile[]>({
      url: `${NODE_FILE_URL}/list`,
      method: "GET",
      params: { nodeId },
    });
  };

  public delete = (nodeId: string, fileName: string) => {
    return request({
      url: NODE_FILE_URL,
      method: "DELETE",
      params: { nodeId, fileName },
    });
  };

  public download = (nodeId: string, fileName: string) => {
    return request<NodeFileDownload>({
      url: NODE_FILE_URL,
      method: "GET",
      params: { nodeId, fileName },
    });
  };
}
