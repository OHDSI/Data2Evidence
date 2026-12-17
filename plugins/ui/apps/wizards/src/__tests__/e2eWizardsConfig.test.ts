import { existsSync, readFileSync } from "fs";
import path from "path";

/**
 * The Atlas wizard e2e test loads its own copy of wizards-config.json, because
 * its Docker image holds only tests/e2e. This keeps the copy equal to the file
 * the app ships with.
 */
const repoRoot = path.resolve(__dirname, "../../../../../..");
const source = path.join(repoRoot, "plugins/ui/apps/wizards/wizards-config.json");
const e2eDir = path.join(repoRoot, "tests/e2e");
const e2eCopy = path.join(e2eDir, "tests/19-atlas/wizards-config.json");

// A build from plugins/ui alone (Dockerfile.build) has no tests/e2e to compare with.
describe.skipIf(!existsSync(e2eDir))("e2e copy of wizards-config.json", () => {
  it("matches the app's wizards-config.json", () => {
    expect(existsSync(e2eCopy), `${e2eCopy} is missing`).toBe(true);
    expect(
      readFileSync(e2eCopy, "utf8"),
      "tests/e2e/tests/19-atlas/wizards-config.json differs: copy plugins/ui/apps/wizards/wizards-config.json over it",
    ).toBe(readFileSync(source, "utf8"));
  });
});
