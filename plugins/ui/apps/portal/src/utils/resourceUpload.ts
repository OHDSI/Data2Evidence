import { isContentValid } from "./resourceContent";

const BYTES_PER_MB = 1024 * 1024;

// Value for <input type="file" accept>, e.g. ".pdf,.csv". Browsers match it
// case-insensitively, so ".CSV" files are still shown.
export const toAcceptAttribute = (allowedExtensions: string[]): string =>
  allowedExtensions.map((ext) => `.${ext}`).join(",");

// "PDF, CSV, JSON" or, with a locale, a list in that language's own style:
// "PDF, CSV, and JSON" (en), "PDF, CSV und JSON" (de), "PDF、CSV和JSON" (zh).
// The portal's own default locale is "default", which means English.
export const formatFileTypeList = (allowedExtensions: string[], locale?: string): string => {
  const types = allowedExtensions.map((ext) => ext.toUpperCase());
  if (!locale) return types.join(", ");
  const listLocale = locale === "default" ? "en" : locale;
  try {
    return new Intl.ListFormat(listLocale, { type: "conjunction" }).format(types);
  } catch {
    return new Intl.ListFormat("en", { type: "conjunction" }).format(types);
  }
};

// "25 MB", or "0.5 MB" for limits that aren't whole megabytes.
export const formatMaxFileSize = (maxFileSizeBytes: number): string => {
  const mb = maxFileSizeBytes / BYTES_PER_MB;
  return `${Number.isInteger(mb) ? mb : Number(mb.toFixed(1))} MB`;
};

export type ResourceFileError = "type" | "name" | "empty" | "corrupted" | "size";

// A file name may only use English letters, digits, spaces, "-", "_", "." and
// brackets "(" ")", as on the backend (the storage service refuses many other
// characters).
const ALLOWED_FILE_NAME = /^[A-Za-z0-9 _.()-]+$/;

export const isFileNameAllowed = (fileName: string): boolean => ALLOWED_FILE_NAME.test(fileName);

type UploadRules = { allowedExtensions: string[]; maxFileSizeBytes: number };

const getExtension = (fileName: string): string => {
  const lastDot = fileName.lastIndexOf(".");
  return lastDot > 0 ? fileName.slice(lastDot + 1).toLowerCase() : "";
};

// Checks a file against the upload rules in order (extension, empty, content,
// size), so a file of the wrong type only ever gets the type error. `content`
// is the start of the file, up to the size limit. Mirrors the backend check in
// plugins/functions/portal/src/dataset/resource/resource-upload.validation.ts.
export const validateResourceFile = (
  file: { name: string; size: number },
  config: UploadRules,
  content: Uint8Array
): ResourceFileError | undefined => {
  const extension = getExtension(file.name);
  if (!config.allowedExtensions.includes(extension)) return "type";
  if (!isFileNameAllowed(file.name)) return "name";
  if (file.size === 0) return "empty";
  if (!isContentValid(content, extension)) return "corrupted";
  if (file.size > config.maxFileSizeBytes) return "size";
  return undefined;
};

// Reads at most `maxBytes` from the start of a file. FileReader rather than
// Blob.arrayBuffer() so it also works in the test environment.
const readFileStart = (file: Blob, maxBytes: number): Promise<Uint8Array> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(file.slice(0, maxBytes));
  });

// Checks a picked file. Only reads the file when the cheap checks pass.
export const checkResourceFile = async (file: File, config: UploadRules): Promise<ResourceFileError | undefined> => {
  if (!config.allowedExtensions.includes(getExtension(file.name)) || !isFileNameAllowed(file.name) || file.size === 0) {
    return validateResourceFile(file, config, new Uint8Array());
  }
  return validateResourceFile(file, config, await readFileStart(file, config.maxFileSizeBytes));
};
