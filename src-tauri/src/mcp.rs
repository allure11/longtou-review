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
        {"name": "export_review", "description": "给出当前复盘的 Excel 导出地址。Excel 只是导出。", "inputSchema": {"type": "object", "properties": {"trade_date": {"type": "string"}}, "required": ["trade_date"]}},
        {"name":"list_seat_aliases","description":"查询营业部与游资、机构、量化的对照表。可按关键词和 kind 筛选；旧数据尚未保存对照表时返回内置默认 35 条。","inputSchema":{"type":"object","properties":{"query":{"type":"string","description":"可选关键词，匹配称呼、姓名、风格、别名、营业部和匹配关键词；多个关键词用空格分隔。"},"kind":{"type":"string","enum":["youzi","institution","quant","other"],"description":"可选类型：youzi 游资、institution 机构、quant 量化、other 其他。"}}}},
        {"name":"upsert_seat_alias","description":"新增或修改游资对照表并保存到本地。alias 是主键：不存在则新增，存在则只更新传入字段，未传字段保留；传入的数组会整体替换原数组。新增游资建议传 rules，例如 [{\"broker\":\"西南证券\",\"keywords\":[\"陕西分公司\"],\"exclude\":[]}]。每条 rules 要求券商 broker 与全部 keywords 同时命中，exclude 中任一关键词命中则排除。已存在条目只更新 seats 或只更新 rules 时，另一侧会同步重建。","inputSchema":{"type":"object","properties":{"alias":{"type":"string","description":"必填，游资称呼，作为唯一主键，例如 章盟主。"},"newAlias":{"type":"string","description":"可选，仅重命名已有条目时使用：alias 指定原称呼，newAlias 为新称呼。"},"kind":{"type":"string","enum":["youzi","institution","quant","other"],"description":"类型，新增时默认 youzi。"},"person":{"type":"string","description":"真实姓名或帮派。"},"tier":{"type":"string","description":"资金体量级。"},"style":{"type":"string","description":"操作风格。"},"risk":{"type":"string","description":"风险等级。"},"source":{"type":"string","description":"来源说明，新增时默认 MCP 新增。"},"names":{"type":"array","items":{"type":"string"},"description":"直接写称呼时使用的别名列表，会自动包含 alias。"},"seats":{"type":"array","description":"对照表页面展示的营业部列表。每项为 {role, label, note}，label 必填。若只传 seats 未传 rules，会根据 label 自动生成匹配规则；无法识别券商时返回错误并要求提供 rules。","items":{"type":"object","properties":{"role":{"type":"string","description":"席位角色，例如 核心席位A、核心席位B、其他关联席位。"},"label":{"type":"string","description":"营业部名称，例如 西南证券股份有限公司陕西分公司。"},"note":{"type":"string","description":"备注。"}},"required":["label"]}},"rules":{"type":"array","description":"匹配规则数组。每项 {broker: 券商名, keywords: [必须全部包含的关键词], exclude: [可选排除词]}。broker 支持国泰海通、中信、开源、华鑫、西南证券等，并兼容国泰君安/海通到国泰海通、中投到中金财富等更名。","items":{"type":"object","properties":{"broker":{"type":"string"},"keywords":{"type":"array","items":{"type":"string"},"minItems":1},"exclude":{"type":"array","items":{"type":"string"}},"role":{"type":"string","description":"可选，匹配后显示的席位角色；核心席位优先。"}},"required":["broker","keywords"]}}},"required":["alias"]}},
        {"name":"delete_seat_alias","description":"按游资称呼 alias 精确删除对照表中的一条记录并保存。删除后，对应营业部恢复显示全名。","inputSchema":{"type":"object","properties":{"alias":{"type":"string","description":"要删除的游资称呼，精确匹配。"}},"required":["alias"]}},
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

fn encode_query(value: &str) -> String {
    let mut out = String::new();
    for byte in value.as_bytes() {
        if byte.is_ascii_alphanumeric() || matches!(*byte, b'-' | b'_' | b'.' | b'~') {
            out.push(*byte as char);
        } else {
            out.push_str(&format!("%{:02X}", byte));
        }
    }
    out
}

fn optional_string<'a>(args: &'a Value, key: &str) -> Result<&'a str, String> {
    match args.get(key) {
        None => Ok(""),
        Some(Value::String(value)) => Ok(value.as_str()),
        Some(_) => Err(format!("{key} 必须是字符串。")),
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
        "list_seat_aliases" => {
            let query = optional_string(args, "query")?;
            let kind = optional_string(args, "kind")?;
            call_app(
                "GET",
                &format!("/api/seat-aliases?query={}&kind={}", encode_query(query), encode_query(kind)),
                None,
            )
        }
        "upsert_seat_alias" => {
            crate::validate::validate_seat_alias_entry(args)?;
            call_app("POST", "/api/write", Some(json!({"action": "upsertSeatAlias", "entry": args})))
        }
        "delete_seat_alias" => {
            let alias = args["alias"].as_str().map(str::trim).unwrap_or("");
            if alias.is_empty() {
                return Err("delete_seat_alias 需要非空字符串 alias。".into());
            }
            call_app("POST", "/api/write", Some(json!({"action": "deleteSeatAlias", "alias": alias})))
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
