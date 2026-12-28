import process from "node:process";

// Upload size limit, shared by every upload that uses RESOURCE_UPLOAD_MAX_FILE_SIZE_MB.
export const DEFAULT_MAX_FILE_SIZE_MB = 25;

const BYTES_PER_MB = 1024 * 1024;

export const parseMaxFileSizeBytes = (maxFileSizeMb?: string): number => {
  if (maxFileSizeMb === undefined || maxFileSizeMb.trim() === "") {
    return DEFAULT_MAX_FILE_SIZE_MB * BYTES_PER_MB;
  }
  const value = Number(maxFileSizeMb);
  if (!Number.isFinite(value) || value <= 0) {
    console.warn(
      `Invalid RESOURCE_UPLOAD_MAX_FILE_SIZE_MB "${maxFileSizeMb}"; using ${DEFAULT_MAX_FILE_SIZE_MB} MB.`,
    );
    return DEFAULT_MAX_FILE_SIZE_MB * BYTES_PER_MB;
  }
  return Math.floor(value * BYTES_PER_MB);
};

export const getMaxUploadBytes = (value: string | undefined = process.env.RESOURCE_UPLOAD_MAX_FILE_SIZE_MB): number =>
  parseMaxFileSizeBytes(value);
