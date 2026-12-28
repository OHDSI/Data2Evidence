import { existsSync, readFileSync } from "fs";
import path from "path";

const repoRoot = path.resolve(__dirname, "../../../../../..");
const source = path.join(repoRoot, "plugins/atlas/subplugins/wizards/wizards-config.json");
const e2eDir = path.join(repoRoot, "tests/e2e");
const e2eCopy = path.join(e2eDir, "tests/19-atlas/wizards-config.json");

describe.skipIf(!existsSync(e2eDir))("e2e copy of wizards-config.json", () => {
  it("matches the app's wizards-config.json", () => {
    expect(existsSync(e2eCopy), `${e2eCopy} is missing`).toBe(true);
    expect(
      readFileSync(e2eCopy, "utf8"),
      "tests/e2e/tests/19-atlas/wizards-config.json differs: copy plugins/atlas/subplugins/wizards/wizards-config.json over it",
    ).toBe(readFileSync(source, "utf8"));
  });
});
