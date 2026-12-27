#!/usr/bin/env python3
"""把已完成的复盘工作簿抽成应用种子数据。不改原始数字。"""

from __future__ import annotations

import json
from pathlib import Path

import openpyxl
from openpyxl.worksheet.formula import ArrayFormula

ROOT = Path(__file__).resolve().parents[1]
FIXTURES = ROOT / "fixtures"
OUT = ROOT / "seed" / "reviews.json"

THERMO_FIELDS = [
    "date",
    "turnover",
    "limitUp",
    "touch",
    "brokenFormula",
    "sealFormula",
    "limitDown",
    "limitPremium",
    "boardPremium",
    "boardCount",
    "highest",
    "highestName",
    "nuke",
    "stage",
    "positionFormula",
]


def raw(value):
    if isinstance(value, ArrayFormula):
        text = value.text or ""
        return text if text.startswith("=") else "=" + text
    return value


def formula(value):
    text = raw(value)
    if isinstance(text, str) and text.startswith("="):
        return text
    return None


def read_thermometer(path: Path) -> list[dict]:
    wb = openpyxl.load_workbook(path, data_only=False)
    ws = wb["市场情绪温度计"]
    rows = []
    for r in range(3, ws.max_row + 1):
        date = ws.cell(r, 1).value
        if not date:
            continue
        item = {}
        for idx, field in enumerate(THERMO_FIELDS, start=1):
            value = ws.cell(r, idx).value
            if field in {"brokenFormula", "sealFormula", "positionFormula"}:
                item[field] = formula(value)
            else:
                item[field] = raw(value)
        item["date"] = str(item["date"])[:10]
        rows.append(item)
    wb.close()
    return rows


def read_day(path: Path) -> dict:
    wb = openpyxl.load_workbook(path, data_only=False)
    overview_name = next(name for name in wb.sheetnames if name.endswith("复盘总览"))
    date = overview_name.replace(" 复盘总览", "")
    ladder = wb["连板梯队与主线拆解"]
    auction = wb["早盘竞价弱转强筛选器"]
    overview = wb[overview_name]
    dragon = wb["龙虎榜成色拆解"]

    ladder_rows = []
    for r in range(3, 10):
        ladder_rows.append(
            {
                "height": raw(ladder.cell(r, 1).value),
                "count": raw(ladder.cell(r, 2).value),
                "promotion": raw(ladder.cell(r, 3).value),
                "leaders": raw(ladder.cell(r, 4).value),
                "theme": raw(ladder.cell(r, 5).value),
                "sealType": raw(ladder.cell(r, 6).value),
                "firstSeal": raw(ladder.cell(r, 7).value),
                "turnover": raw(ladder.cell(r, 8).value),
                "amount": raw(ladder.cell(r, 9).value),
                "diagnosis": raw(ladder.cell(r, 10).value),
                "strategy": raw(ladder.cell(r, 11).value),
            }
        )

    auction_rows = []
    note_row = None
    for r in range(3, auction.max_row + 1):
        label = auction.cell(r, 1).value
        if label and str(label).startswith("【"):
            note_row = r
            break
        auction_rows.append(
            {
                "slot": raw(auction.cell(r, 1).value),
                "code": raw(auction.cell(r, 2).value),
                "name": raw(auction.cell(r, 3).value),
                "role": raw(auction.cell(r, 4).value),
                "yesterday": raw(auction.cell(r, 5).value),
                "yesterdayAmount": raw(auction.cell(r, 6).value),
                "hold": raw(auction.cell(r, 7).value),
                "pattern": raw(auction.cell(r, 8).value),
                "auctionChange": raw(auction.cell(r, 9).value),
                "auctionAmount": raw(auction.cell(r, 10).value),
                "ratioFormula": formula(auction.cell(r, 11).value),
                "screenFormula": formula(auction.cell(r, 12).value),
                "confirm": raw(auction.cell(r, 13).value),
                "order": raw(auction.cell(r, 14).value),
                "position": raw(auction.cell(r, 15).value),
                "note": raw(auction.cell(r, 16).value),
            }
        )

    overview_rows = []
    for r in range(1, overview.max_row + 1):
        item = raw(overview.cell(r, 1).value)
        text = raw(overview.cell(r, 2).value)
        if item is None and text is None:
            continue
        overview_rows.append({"item": item or "", "text": text or ""})

    dragon_rows = []
    for r in range(3, dragon.max_row + 1):
        if all(dragon.cell(r, c).value is None for c in range(1, 5)):
            continue
        dragon_rows.append(
            {
                "item": raw(dragon.cell(r, 1).value),
                "confirmed": raw(dragon.cell(r, 2).value),
                "process": raw(dragon.cell(r, 3).value),
                "conclusion": raw(dragon.cell(r, 4).value),
            }
        )

    day = {
        "date": date,
        "ladderTitle": raw(ladder["A1"].value),
        "ladder": ladder_rows,
        "auctionTitle": raw(auction["A1"].value),
        "auction": auction_rows,
        "auctionNote": raw(auction.cell(note_row, 1).value) if note_row else "",
        "overview": overview_rows,
        "dragonTitle": raw(dragon["A1"].value),
        "dragon": dragon_rows,
        "source": path.name,
    }
    wb.close()
    return day


def main() -> None:
    latest = FIXTURES / "炒股复盘12.25.xlsx"
    days = {}
    for name in ("炒股复盘12.23.xlsx", "炒股复盘12.24.xlsx", "炒股复盘12.25.xlsx"):
        day = read_day(FIXTURES / name)
        days[day["date"]] = day
    payload = {
        "thermometerTitle": "A股短线游资情绪温度计与仓位联动跟踪表",
        "thermometer": read_thermometer(latest),
        "days": days,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"wrote {OUT} days={list(days)} thermo={len(payload['thermometer'])}")


if __name__ == "__main__":
    main()
