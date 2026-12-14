#!/usr/bin/env python3
"""
Remove node_modules from bundled plugin functions that run from an eszip.

trex loads a function from its `eszip` when the manifest names one, and the
eszip already embeds the function's npm packages, so the node_modules beside
it is never read. A function dir keeps its node_modules unless every manifest
entry under it has an eszip present on disk.

Usage: prune-function-node-modules.py <bundled-plugins dir>
"""
import json
import os
import shutil
import sys


def function_entries(manifest: dict):
    functions = (manifest.get("trex") or {}).get("functions") or {}
    for entries in functions.values():
        if isinstance(entries, list):
            for entry in entries:
                if isinstance(entry, dict) and entry.get("function"):
                    yield entry


def prune_plugin(plugin_dir: str) -> int:
    try:
        with open(os.path.join(plugin_dir, "package.json")) as f:
            manifest = json.load(f)
    except (OSError, ValueError):
        return 0

    # Functions sharing a top-level dir share its node_modules.
    bundled: dict[str, bool] = {}
    for entry in function_entries(manifest):
        root = entry["function"].strip("/").split("/")[0]
        eszip = entry.get("eszip")
        has_eszip = bool(eszip) and os.path.isfile(
            os.path.join(plugin_dir, eszip.lstrip("/"))
        )
        bundled[root] = bundled.get(root, True) and has_eszip

    removed = 0
    for root, all_bundled in sorted(bundled.items()):
        node_modules = os.path.join(plugin_dir, root, "node_modules")
        if all_bundled and os.path.isdir(node_modules):
            shutil.rmtree(node_modules)
            print(f"pruned {node_modules}")
            removed += 1
    return removed


def main() -> None:
    base = sys.argv[1]
    removed = sum(
        prune_plugin(os.path.join(base, name)) for name in sorted(os.listdir(base))
    )
    print(f"pruned node_modules of {removed} eszip-bundled function dirs")


if __name__ == "__main__":
    main()
