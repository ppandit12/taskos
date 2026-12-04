"""Repository adapters keep repo-specific commands out of the pipeline (blueprint §5.1)."""

from __future__ import annotations

from dataclasses import dataclass
from functools import lru_cache
from typing import Any

import yaml

from backend.core.config import PACKAGE_DIR

ADAPTERS_DIR = PACKAGE_DIR / "adapters"
# Track 1 allowlist (participant guide). Only click has an adapter in the MVP.
APPROVED_REPOSITORIES = {
    "click": {"slug": "pallets/click", "language": "Python / pytest", "adapter": True},
    "zod": {"slug": "colinhacks/zod", "language": "TypeScript / Vitest", "adapter": False},
    "jsoncpp": {"slug": "open-source-parsers/jsoncpp", "language": "C++ / CMake / ctest", "adapter": False},
}


@dataclass(frozen=True)
class Adapter:
    raw: dict[str, Any]

    @property
    def name(self) -> str: return self.raw["repository"]["name"]
    @property
    def slug(self) -> str: return self.raw["repository"]["slug"]
    @property
    def url(self) -> str: return self.raw["repository"]["url"]
    @property
    def license(self) -> str: return self.raw["repository"].get("license", "")
    @property
    def default_ref(self) -> str: return self.raw["repository"]["default_ref"]
    @property
    def base_image(self) -> str: return self.raw["environment"]["base_image"]
    @property
    def pytest_version(self) -> str: return self.raw["environment"]["pytest_version"]
    @property
    def workdir(self) -> str: return self.raw["environment"]["workdir"]
    @property
    def source_dir(self) -> str: return self.raw["paths"]["source"]
    @property
    def tests_dir(self) -> str: return self.raw["paths"]["tests"]
    @property
    def changelog(self) -> str: return self.raw["paths"].get("changelog", "CHANGES.md")
    @property
    def install_cmds(self) -> list[list[str]]: return self.raw["commands"]["install"]
    @property
    def test_cmd(self) -> list[str]: return self.raw["commands"]["test"]
    @property
    def harbor(self) -> dict[str, Any]: return self.raw["harbor"]
    @property
    def feature_families(self) -> list[str]: return self.raw.get("feature_families", [])


@lru_cache
def load_adapter(name: str) -> Adapter:
    if name not in APPROVED_REPOSITORIES:
        raise ValueError(f"Repository '{name}' is not on the Track 1 allowlist {sorted(APPROVED_REPOSITORIES)}.")
    path = ADAPTERS_DIR / f"{name}.yaml"
    if not path.exists():
        raise ValueError(f"No adapter implemented for '{name}' yet (MVP supports: click).")
    return Adapter(yaml.safe_load(path.read_text(encoding="utf-8")))
