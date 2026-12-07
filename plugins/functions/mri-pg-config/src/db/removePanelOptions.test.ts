import { removePanelOptions } from "./migrations/20261207120000_remove_PA_config_atlas_panel_options.ts";

function assert(cond: boolean, msg: string) {
    if (!cond) throw new Error(msg);
}

Deno.test("removes both flags, keeps other options and key order", () => {
    const data = JSON.stringify({
        filtercards: [{ source: "patient" }],
        panelOptions: { addToCohorts: true, usePaAtlas: false, atlasCohortDefinition: true, inclusionReport: false },
        chartOptions: { initialChart: "stacked" },
    });
    const result = removePanelOptions(data);
    assert(result !== null, "should rewrite");
    const config = JSON.parse(result!);
    assert(JSON.stringify(config.panelOptions) === JSON.stringify({ addToCohorts: true, inclusionReport: false }), "panelOptions");
    assert(Object.keys(config).join() === "filtercards,panelOptions,chartOptions", "top-level key order");
});

Deno.test("removes a single flag", () => {
    const result = removePanelOptions(JSON.stringify({ panelOptions: { usePaAtlas: true } }));
    assert(result === JSON.stringify({ panelOptions: {} }), "usePaAtlas only");
});

Deno.test("returns null when nothing to remove", () => {
    assert(removePanelOptions(JSON.stringify({ panelOptions: { addToCohorts: true } })) === null, "no flags");
    assert(removePanelOptions(JSON.stringify({ filtercards: [] })) === null, "no panelOptions");
    assert(removePanelOptions(JSON.stringify({ panelOptions: null })) === null, "null panelOptions");
});
