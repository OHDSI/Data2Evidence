import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// The explorer is honest only while its vue and vuetify agree with the
// application. This property is silent when it breaks, so assert it.

const libRoot = fileURLToPath(new URL("../../", import.meta.url));

function readManifest(relativePath: string): Record<string, any> {
  return JSON.parse(readFileSync(resolve(libRoot, relativePath), "utf8"));
}

const library = readManifest("package.json");
const explorer = readManifest("explorer/package.json");
const app = readManifest("../../subplugins/patient-analytics/package.json");

const minorOf = (range: string): string =>
  range
    .replace(/^[^\d]*/, "")
    .split(".")
    .slice(0, 2)
    .join(".");

describe("explorer matches the application", () => {
  it("uses the same vuetify version", () => {
    const versions = [
      app.dependencies.vuetify,
      library.devDependencies.vuetify,
      explorer.devDependencies.vuetify,
    ];
    expect(new Set(versions).size).toBe(1);
  });

  it("uses the same vue minor version as the application", () => {
    expect(minorOf(explorer.devDependencies.vue)).toBe(
      minorOf(app.dependencies.vue),
    );
  });

  it("satisfies the library peer ranges", () => {
    expect(library.peerDependencies.vue).toMatch(/^\^3\.5/);
    expect(minorOf(explorer.devDependencies.vue)).toMatch(/^3\.5/);
    expect(minorOf(app.dependencies.vue)).toMatch(/^3\.5/);
  });
});
