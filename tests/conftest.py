import os
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

_DATA = tempfile.mkdtemp(prefix="taskos_test_")
os.environ["TASKOS_DATA_DIR"] = _DATA  # must be set before backend.core.config is imported
os.environ.setdefault("ANTHROPIC_API_KEY", "")

import pytest  # noqa: E402

from backend.core.database import reset_engine_for_tests  # noqa: E402


@pytest.fixture(autouse=True)
def fresh_db(tmp_path, monkeypatch):
    """Each test gets its own SQLite DB + data dir."""
    from backend.core import config

    new_settings = config.Settings(data_dir=tmp_path)
    monkeypatch.setattr(config, "settings", new_settings)
    for mod in list(sys.modules.values()):
        if mod and getattr(mod, "settings", None) is not None and mod.__name__.startswith("backend"):
            monkeypatch.setattr(mod, "settings", new_settings, raising=False)
    reset_engine_for_tests()
    yield tmp_path
    reset_engine_for_tests()
