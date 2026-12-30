use serde_json::{json, Value};
use std::io::{self, BufRead, Write};

const APP: &str = "http://127.0.0.1:17825";

fn tools() -> Value {
    json!([
        {"name": "get_sheet_schema", "description": "查看五张复盘表的输入列、公式列和允许的阶段名称。", "inputSchema": {"type": "object", "properties": {}}},
        {"name": "list_reviews", "description": "列出桌面应用里已有的交易日。", "inputSchema": {"type": "object", "properties": {}}},
        {"name": "create_review", "description": "新建或打开一个交易日。保留温度计历史，不删除更早的交易日。", "inputSchema": {"type": "object", "properties": {"trade_date": {"type": "string"}}, "required": ["trade_date"]}},
        {"name": "read_review", "description": "读取某一交易日已经写入桌面应用的复盘。", "inputSchema": {"type": "object", "properties": {"trade_date": {"type": "string"}}, "required": ["trade_date"]}},
        {"name": "write_thermometer", "description": "写入市场情绪温度计的手填字段。不要提交炸板、封板率、仓位上限。", "inputSchema": {"type": "object", "properties": {"trade_date": {"type": "string"}, "fields": {"type": "object"}}, "required": ["trade_date", "fields"]}},
        {"name": "write_ladder", "description": "写入连板梯队七档。", "inputSchema": {"type": "object", "properties": {"trade_date": {"type": "string"}, "title": {"type": "string"}, "rows": {"type": "array"}}, "required": ["trade_date", "title", "rows"]}},
        {"name": "write_auction", "description": "写入早盘竞价筛选器。量比和初筛由公式计算。", "inputSchema": {"type": "object", "properties": {"trade_date": {"type": "string"}, "title": {"type": "string"}, "seats": {"type": "array"}, "note": {"type": "string"}}, "required": ["trade_date", "title", "seats"]}},
        {"name": "write_overview", "description": "写入当日复盘总览。", "inputSchema": {"type": "object", "properties": {"trade_date": {"type": "string"}, "rows": {"type": "array"}}, "required": ["trade_date", "rows"]}},
        {"name": "write_dragon_tiger", "description": "写入龙虎榜成色拆解。可选 board 同时写入当日游资/机构席位榜与个股榜（dragonBoard）；不传 board 时 dragonBoard 保持不变。", "inputSchema": {"type": "object", "properties": {"trade_date": {"type": "string"}, "title": {"type": "string"}, "rows": {"type": "array"}, "board": {"type": "object", "description": "可选。包含 seats（席位榜，每项含 name、kind、trades[{stock, code, net(万元), isThreeDay}]）和/或 stocks（个股榜，每项含 rank、name、code、changePct(小数)、seats[{name, kind, net(万元), isThreeDay}]）。只传其中一侧时，另一侧保持原样。", "properties": {"seats": {"type": "array"}, "stocks": {"type": "array"}}}}, "required": ["trade_date", "title", "rows"]}},
        {"name": "write_dragon_board", "description": "单独写入或更新某一交易日的龙虎榜游资/机构明细 dragonBoard（席位榜 seats、个股榜 stocks）。只更新传入的一侧；不影响已有的 dragon 成色拆解和 dragonTitle。金额 net 以万元为单位，例如 +1.27亿 写 12700。", "inputSchema": {"type": "object", "properties": {"trade_date": {"type": "string"}, "seats": {"type": "array", "description": "席位榜：每个席位含 name、kind、trades[{stock, code, net, isThreeDay}]"}, "stocks": {"type": "array", "description": "个股榜：每只股票含 rank、name、code、changePct（小数）、seats[{name, kind, net, isThreeDay}]"}}, "required": ["trade_date"]}},
        {"name": "validate_review", "description": "校验某一交易日的公式列、七档合计和历史连续性。", "inputSchema": {"type": "object", "properties": {"trade_date": {"type": "string"}}, "required": ["trade_date"]}},
        {"name": "export_review", "description": "给出当前复盘的 Excel 导出地址。Excel 只是导出。", "inputSchema": {"type": "object", "properties": {"trade_date": {"type": "string"}}, "required": ["trade_date"]}}
    ])
}

fn app_url() -> String {
    std::env::var("FUPAN_APP_URL").unwrap_or_else(|_| APP.to_string())
}

fn call_app(method: &str, path: &str, payload: Option<Value>) -> Result<Value, String> {
    let url = format!("{}{}", app_url().trim_end_matches('/'), path);
    let response = match method {
        "GET" => ureq::get(&url).call(),
        "POST" => ureq::post(&url)
            .set("content-type", "application/json")
            .send_string(&payload.unwrap_or(json!({})).to_string()),
        _ => return Err("不支持的请求".into()),
    };
    match response {
        Ok(response) => {
            let text = response.into_string().map_err(|error| error.to_string())?;
            serde_json::from_str(&text).map_err(|error| error.to_string())
        }
        Err(ureq::Error::Status(_, response)) => {
            let text = response.into_string().unwrap_or_default();
            let parsed: Value = serde_json::from_str(&text).unwrap_or(json!({"error": text}));
            Err(parsed["error"].as_str().unwrap_or("应用返回错误").to_string())
        }
        Err(_) => Err("连不上龙头战法复盘桌面应用。请先打开应用，再让 MCP 写入。".into()),
    }
}

