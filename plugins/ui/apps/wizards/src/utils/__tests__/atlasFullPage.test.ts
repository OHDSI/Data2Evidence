import { describe, expect, it } from "vitest";
import { isAtlasFullPage } from "../atlasFullPage";

describe("isAtlasFullPage", () => {
  it("is false outside Atlas", () => {
    expect(isAtlasFullPage({})).toBe(false);
    expect(isAtlasFullPage({ isAtlas: false })).toBe(false);
  });

  it("is false when Atlas mounts the Wizard inside one of its pages", () => {
    expect(isAtlasFullPage({ isAtlas: true, hostContext: { surface: "analysis-tabs", itemId: "wizards" } })).toBe(
      false,
    );
  });

  it("is true when Atlas opens the Wizard as its own page", () => {
    expect(isAtlasFullPage({ isAtlas: true })).toBe(true);
  });

  it("is true when the host context names no surface", () => {
    expect(isAtlasFullPage({ isAtlas: true, hostContext: { sourceKey: "ds-1" } })).toBe(true);
  });
});
