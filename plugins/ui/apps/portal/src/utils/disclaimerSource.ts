import { ConfigTypes } from "../constant";

export enum DisclaimerSource {
  ATLAS = "atlas",
  CUSTOM = "custom",
}

export const resolveDisclaimerSource = (configs: { [key: string]: string | undefined }): DisclaimerSource => {
  const source = configs[ConfigTypes.DISCLAIMER_SOURCE];
  if (source === DisclaimerSource.ATLAS || source === DisclaimerSource.CUSTOM) return source;
  return configs[ConfigTypes.DISCLAIMER_DISPLAY] === "1" && configs[ConfigTypes.DISCLAIMER]?.trim()
    ? DisclaimerSource.CUSTOM
    : DisclaimerSource.ATLAS;
};
