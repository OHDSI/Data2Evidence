import { ConfigTypes } from "../constant";
import { DisclaimerSource, resolveDisclaimerSource } from "./disclaimerSource";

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
