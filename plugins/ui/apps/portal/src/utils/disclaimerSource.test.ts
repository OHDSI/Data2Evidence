import { ConfigTypes } from "../constant";
import { DisclaimerSource, keepsAtlasDisclaimerSetting, resolveDisclaimerSource } from "./disclaimerSource";

describe("resolveDisclaimerSource", () => {
  it("uses the saved source", () => {
    expect(resolveDisclaimerSource({ [ConfigTypes.DISCLAIMER_SOURCE]: "custom" })).toBe(DisclaimerSource.CUSTOM);
    expect(
      resolveDisclaimerSource({
        [ConfigTypes.DISCLAIMER_SOURCE]: "atlas",
        [ConfigTypes.DISCLAIMER_DISPLAY]: "1",
        [ConfigTypes.DISCLAIMER]: "Terms",
      }),
    ).toBe(DisclaimerSource.ATLAS);
  });

  it("treats a displayed text saved before the source existed as custom", () => {
    expect(
      resolveDisclaimerSource({ [ConfigTypes.DISCLAIMER_DISPLAY]: "1", [ConfigTypes.DISCLAIMER]: "Terms" }),
    ).toBe(DisclaimerSource.CUSTOM);
  });

  it("defaults to the ATLAS source", () => {
    expect(resolveDisclaimerSource({})).toBe(DisclaimerSource.ATLAS);
    expect(resolveDisclaimerSource({ [ConfigTypes.DISCLAIMER_DISPLAY]: "1", [ConfigTypes.DISCLAIMER]: "  " })).toBe(
      DisclaimerSource.ATLAS,
    );
    expect(
      resolveDisclaimerSource({ [ConfigTypes.DISCLAIMER_DISPLAY]: "0", [ConfigTypes.DISCLAIMER]: "Terms" }),
    ).toBe(DisclaimerSource.ATLAS);
  });
});

describe("keepsAtlasDisclaimerSetting", () => {
  const filled = { [ConfigTypes.DISCLAIMER_SOURCE]: "atlas", [ConfigTypes.DISCLAIMER_DISPLAY]: "1" };

  it("keeps Atlas's setting while an instance without a saved source leaves the disclaimer untouched", () => {
    expect(keepsAtlasDisclaimerSetting({}, filled, filled)).toBe(true);
  });

  it("saves the disclaimer once the admin picks a source or toggles the display", () => {
    expect(keepsAtlasDisclaimerSetting({}, { ...filled, [ConfigTypes.DISCLAIMER_SOURCE]: "custom" }, filled)).toBe(
      false,
    );
    expect(keepsAtlasDisclaimerSetting({}, { ...filled, [ConfigTypes.DISCLAIMER_DISPLAY]: "0" }, filled)).toBe(false);
  });

  it("saves the disclaimer when a source is already saved", () => {
    expect(keepsAtlasDisclaimerSetting({ [ConfigTypes.DISCLAIMER_SOURCE]: "atlas" }, filled, filled)).toBe(false);
  });
});
