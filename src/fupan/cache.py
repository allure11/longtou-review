"""把公式计算结果写回 xlsx 缓存，保留公式本身。

做法对齐用户的 inject_cache.py：倒序替换 <c>，文本结果加 t="str"。
这里直接按工作簿公式求值，不依赖 LibreOffice。表3 L 列数组公式也会写入缓存。
"""

from __future__ import annotations

import re
import zipfile
from xml.sax.saxutils import escape

import openpyxl

from .formulas import evaluate_workbook, formula_text, is_formula

CELL_RE = re.compile(r'<c r="([A-Z]+[0-9]+)"([^>]*)>(.*?)</c>', re.S)
FORMULA_RE = re.compile(r"(<f\b[^>]*>.*?</f>|<f\b[^>]*/>)", re.S)


def _sheet_files(archive: zipfile.ZipFile) -> dict[str, str]:
    workbook = archive.read("xl/workbook.xml").decode("utf-8")
    rels = archive.read("xl/_rels/workbook.xml.rels").decode("utf-8")
    rel_map: dict[str, str] = {}
    for match in re.finditer(r"<Relationship\b[^>]*/>", rels):
        tag = match.group(0)
        rid = re.search(r'Id="([^"]*)"', tag)
        target = re.search(r'Target="([^"]*)"', tag)
        if rid and target:
            rel_map[rid.group(1)] = target.group(1)
    mapping: dict[str, str] = {}
    for match in re.finditer(r"<sheet\b[^>]*/>", workbook):
        tag = match.group(0)
        name = re.search(r'name="([^"]*)"', tag)
        rid = re.search(r'r:id="([^"]*)"', tag)
        if not name or not rid:
            continue
        target = rel_map.get(rid.group(1), "").lstrip("/")
        if not target.startswith("xl/"):
            target = "xl/" + target
        mapping[name.group(1)] = target
    return mapping


def _cached_cell(ref: str, attrs: str, formula_xml: str, value) -> str:
    clean_attrs = re.sub(r'\s+t="[^"]*"', "", attrs)
    if isinstance(value, bool):
        return f'<c r="{ref}"{clean_attrs} t="b">{formula_xml}<v>{1 if value else 0}</v></c>'
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        number = float(value)
        rendered = str(int(number)) if number.is_integer() else repr(number)
        return f'<c r="{ref}"{clean_attrs}>{formula_xml}<v>{rendered}</v></c>'
    text = "" if value is None else str(value)
    return f'<c r="{ref}"{clean_attrs} t="str">{formula_xml}<v>{escape(text)}</v></c>'


def inject_cached_values(path: str) -> int:
    wb = openpyxl.load_workbook(path, data_only=False)
    values = evaluate_workbook(wb)
    formula_cells = {
        (ws.title, cell.coordinate)
        for ws in wb.worksheets
        for row in ws.iter_rows()
        for cell in row
        if is_formula(cell.value)
    }
    wb.close()

    with zipfile.ZipFile(path, "r") as archive:
        mapping = _sheet_files(archive)
        replacements: dict[str, bytes] = {}
        total = 0
        for sheet_name, filename in mapping.items():
            xml = archive.read(filename).decode("utf-8")
            repl: list[tuple[int, int, str]] = []
            for match in CELL_RE.finditer(xml):
                ref, attrs, inner = match.group(1), match.group(2), match.group(3)
                if (sheet_name, ref) not in formula_cells:
                    continue
                formula_match = FORMULA_RE.search(inner)
                if not formula_match:
                    continue
                value = values.get((sheet_name, ref))
                repl.append(
                    (
                        match.start(),
                        match.end(),
                        _cached_cell(ref, attrs, formula_match.group(1), value),
                    )
                )
            for start, end, new_cell in reversed(repl):
                xml = xml[:start] + new_cell + xml[end:]
            total += len(repl)
            replacements[filename] = xml.encode("utf-8")

        tmp_path = path + ".tmpinj"
        with zipfile.ZipFile(tmp_path, "w", compression=zipfile.ZIP_DEFLATED) as output:
            for name in archive.namelist():
                output.writestr(name, replacements.get(name, archive.read(name)))
    import os

    os.replace(tmp_path, path)
    return total


def formula_snapshot(path: str) -> list[dict]:
    wb = openpyxl.load_workbook(path, data_only=False)
    values = evaluate_workbook(wb)
    rows = []
    for ws in wb.worksheets:
        for row in ws.iter_rows():
            for cell in row:
                text = formula_text(cell.value)
                if text is None:
                    continue
                rows.append(
                    {
                        "sheet": ws.title,
                        "cell": cell.coordinate,
                        "formula": "=" + text,
                        "value": values.get((ws.title, cell.coordinate)),
                    }
                )
    wb.close()
    return rows
