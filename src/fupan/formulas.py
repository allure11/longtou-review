"""复盘工作簿里实际出现的公式求值。"""

from __future__ import annotations

import re
from typing import Any

from openpyxl.worksheet.formula import ArrayFormula

CELL_RE = re.compile(r"^\$?[A-Z]{1,3}\$?\d+$")


class FormulaError(ValueError):
    pass


def formula_text(value: Any) -> str | None:
    if isinstance(value, ArrayFormula):
        text = value.text or ""
    elif isinstance(value, str) and value.startswith("="):
        text = value
    else:
        return None
    return text[1:] if text.startswith("=") else text


def is_formula(value: Any) -> bool:
    return formula_text(value) is not None


class _Parser:
    def __init__(self, text: str, getter):
        self.text = text
        self.i = 0
        self.getter = getter

    def peek(self) -> str:
        self._skip()
        return self.text[self.i] if self.i < len(self.text) else ""

    def _skip(self) -> None:
        while self.i < len(self.text) and self.text[self.i].isspace():
            self.i += 1

    def parse(self) -> Any:
        value = self._compare()
        self._skip()
        if self.i != len(self.text):
            raise FormulaError(f"公式未解析完：{self.text[self.i:]}")
        return value

    def _compare(self) -> Any:
        left = self._concat()
        while True:
            self._skip()
            op = None
            for candidate in ("<=", ">=", "<>", "=", "<", ">"):
                if self.text.startswith(candidate, self.i):
                    op = candidate
                    break
            if not op:
                return left
            self.i += len(op)
            right = self._concat()
            left = _compare(left, op, right)

    def _concat(self) -> Any:
        left = self._add()
        while True:
            self._skip()
            if self.text.startswith("&", self.i):
                self.i += 1
                right = self._add()
                left = f"{_as_text(left)}{_as_text(right)}"
            else:
                return left

    def _add(self) -> Any:
        left = self._mul()
        while True:
            self._skip()
            if self.text.startswith("+", self.i):
                self.i += 1
                left = _num(left) + _num(self._mul())
            elif self.text.startswith("-", self.i):
                self.i += 1
                left = _num(left) - _num(self._mul())
            else:
                return left

    def _mul(self) -> Any:
        left = self._unary()
        while True:
            self._skip()
            if self.text.startswith("*", self.i):
                self.i += 1
                left = _num(left) * _num(self._unary())
            elif self.text.startswith("/", self.i):
                self.i += 1
                denom = _num(self._unary())
                if denom == 0:
                    raise FormulaError("除零")
                left = _num(left) / denom
            else:
                return left

    def _unary(self) -> Any:
        self._skip()
        if self.text.startswith("+", self.i):
            self.i += 1
            return self._unary()
        if self.text.startswith("-", self.i):
            self.i += 1
            return -_num(self._unary())
        return self._primary()

    def _primary(self) -> Any:
        self._skip()
        if self.i >= len(self.text):
            raise FormulaError("公式意外结束")
        ch = self.text[self.i]
        if ch == '"':
            return self._string()
        if ch == "(":
            self.i += 1
            value = self._compare()
            self._skip()
            if not self.text.startswith(")", self.i):
                raise FormulaError("缺少右括号")
            self.i += 1
            return value
        if ch.isdigit() or (ch == "." and self.i + 1 < len(self.text) and self.text[self.i + 1].isdigit()):
            return self._number()
        if ch.isalpha() or ch == "_":
            return self._name()
        raise FormulaError(f"无法解析：{self.text[self.i:]}")

    def _string(self) -> str:
        self.i += 1
        chars: list[str] = []
        while self.i < len(self.text):
            ch = self.text[self.i]
            if ch == '"':
                if self.i + 1 < len(self.text) and self.text[self.i + 1] == '"':
                    chars.append('"')
                    self.i += 2
                    continue
                self.i += 1
                return "".join(chars)
            chars.append(ch)
            self.i += 1
        raise FormulaError("字符串未闭合")

    def _number(self) -> float:
        start = self.i
        while self.i < len(self.text) and (self.text[self.i].isdigit() or self.text[self.i] == "."):
            self.i += 1
        return float(self.text[start:self.i])

    def _name(self) -> Any:
        start = self.i
        while self.i < len(self.text) and (self.text[self.i].isalnum() or self.text[self.i] in "._"):
            self.i += 1
        name = self.text[start:self.i]
        self._skip()
        if self.text.startswith("(", self.i):
            self.i += 1
            if name.upper() == "IF":
                return self._if_call()
            args = self._args()
            return _call(name.upper(), args)
        ref = name.replace("$", "").upper()
        if CELL_RE.match(ref):
            return self.getter(ref)
        raise FormulaError(f"未知名称：{name}")

    def _if_call(self) -> Any:
        condition = self._compare()
        self._skip()
        if not self.text.startswith(",", self.i):
            raise FormulaError("IF 缺少真值分支")
        self.i += 1
        if _truthy(condition):
            chosen = self._compare()
            self._skip()
            if self.text.startswith(",", self.i):
                self.i += 1
                self._skip_value()
            self._skip()
            if not self.text.startswith(")", self.i):
                raise FormulaError("IF 缺少右括号")
            self.i += 1
            return chosen
        self._skip_value()
        self._skip()
        if self.text.startswith(",", self.i):
            self.i += 1
            chosen = self._compare()
            self._skip()
            if not self.text.startswith(")", self.i):
                raise FormulaError("IF 缺少右括号")
            self.i += 1
            return chosen
        if self.text.startswith(")", self.i):
            self.i += 1
            return False
        raise FormulaError("IF 参数分隔错误")

    def _skip_value(self) -> None:
        depth = 0
        in_string = False
        while self.i < len(self.text):
            ch = self.text[self.i]
            if in_string:
                if ch == '"':
                    if self.i + 1 < len(self.text) and self.text[self.i + 1] == '"':
                        self.i += 2
                        continue
                    in_string = False
                self.i += 1
                continue
            if ch == '"':
                in_string = True
                self.i += 1
                continue
            if ch == "(":
                depth += 1
            elif ch == ")":
                if depth == 0:
                    return
                depth -= 1
            elif ch == "," and depth == 0:
                return
            self.i += 1
        raise FormulaError("公式意外结束")

    def _args(self) -> list[Any]:
        args: list[Any] = []
        self._skip()
        if self.text.startswith(")", self.i):
            self.i += 1
            return args
        while True:
            args.append(self._compare())
            self._skip()
            if self.text.startswith(",", self.i):
                self.i += 1
                continue
            if self.text.startswith(")", self.i):
                self.i += 1
                return args
            raise FormulaError("函数参数分隔错误")


