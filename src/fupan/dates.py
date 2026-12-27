"""交易日解析与文件命名。"""

from __future__ import annotations

import re
from datetime import date, datetime, timedelta

DATE_RE = re.compile(r"^(\d{4})-(\d{1,2})-(\d{1,2})$")
SHORT_RE = re.compile(r"^(\d{1,2})[./-](\d{1,2})$")


def parse_trade_date(value: str, default_year: int | None = None) -> date:
    text = str(value).strip()
    matched = DATE_RE.match(text)
    if matched:
        return date(int(matched.group(1)), int(matched.group(2)), int(matched.group(3)))
    short = SHORT_RE.match(text)
    if short:
        year = default_year or date.today().year
        return date(year, int(short.group(1)), int(short.group(2)))
    for fmt in ("%Y/%m/%d", "%Y.%m.%d"):
        try:
            return datetime.strptime(text, fmt).date()
        except ValueError:
            continue
    raise ValueError(f"无法解析交易日：{value}。请使用 YYYY-MM-DD，例如 2026-12-25。")


def iso(value: date | str) -> str:
    if isinstance(value, date):
        return value.isoformat()
    return parse_trade_date(value).isoformat()


def export_filename(value: date | str) -> str:
    day = value if isinstance(value, date) else parse_trade_date(value)
    return f"炒股复盘{day.month}.{day.day:02d}.xlsx"


def overview_sheet_name(value: date | str) -> str:
    day = value if isinstance(value, date) else parse_trade_date(value)
    return f"{day.isoformat()} 复盘总览"


def weekday_gaps(previous: date, current: date) -> list[str]:
    """返回 previous 与 current 之间缺失的工作日（不含两端）。节假日无法从文件判断。"""
    missing: list[str] = []
    cursor = previous + timedelta(days=1)
    while cursor < current:
        if cursor.weekday() < 5:
            missing.append(cursor.isoformat())
        cursor += timedelta(days=1)
    return missing
