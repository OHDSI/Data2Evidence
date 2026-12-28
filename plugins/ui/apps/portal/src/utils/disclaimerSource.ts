import { ConfigTypes } from "../constant";

export enum DisclaimerSource {
  ATLAS = "atlas",
  CUSTOM = "custom",
}

type Configs = { [key: string]: string | undefined };

export const resolveDisclaimerSource = (configs: Configs): DisclaimerSource => {
  const source = configs[ConfigTypes.DISCLAIMER_SOURCE];
  if (source === DisclaimerSource.ATLAS || source === DisclaimerSource.CUSTOM) return source;
  return configs[ConfigTypes.DISCLAIMER_DISPLAY] === "1" && configs[ConfigTypes.DISCLAIMER]?.trim()
    ? DisclaimerSource.CUSTOM
    : DisclaimerSource.ATLAS;
};

type DisclaimerFields = Partial<Record<ConfigTypes.DISCLAIMER_SOURCE | ConfigTypes.DISCLAIMER_DISPLAY, string>>;

// True while an instance without a saved source still defers to Atlas's own licence setting.
export const keepsAtlasDisclaimerSetting = (
  configs: Configs,
  formData: DisclaimerFields,
  savedFormData: DisclaimerFields,
) =>
  !configs[ConfigTypes.DISCLAIMER_SOURCE] &&
  formData[ConfigTypes.DISCLAIMER_SOURCE] === savedFormData[ConfigTypes.DISCLAIMER_SOURCE] &&
  formData[ConfigTypes.DISCLAIMER_DISPLAY] === savedFormData[ConfigTypes.DISCLAIMER_DISPLAY];