def _call(name: str, args: list[Any]) -> Any:
    if name == "IF":
        if len(args) < 2:
            raise FormulaError("IF 参数不足")
        return args[1] if _truthy(args[0]) else (args[2] if len(args) > 2 else False)
    if name == "OR":
        return any(_truthy(arg) for arg in args)
    if name == "AND":
        return all(_truthy(arg) for arg in args)
    if name == "ISBLANK":
        if len(args) != 1:
            raise FormulaError("ISBLANK 参数错误")
        return args[0] is None or args[0] == ""
    if name == "NOT":
        return not _truthy(args[0])
    raise FormulaError(f"不支持的函数：{name}")


def _truthy(value: Any) -> bool:
    if isinstance(value, bool):
        return value
    if value is None or value == "":
        return False
    if isinstance(value, (int, float)):
        return value != 0
    return True


def _num(value: Any) -> float:
    if value is None or value == "":
        return 0.0
    if isinstance(value, bool):
        return 1.0 if value else 0.0
    if isinstance(value, (int, float)):
        return float(value)
    try:
        return float(str(value))
    except ValueError as exc:
        raise FormulaError(f"不能转为数字：{value}") from exc


def _as_text(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return str(value)


def _compare(left: Any, op: str, right: Any) -> bool:
    if isinstance(left, str) or isinstance(right, str):
        lv, rv = _as_text(left), _as_text(right)
        if op == "=":
            return lv == rv
        if op == "<>":
            return lv != rv
        left, right = lv, rv
    else:
        try:
            left, right = _num(left), _num(right)
        except FormulaError:
            left, right = _as_text(left), _as_text(right)
    if op == "=":
        return left == right
    if op == "<>":
        return left != right
    if op == "<":
        return left < right
    if op == ">":
        return left > right
    if op == "<=":
        return left <= right
    if op == ">=":
        return left >= right
    raise FormulaError(op)


def evaluate_formula(text: str, getter) -> Any:
    body = text[1:] if text.startswith("=") else text
    return _Parser(body, getter).parse()


def evaluate_workbook(wb) -> dict[tuple[str, str], Any]:
    """返回 {(sheet, cell): value}，公式格为计算结果。"""
    raw: dict[tuple[str, str], Any] = {}
    formulas: dict[tuple[str, str], str] = {}
    for ws in wb.worksheets:
        for row in ws.iter_rows():
            for cell in row:
                key = (ws.title, cell.coordinate)
                text = formula_text(cell.value)
                if text is None:
                    raw[key] = cell.value
                else:
                    formulas[key] = text

    cache: dict[tuple[str, str], Any] = {}
    visiting: set[tuple[str, str]] = set()

    def getter_for(sheet: str):
        def getter(ref: str) -> Any:
            key = (sheet, ref)
            if key in formulas:
                return eval_cell(key)
            return raw.get(key)

        return getter

    def eval_cell(key: tuple[str, str]) -> Any:
        if key in cache:
            return cache[key]
        if key in visiting:
            raise FormulaError(f"循环引用：{key}")
        visiting.add(key)
        try:
            value = evaluate_formula(formulas[key], getter_for(key[0]))
        finally:
            visiting.remove(key)
        cache[key] = value
        return value

    result = dict(raw)
    for key in formulas:
        result[key] = eval_cell(key)
    return result
