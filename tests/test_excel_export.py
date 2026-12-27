import os
import subprocess
from pathlib import Path

import openpyxl
from openpyxl.worksheet.formula import ArrayFormula

ROOT = Path(__file__).resolve().parents[1]
BINARY = ROOT / "src-tauri" / "target" / "debug" / "longtou-review"
SOURCE = ROOT / "fixtures" / "炒股复盘12.25.xlsx"


def formula_text(value):
    if isinstance(value, ArrayFormula):
        text = value.text or ""
        return text if str(text).startswith("=") else "=" + str(text)
    if isinstance(value, str) and value.startswith("="):
        return value
    return None


def same_value(left, right):
    if isinstance(left, (int, float)) and isinstance(right, (int, float)):
        return abs(float(left) - float(right)) < 1e-8
    if left in ("", None) and right in ("", None):
        return True
    return left == right


def test_rust_export_matches_1225_workbook(tmp_path):
    assert BINARY.exists(), "先运行 cargo test 或 cargo build，生成桌面程序"
    dest = tmp_path / "炒股复盘12.25.xlsx"
    env = os.environ.copy()
    env["FUPAN_DATA_DIR"] = str(tmp_path / "data")
    subprocess.run(
        [str(BINARY), "--export", "2026-12-25", str(dest)],
        check=True,
        cwd=ROOT,
        env=env,
    )

    source = openpyxl.load_workbook(SOURCE, data_only=False)
    exported = openpyxl.load_workbook(dest, data_only=False)
    source_cached = openpyxl.load_workbook(SOURCE, data_only=True)
    exported_cached = openpyxl.load_workbook(dest, data_only=True)

    assert exported.sheetnames == source.sheetnames
    for name in source.sheetnames:
        left, right = source[name], exported[name]
        assert [str(item) for item in left.merged_cells.ranges] == [
            str(item) for item in right.merged_cells.ranges
        ]
        assert left.dimensions == right.dimensions
        max_row = max(left.max_row, right.max_row)
        max_col = max(left.max_column, right.max_column)
        for row in range(1, max_row + 1):
            assert left.row_dimensions[row].height == right.row_dimensions[row].height
            for col in range(1, max_col + 1):
                src_cell, exp_cell = left.cell(row, col), right.cell(row, col)
                src_formula, exp_formula = formula_text(src_cell.value), formula_text(exp_cell.value)
                assert src_formula == exp_formula, (name, src_cell.coordinate, src_formula, exp_formula)
                if src_formula:
                    assert same_value(
                        source_cached[name].cell(row, col).value,
                        exported_cached[name].cell(row, col).value,
                    ), (name, src_cell.coordinate)
                else:
                    assert same_value(src_cell.value, exp_cell.value), (
                        name,
                        src_cell.coordinate,
                        src_cell.value,
                        exp_cell.value,
                    )
                assert src_cell.number_format == exp_cell.number_format
                assert src_cell.font.name == exp_cell.font.name
                assert src_cell.font.size == exp_cell.font.size
                assert src_cell.font.bold == exp_cell.font.bold
                assert src_cell.fill.patternType == exp_cell.fill.patternType
                assert src_cell.alignment.wrap_text == exp_cell.alignment.wrap_text
                assert src_cell.alignment.horizontal == exp_cell.alignment.horizontal
        for col in range(1, max_col + 1):
            letter = openpyxl.utils.get_column_letter(col)
            assert left.column_dimensions[letter].width == right.column_dimensions[letter].width

    thermo = exported["市场情绪温度计"]
    dates = [thermo.cell(row, 1).value for row in range(3, thermo.max_row + 1)]
    assert dates[0] == "2026-10-28"
    assert dates[-1] == "2026-12-25"
    assert len(dates) == 43
    assert thermo["E45"].value == "=D45-C45"
    assert thermo["F45"].value == "=C45/D45"
    assert str(thermo["O45"].value).startswith("=IF(N45=")
    auction = exported["早盘竞价弱转强筛选器"]
    assert auction["K3"].value == '=IF(OR(ISBLANK(J3),J3=""),"",J3/F3)'
    assert isinstance(auction["L3"].value, ArrayFormula)

    source.close()
    exported.close()
    source_cached.close()
    exported_cached.close()
