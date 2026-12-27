"""MCP 服务：AI 通过工具把复盘写入应用数据，而不是直接生成一份孤立的 Excel。"""

from __future__ import annotations

import json
import os
import urllib.error
import urllib.parse
import urllib.request

from mcp.server.mcpserver import MCPServer

APP_URL = os.environ.get("FUPAN_APP_URL", "http://127.0.0.1:17825").rstrip("/")

server = MCPServer(
    name="longtou-review",
    title="龙头战法复盘",
    instructions=(
        "把复盘数据写入正在运行的龙头战法复盘应用。"
        "先看 schema，再创建或打开交易日，然后分别写入五张表。"
        "公式列不要手写。取不到的数据写不可还原或待补录。"
        "写完后让用户在应用里查看，需要时再导出 Excel。"
    ),
)


def _request(method: str, path: str, payload: dict | None = None) -> dict:
    data = None if payload is None else json.dumps(payload, ensure_ascii=False).encode("utf-8")
    request = urllib.request.Request(
        APP_URL + path,
        data=data,
        method=method,
        headers={"content-type": "application/json", "accept": "application/json"},
    )
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            body = response.read().decode("utf-8")
            return json.loads(body) if body else {}
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"应用返回 {exc.code}: {detail}") from exc
    except urllib.error.URLError as exc:
        raise RuntimeError(f"连不上复盘应用 {APP_URL}。请先启动应用。") from exc


@server.tool(description="查看五张复盘表的输入列、公式列和允许的阶段名称。")
def get_sheet_schema() -> dict:
    return _request("GET", "/api/schema")


@server.tool(description="列出应用里已有的交易日，以及哪些日期有完整五表。")
def list_reviews() -> dict:
    book = _request("GET", "/api/book")
    return {
        "latest": book.get("latest"),
        "dates": book.get("dates"),
        "dayDates": book.get("dayDates"),
    }


@server.tool(description="新建或打开一个交易日。会保留温度计历史，并追加新日期，不会删掉更早的交易日。")
def create_review(trade_date: str) -> dict:
    return _request("POST", "/api/write", {"action": "create", "date": trade_date})


@server.tool(description="读取某一交易日已经写入应用的复盘内容。")
def read_review(trade_date: str) -> dict:
    return _request("GET", "/api/day?date=" + urllib.parse.quote(trade_date))


@server.tool(description="写入市场情绪温度计的手填字段。不要提交炸板、封板率、仓位上限。")
def write_thermometer(trade_date: str, fields: dict) -> dict:
    return _request(
        "POST",
        "/api/write",
        {"action": "thermometer", "date": trade_date, "thermometer": fields},
    )


@server.tool(description="写入连板梯队七档。rows 必须正好 7 条。")
def write_ladder(trade_date: str, title: str, rows: list) -> dict:
    return _request(
        "POST",
        "/api/write",
        {"action": "day", "date": trade_date, "day": {"ladderTitle": title, "ladder": rows}},
    )


@server.tool(description="写入早盘竞价筛选器。不要提交量比和初筛结论，这两列由公式计算。")
def write_auction(trade_date: str, title: str, seats: list, note: str = "") -> dict:
    return _request(
        "POST",
        "/api/write",
        {
            "action": "day",
            "date": trade_date,
            "day": {"auctionTitle": title, "auction": seats, "auctionNote": note},
        },
    )


@server.tool(description="写入当日复盘总览。rows 为条目和长文本。")
def write_overview(trade_date: str, rows: list) -> dict:
    return _request(
        "POST",
        "/api/write",
        {"action": "day", "date": trade_date, "day": {"overview": rows}},
    )


@server.tool(description="写入龙虎榜成色拆解。")
def write_dragon_tiger(trade_date: str, title: str, rows: list) -> dict:
    return _request(
        "POST",
        "/api/write",
        {"action": "day", "date": trade_date, "day": {"dragonTitle": title, "dragon": rows}},
    )


@server.tool(description="按原规则校验某一交易日：公式列、七档合计、阶段名称、历史是否连续。")
def validate_review(trade_date: str) -> dict:
    day = _request("GET", "/api/day?date=" + urllib.parse.quote(trade_date))
    issues = day.get("issues") or []
    return {
        "date": trade_date,
        "ok": not any(item.get("level") == "error" for item in issues),
        "issues": issues,
    }


@server.tool(description="导出与原来复盘文件同格式的 Excel。Excel 只是导出，正文仍在应用里。")
def export_review(trade_date: str) -> dict:
    return {
        "date": trade_date,
        "download": f"{APP_URL}/api/export?date={trade_date}",
        "filename": f"炒股复盘{int(trade_date[5:7])}.{trade_date[8:10]}.xlsx",
    }


def main() -> None:
    server.run(transport="stdio")


if __name__ == "__main__":
    main()
