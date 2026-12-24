# sqlrender-rs (WebAssembly), vendored

The SQL translator used by `alp-base-utils/src/helpers/hanaTranslation.ts` when
`SQL_TRANSLATOR` is `shadow` or `sqlrender-rs`. It is loaded only in those modes.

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

This copy will be replaced by the published package once there is one.

## Refreshing

```sh
gh run list -R p-hoffmann/sqlrender-rs -b main --workflow wasm -L 5
gh run download <run id> -R p-hoffmann/sqlrender-rs -n sqlrender-wasm-package -D <dir>
./refresh.sh <dir>
```

`refresh.sh` copies the files, compresses and embeds the module, applies `index.js.patch` and prints the
module's SHA-256. Update the commit, run id and SHA-256 above, then run `deno task test:ci` in
`analytics-svc` (it covers the adapter and the corpus subset).
