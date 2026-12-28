// Stage shared shell sources into an isolated Bun workspace. Never write to
// plugins/ui or package these source files in the published Trex plugin.
import { cpSync, mkdirSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { basename, join } from "node:path";

const root = fileURLToPath(new URL("../", import.meta.url));
const shared = join(root, "../../plugins/ui");
const options = {
  recursive: true,
  filter: path => ![".env", ".env.local", "node_modules", "dist", ".devServer", ".nx", ".git"].includes(basename(path))
};
for (const name of ["libs/portal-plugin", "libs/portal-components", "libs/ui-react", "apps/portal", "patches"]) {
  const destination = join(root, name);
  rmSync(destination, { recursive: true, force: true });
  mkdirSync(destination, { recursive: true });
  cpSync(join(shared, name), destination, options);
}
cpSync(join(root, "portal"), join(root, "apps/portal"), options);
