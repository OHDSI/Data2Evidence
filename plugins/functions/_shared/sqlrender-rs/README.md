# SQLRender backends for D2E

The shared HANA translator reads `SQL_TRANSLATOR`. The default `legacy` mode
uses the regex translator without initializing either Rust backend. In `shadow`
and `sqlrender-rs` modes, `SQLRENDER_BACKEND` selects the implementation at worker startup.

| Backend | Behavior |
| --- | --- |
| `auto` (default) | Prefer `Trex.databaseManager().sqlrender`. Use WASM for older images and standalone Deno without the API. |
| `native` | Require the Trex extension. A missing API or failed version check reports a load failure. |
| `wasm` | Force the vendored backend for rollback. |

A native translation failure never retries the query through WASM. Load events
include the backend and native revision. Check for `backend=native` during rollout.

## Cutover

Update the released Trex image tags and digests together in `services/trex/Dockerfile.v2`,
`docker-compose-devx.yml` and `.github/workflows/docker-build-push.yaml`.
Run the SQL translator shadow workflow with the new images and verify native loading,
HTTP results and redacted errors. Keep the rollback package until all supported images
expose the native API. Removing it also requires switching standalone Deno CI to
the native test adapter and dropping the WASM recovery test.

To compare the two backends locally, build a trusted Trex checkout with
`make configure && make debug` in `plugins/sqlrender`. From the D2E root run

```sh
preload=/path/to/trex/plugins/sqlrender/tests/preload.ts
deno run --no-config --allow-read --allow-env --allow-ffi --preload "$preload" .github/sql-translator/native-parity.ts
cd plugins/functions/analytics-svc
SQLRENDER_BACKEND=native deno test --allow-ffi --preload "$preload" $(node -p "require('./deno.json').tasks['test:ci'].slice(10)")
```

## Vendored WASM fallback

`shadow` is safe to enable. `sqlrender-rs` is not yet safe to enable globally: `SQL_TRANSLATOR`
is in the shared function env, and catalog/config queries (`%s` placeholders, HANA system views)
fail until they move out of translation, as do statements with constructs
sqlrender-rs does not map yet.

- Source: https://github.com/p-hoffmann/sqlrender-rs, branch `main`, commit
  `7b85c9f7a8738159cd9a86a30769d8fb41a7094d`
- Built by the `wasm` workflow, run 51489746705 (artifact `sqlrender-wasm-package`)
- `sqlrender_wasm_bg.wasm` SHA-256 (before compression):
  `7b46fe71b1fbbecd8b9a7981edf0ccd0adce007606bfc9dfe86ec94cf86ad15f`
- API: `translateFrom(sql, "hana", target, { schemaPlaceholders, paramStyle, paramTypes })`,
  errors are `SqlRenderError { kind, message, construct? }`; see `index.d.ts` and
  `bindings/wasm/README.md` upstream.

Differences from the artifact:

- The 40 MB `sqlrender_wasm_bg.wasm` is embedded in `sqlrender_wasm_bg.wasm.gz.js` as a base64
  string of its gzip (`gzip -9 -n`). A plain file next to the code is not enough: trex bundles
  each function's module graph (in memory, under `/var/tmp/sb-compile-trex/...`), and only
  imported modules are in it, so a file read relative to `import.meta.url` fails in a worker.
- `compile()` in `index.js` imports that module, decodes and decompresses it with
  `DecompressionStream("gzip")` before compiling (`index.js.patch`).
- `reinitialize()` installs the spare only once when several callers await it (`index.js.patch`;
  without it a second caller installs `null` and every later translation throws).
- The artifact's `README.md`, `package.json` and `sqlrender_wasm_bg.wasm.d.ts` are left out.

## Refreshing

```sh
gh run list -R p-hoffmann/sqlrender-rs -b main --workflow wasm -L 5
gh run download <run id> -R p-hoffmann/sqlrender-rs -n sqlrender-wasm-package -D <dir>
./refresh.sh <dir>
```

`refresh.sh` copies the files, compresses and embeds the module, applies `index.js.patch` and prints the
module's SHA-256. Update the commit, run id and SHA-256 above, then run `deno task test:ci` in
`analytics-svc` (it covers the adapter and the corpus subset).
