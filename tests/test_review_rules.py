import json
from pathlib import Path

import openpyxl
from openpyxl.worksheet.formula import ArrayFormula

from fupan.formulas import evaluate_workbook

ROOT = Path(__file__).resolve().parents[1]


def test_formula_results_match_completed_reviews():
    for name in ("炒股复盘12.23.xlsx", "炒股复盘12.24.xlsx", "炒股复盘12.25.xlsx"):
        path = ROOT / "fixtures" / name
        formulas = openpyxl.load_workbook(path, data_only=False)
        cached = openpyxl.load_workbook(path, data_only=True)
        values = evaluate_workbook(formulas)
        checked = 0
        for sheet in formulas.sheetnames:
            for row in formulas[sheet].iter_rows():
                for cell in row:
                    value = cell.value
                    is_formula = isinstance(value, ArrayFormula) or (
                        isinstance(value, str) and value.startswith("=")
                    )
                    if not is_formula:
                        continue
                    checked += 1
                    got = values[(sheet, cell.coordinate)]
                    expected = cached[sheet][cell.coordinate].value
                    if isinstance(got, (int, float)) and isinstance(expected, (int, float)):
                        assert abs(float(got) - float(expected)) < 1e-8, (name, sheet, cell.coordinate)
                    else:
                        assert got == expected or (got in ("", None) and expected in ("", None))
        assert checked > 100
        formulas.close()
        cached.close()


def test_seed_keeps_history_and_ladder_sum():
    seed = json.loads((ROOT / "seed" / "reviews.json").read_text(encoding="utf-8"))
    dates = [row["date"] for row in seed["thermometer"]]
    assert dates[0] == "2026-10-28"
    assert dates[-1] == "2026-12-25"
    assert dates == sorted(dates)
    assert len(dates) == len(set(dates))
    day = seed["days"]["2026-12-25"]
    total = sum(int(row["count"]) for row in day["ladder"])
    thermo = next(row for row in seed["thermometer"] if row["date"] == "2026-12-25")
    assert total == thermo["limitUp"] == 24
    assert thermo["brokenFormula"].startswith("=")
    assert thermo["sealFormula"].startswith("=")
    assert thermo["positionFormula"].startswith("=")
    assert day["auction"][0]["ratioFormula"].startswith("=")
    assert "待录入" in day["auction"][0]["screenFormula"] or day["auction"][0]["screenFormula"].startswith("=")


def test_previous_day_auction_formulas_match_1224_file():
    path = ROOT / "fixtures" / "炒股复盘12.24.xlsx"
    formulas = openpyxl.load_workbook(path, data_only=False)
    cached = openpyxl.load_workbook(path, data_only=True)
    values = evaluate_workbook(formulas)
    sheet = "早盘竞价弱转强筛选器"
    assert values[(sheet, "L4")] == cached[sheet]["L4"].value
    assert abs(values[(sheet, "K3")] - cached[sheet]["K3"].value) < 1e-9
    formulas.close()
    cached.close()