fn run_tool(name: &str, args: &Value) -> Result<Value, String> {
    let date = args["trade_date"].as_str().unwrap_or("");
    match name {
        "get_sheet_schema" => call_app("GET", "/api/schema", None),
        "list_reviews" => {
            let book = call_app("GET", "/api/book", None)?;
            Ok(json!({"latest": book["latest"], "dates": book["dates"], "dayDates": book["dayDates"]}))
        }
        "create_review" => call_app("POST", "/api/write", Some(json!({"action": "create", "date": date}))),
        "read_review" => call_app("GET", &format!("/api/day?date={date}"), None),
        "write_thermometer" => call_app(
            "POST",
            "/api/write",
            Some(json!({"action": "thermometer", "date": date, "thermometer": args["fields"]})),
        ),
        "write_ladder" => call_app(
            "POST",
            "/api/write",
            Some(json!({"action": "day", "date": date, "day": {"ladderTitle": args["title"], "ladder": args["rows"]}})),
        ),
        "write_auction" => call_app(
            "POST",
            "/api/write",
            Some(json!({"action": "day", "date": date, "day": {"auctionTitle": args["title"], "auction": args["seats"], "auctionNote": args.get("note").cloned().unwrap_or(json!(""))}})),
        ),
        "write_overview" => call_app(
            "POST",
            "/api/write",
            Some(json!({"action": "day", "date": date, "day": {"overview": args["rows"]}})),
        ),
        "write_dragon_tiger" => {
            let mut day = json!({"dragonTitle": args["title"], "dragon": args["rows"]});
            if let Some(board) = args.get("board") {
                day["dragonBoard"] = board.clone();
            }
            call_app("POST", "/api/write", Some(json!({"action": "day", "date": date, "day": day})))
        }
        "write_dragon_board" => {
            let mut board = json!({});
            for key in ["seats", "stocks"] {
                if let Some(value) = args.get(key) {
                    board[key] = value.clone();
                }
            }
            if board.as_object().map(|object| object.is_empty()).unwrap_or(true) {
                if let Some(given) = args.get("board") {
                    board = given.clone();
                } else {
                    return Err("write_dragon_board 至少要传 seats 或 stocks。".into());
                }
            }
            call_app(
                "POST",
                "/api/write",
                Some(json!({"action": "dragonBoard", "date": date, "board": board})),
            )
        }
        "validate_review" => {
            let day = call_app("GET", &format!("/api/day?date={date}"), None)?;
            let issues = day["issues"].as_array().cloned().unwrap_or_default();
            let ok = !issues.iter().any(|item| item["level"].as_str() == Some("error"));
            Ok(json!({"date": date, "ok": ok, "issues": issues}))
        }
        "export_review" => {
            let month = date.get(5..7).unwrap_or("").trim_start_matches('0');
            let day = date.get(8..10).unwrap_or("");
            Ok(json!({
                "date": date,
                "download": format!("{}/api/export?date={date}", app_url().trim_end_matches('/')),
                "filename": format!("炒股复盘{month}.{day}.xlsx"),
                "note": "也可以在桌面应用里点「导出 Excel」。"
            }))
        }
        _ => Err(format!("未知工具 {name}")),
    }
}

fn write_message(message: &Value) -> io::Result<()> {
    let body = message.to_string();
    let mut stdout = io::stdout();
    // MCP stdio 传输规范：消息按行分隔（不得使用 Content-Length 帧）
    writeln!(stdout, "{body}")?;
    stdout.flush()
}

fn read_message(reader: &mut impl BufRead) -> io::Result<Option<Value>> {
    let mut content_length = None;
    loop {
        let mut line = String::new();
        let read = reader.read_line(&mut line)?;
        if read == 0 {
            return Ok(None);
        }
        let trimmed = line.trim_end_matches(['\r', '\n']);
        if trimmed.is_empty() {
            break;
        }
        if let Some(rest) = trimmed.strip_prefix("Content-Length:") {
            content_length = rest.trim().parse().ok();
        } else if trimmed.starts_with('{') {
            return Ok(serde_json::from_str(trimmed).ok());
        }
    }
    let Some(length) = content_length else {
        return Ok(None);
    };
    let mut buf = vec![0; length];
    reader.read_exact(&mut buf)?;
    Ok(serde_json::from_slice(&buf).ok())
}

pub fn run_stdio() -> Result<(), String> {
    let stdin = io::stdin();
    let mut reader = stdin.lock();
    while let Some(message) = read_message(&mut reader).map_err(|error| error.to_string())? {
        let method = message["method"].as_str().unwrap_or("");
        let id = message.get("id").cloned();
        if method.starts_with("notifications/") {
            continue;
        }
        let Some(id) = id else { continue };
        let result = match method {
            "initialize" => Ok(json!({
                "protocolVersion": "2024-11-05",
                "capabilities": {"tools": {}},
                "serverInfo": {"name": "longtou-review", "version": "1.0.0"}
            })),
            "tools/list" => Ok(json!({"tools": tools()})),
            "ping" => Ok(json!({})),
            "tools/call" => {
                let name = message["params"]["name"].as_str().unwrap_or("");
                let args = message["params"].get("arguments").cloned().unwrap_or(json!({}));
                match run_tool(name, &args) {
                    Ok(value) => Ok(json!({"content": [{"type": "text", "text": serde_json::to_string_pretty(&value).unwrap_or_default()}]})),
                    Err(error) => Ok(json!({"isError": true, "content": [{"type": "text", "text": error}]})),
                }
            }
            _ => Err(format!("不支持的方法 {method}")),
        };
        let reply = match result {
            Ok(value) => json!({"jsonrpc": "2.0", "id": id, "result": value}),
            Err(error) => json!({"jsonrpc": "2.0", "id": id, "error": {"code": -32000, "message": error}}),
        };
        write_message(&reply).map_err(|error| error.to_string())?;
    }
    Ok(())
}
