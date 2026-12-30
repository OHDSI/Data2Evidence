import memoize from "lodash/memoize";

export const getFileSizeDisplay = memoize((fileSizeInBytes: number) => {
  const fileUnits = ["B", "KB", "MB", "GB"];

  let fileSize: number = fileSizeInBytes;
  let i = 0;
  while (fileSize > 900) {
    fileSize = fileSize / 1024;
    i++;
  }
  // One decimal from MB up, as in the design: 18.4 MB, but 25 MB and 900 KB.
  return `${Number(fileSize.toFixed(i >= 2 ? 1 : 0))} ${fileUnits[i]}`;
});

export const getFileExtension = memoize((filename?: string) => {
  return filename?.slice(((filename?.lastIndexOf(".") - 1) >>> 0) + 2) || "";
});
