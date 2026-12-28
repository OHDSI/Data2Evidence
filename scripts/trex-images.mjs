// Keep standalone Docker and Compose builds usable without a pre-build step.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = new URL("../", import.meta.url);
const read = file => readFileSync(new URL(file, root), "utf8");
const { version, ...digests } = JSON.parse(read("services/trex/images.json"));
if (typeof version !== "string" || !/^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/.test(version)) {
  throw Error("Expected a Trex release version without the v prefix");
}
const files = new Map();
function pin(file, pattern, variant) {
  const digest = digests[variant];
  if (!/^sha256:[a-f0-9]{64}$/.test(digest)) throw Error("Invalid digest for " + variant);
  const ref = (variant === "production" ? "prod-" : "") + version + "@" + digest;
  const source = files.get(file) ?? read(file);
  if (source.match(pattern)?.length !== 1) throw Error("Expected one " + variant + " pin in " + file);
  files.set(file, source.replace(pattern, (_, prefix) => prefix + ref));
}

pin("services/trex/Dockerfile.v2", /^(ARG TREXSQL_REF=)\S+/gm, "production");
pin("docker-compose-devx.yml", /^( *TREXSQL_REF: \$\{TREXSQL_REF:-)[^}\s]+(?=})/gm, "devx");
pin("docker-compose-devx.yml", /^( *image: ghcr\.io\/ohdsi\/trex-studio:)\S+/gm, "studio");
pin(".github/workflows/docker-build-push.yaml", /^( +TREXSQL_REF=)\S+/gm, "devx");

for (const [file, updated] of files) {
  if (read(file) === updated) continue;
  if (process.argv[2] === "--write") {
    writeFileSync(fileURLToPath(new URL(file, root)), updated);
  } else {
    console.error(file + " has stale Trex pins. Run node scripts/trex-images.mjs --write");
    process.exitCode = 1;
  }
}
