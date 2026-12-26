"""Exercise the real npm lifecycle and compare every shipped upstream file."""

import io
import subprocess
import tarfile
import tempfile
import unittest
from pathlib import Path

from artifacts import HERE, PACKAGES, verify
from deployment import ARCHIVES


class BridgeTest(unittest.TestCase):
    def test_release_payloads(self):
        for package in PACKAGES:
            group = (
                package.removeprefix("sibyl-").removesuffix("-flow").replace("-", "_")
            )
            source = HERE.parents[2] / "plugins/flows" / group
            payload, _ = verify(package, ARCHIVES)
            with tempfile.TemporaryDirectory() as tmp:
                subprocess.run(
                    ["npm", "pack", "--silent", "--pack-destination", tmp],
                    cwd=source,
                    check=True,
                )
                self.assertFalse((source / ".sibyl-staged").exists())
                self.assertFalse((source / "flows").exists())
                with (
                    tarfile.open(next(Path(tmp).glob("*.tgz"))) as actual,
                    tarfile.open(fileobj=io.BytesIO(payload)) as expected,
                ):
                    for item in expected.getmembers():
                        if item.isfile() and item.name != "package/package.json":
                            self.assertEqual(
                                actual.extractfile(item.name).read(),
                                expected.extractfile(item).read(),
                                item.name,
                            )


if __name__ == "__main__":
    unittest.main()
