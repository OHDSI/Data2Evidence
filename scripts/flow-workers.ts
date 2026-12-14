// Optional flow workers (compose profiles) start by default. A worker is left
// out when its CLI flag is negated (--no-<name>) or its env key is "false",
// read from the process environment first, then the env file.
export function flowWorkerEnabled(
  flag: boolean | undefined,
  envKey: string,
  env: Record<string, string | undefined>,
  envFile: Record<string, string>,
): boolean {
  if (flag === false) return false;
  const value = env[envKey] ?? envFile[envKey];
  return !["false", "0", "no", "off"].includes(value?.trim().toLowerCase() ?? "");
}
