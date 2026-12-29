// The user-worker and server database managers expose the same synchronous API.
// A translation error must never retry on a different backend.
export interface SqlRenderModule {
  translateFrom(sql: string, source: string, target: string, options?: object): string;
  reinitialize?(): Promise<void>;
}

interface TrexRuntime {
  databaseManager(): { sqlrender?: SqlRenderModule & { version(): string } };
}

export async function selectSqlRender(
  backend: string,
  trex: TrexRuntime | undefined,
  loadWasm: () => Promise<SqlRenderModule>,
) {
  if (!["auto", "native", "wasm"].includes(backend)) {
    throw new Error("SQLRENDER_BACKEND must be auto, native or wasm");
  }
  if (backend !== "wasm") {
    const native = trex?.databaseManager?.()?.sqlrender;
    if (native) {
      // Resolve the ABI at load time, before a query uses the translator.
      const revision = native.version();
      return { translator: native, backend: "native", revision };
    }
    if (backend === "native") throw new Error("Trex SQLRender API unavailable");
  }
  // Compatibility for standalone Deno and images predating the runtime API.
  return { translator: await loadWasm(), backend: "wasm", revision: undefined };
}

export function loadBackend() {
  const runtime = (globalThis as typeof globalThis & { Trex?: TrexRuntime }).Trex;
  return selectSqlRender(
    Deno.env.get("SQLRENDER_BACKEND")?.trim().toLowerCase() || "auto",
    runtime,
    () => import("../../../sqlrender-rs/index.js"),
  );
}
