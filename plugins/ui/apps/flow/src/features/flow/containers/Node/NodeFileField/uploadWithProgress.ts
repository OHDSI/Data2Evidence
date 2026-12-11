import { pluginMetadata } from "~/FlowApp";

/** Thrown when the caller cancels an upload through its AbortSignal. */
export class UploadCancelledError extends Error {
  constructor() {
    super("Upload cancelled");
    this.name = "UploadCancelledError";
  }
}

/**
 * Uploads a node file and reports progress (#3624).
 *
 * Same request as the `uploadNodeFile` mutation (`POST dataflow/node/file`,
 * multipart "file", the base query's Bearer token), but sent with
 * XMLHttpRequest because fetch can't report upload progress.
 *
 * `onProgress` gets 0–100 for the browser sending the file to trex. Storing
 * it happens after that, so the caller should stay in "uploading" until this
 * promise resolves.
 *
 * `signal` cancels the upload. That only stops the file being stored while it
 * is still being sent (below 100%): once trex has the whole file, storing it
 * carries on whatever the browser does.
 */
export async function uploadNodeFileWithProgress(
  nodeId: string,
  file: File,
  onProgress: (percent: number) => void,
  signal?: AbortSignal
): Promise<void> {
  if (signal?.aborted) throw new UploadCancelledError();
  const token = pluginMetadata ? await pluginMetadata.getToken() : null;
  // Cancelled while the token was loading: the abort listener below would come too late.
  if (signal?.aborted) throw new UploadCancelledError();

  const formData = new FormData();
  formData.append("file", file);

  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    // Relative, like the base query's "jobplugins/" base URL, so it resolves the same way.
    xhr.open("POST", `jobplugins/dataflow/node/file?nodeId=${encodeURIComponent(nodeId)}`);
    if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        onProgress(Math.min(100, Math.round((event.loaded / event.total) * 100)));
      }
    };
    xhr.onload = () =>
      xhr.status >= 200 && xhr.status < 300
        ? resolve()
        : reject(new Error(`Upload failed with status ${xhr.status}: ${xhr.responseText}`));
    xhr.onerror = () => reject(new Error("Upload failed: network error"));
    xhr.onabort = () => reject(new UploadCancelledError());
    signal?.addEventListener("abort", () => xhr.abort(), { once: true });

    xhr.send(formData);
  });
}
