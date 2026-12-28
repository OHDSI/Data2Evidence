"""Report public PyPI and npm releases in Pixi and Deno locks to OSV."""

import json
import re
import subprocess
import sys
from collections import defaultdict
from pathlib import Path
from urllib.request import Request, urlopen

import yaml


def packages(path):
    if path.name == "pixi.lock":
        lock = yaml.load(path.read_text(), Loader=yaml.CSafeLoader)
        for item in lock["packages"]:
            if str(item.get("pypi", "")).startswith("https://files.pythonhosted.org/"):
                yield "PyPI", item["name"], str(item["version"])
    else:
        lock = json.loads(path.read_text())
        if lock["version"] not in ("3", "4", "5"):
            raise ValueError(f"Unknown Deno lock format in {path}")
        for key in lock.get("packages", lock).get("npm", {}):
            # Deno appends resolved peer dependencies after the version.
            match = re.fullmatch(r"(.+?)@(\d[^_]*)(?:_.*)?", key)
            if not match:
                raise ValueError(f"Unexpected npm key in {path}: {key}")
            yield "npm", *match.groups()


def main():
    paths = subprocess.check_output(["git", "ls-files", "*pixi.lock", "*deno.lock"], text=True)
    sources = defaultdict(set)
    for path in paths.splitlines():
        for package in packages(Path(path)):
            sources[package].add(path)
    if {p[0] for p in sources} != {"npm", "PyPI"}:
        raise ValueError("Incomplete dependency inventory")
    print(f"Checked {len(sources)} distinct package versions across {len(paths.splitlines())} locks.")
    if "--offline" in sys.argv:
        return

    print("\n| Ecosystem | Package | Version | OSV records | Files |\n|---|---|---|---|---|")
    keys = sorted(sources)
    for start in range(0, len(keys), 200):
        batch = keys[start:start + 200]
        queries = [{"package": {"ecosystem": e, "name": n}, "version": v} for e, n, v in batch]
        request = Request("https://api.osv.dev/v1/querybatch", json.dumps({"queries": queries}).encode(),
                          {"Content-Type": "application/json"})
        with urlopen(request, timeout=60) as response:
            results = json.load(response)["results"]
        for key, result in zip(batch, results, strict=True):
            if result.get("next_page_token"):
                raise RuntimeError(f"Truncated OSV results for {key}")
            if result.get("vulns"):
                ecosystem, name, version = key
                count = len(result["vulns"])
                link = f"https://osv.dev/list?q={name}&ecosystem={ecosystem}"
                print(f"| {ecosystem} | [{name}]({link}) | {version} | {count} | {len(sources[key])} |")


if __name__ == "__main__":
    main()
