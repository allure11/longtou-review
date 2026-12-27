"""路径与工作区。"""

from __future__ import annotations

import os
from pathlib import Path

PACKAGE_ROOT = Path(__file__).resolve().parent
REPO_ROOT = PACKAGE_ROOT.parent.parent
FIXTURE_DIR = REPO_ROOT / "fixtures"


def workspace_dir() -> Path:
    raw = os.environ.get("FUPAN_HOME")
    if raw:
        path = Path(raw).expanduser().resolve()
    else:
        path = (Path.cwd() / "data").resolve()
    path.mkdir(parents=True, exist_ok=True)
    (path / "reviews").mkdir(parents=True, exist_ok=True)
    (path / "exports").mkdir(parents=True, exist_ok=True)
    return path


def reviews_dir() -> Path:
    return workspace_dir() / "reviews"


def exports_dir() -> Path:
    return workspace_dir() / "exports"


def template_path() -> Path:
    env = os.environ.get("FUPAN_TEMPLATE")
    if env:
        return Path(env).expanduser().resolve()
    candidate = FIXTURE_DIR / "炒股复盘-标准模板.xlsx"
    if candidate.exists():
        return candidate
    raise FileNotFoundError("找不到标准模板。请设置 FUPAN_TEMPLATE，或把模板放到 fixtures/。")


def seat_table_path() -> Path:
    env = os.environ.get("FUPAN_SEATS")
    if env:
        return Path(env).expanduser().resolve()
    candidate = FIXTURE_DIR / "游资营业部对照表_20261111.xlsx"
    if candidate.exists():
        return candidate
    raise FileNotFoundError("找不到游资营业部对照表。请设置 FUPAN_SEATS。")
