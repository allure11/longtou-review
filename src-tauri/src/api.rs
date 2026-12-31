use crate::excel::export_workbook;
use crate::formulas::{
    auction_ratio, auction_screen, broken_count, position_cap, seal_rate, AUCTION_K, AUCTION_L,
    POSITION_FORMULA, STAGE_LABELS,
};
use crate::store::{create_review, latest_date, load_book, save_book, write_day, write_dragon_board, write_thermometer};
use crate::validate::validate_book;
use serde_json::{json, Value};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use tiny_http::{Header, Method, Response, Server, StatusCode};

pub const MCP_PORT: u16 = 17825;

#[derive(Clone)]
pub struct AppPaths {
    pub data_dir: PathBuf,
    pub seed_path: PathBuf,
    pub template_path: PathBuf,
}

pub struct SharedState {
    pub paths: AppPaths,
    pub lock: Mutex<()>,
}

fn json_header() -> Header {
    Header::from_bytes("Content-Type", "application/json; charset=utf-8").unwrap()
}

fn respond_json(request: tiny_http::Request, status: u16, body: Value) {
    let response = Response::from_string(body.to_string())
        .with_status_code(StatusCode(status))
        .with_header(json_header());
    let _ = request.respond(response);
}

pub fn book_payload(book: &Value) -> Value {
    let date = latest_date(book);
    let dates: Vec<Value> = book["thermometer"]
        .as_array()
        .into_iter()
        .flatten()
        .map(|row| row["date"].clone())
        .collect();
    let mut day_dates: Vec<String> = book["days"]
        .as_object()
        .map(|days| days.keys().cloned().collect())
        .unwrap_or_default();
    day_dates.sort();
    json!({
        "latest": date,
        "dates": dates,
        "dayDates": day_dates,
        "thermometerTitle": book["thermometerTitle"],
        "thermometer": book["thermometer"],
        "issues": validate_book(book, &date),
        "seatAliases": crate::store::effective_seat_aliases(book),
    })
}

pub fn day_payload(book: &Value, date: &str) -> Value {
    let thermo = book["thermometer"]
        .as_array()
        .and_then(|rows| rows.iter().find(|row| row["date"].as_str() == Some(date)))
        .cloned();
    let computed = thermo.as_ref().map(|row| {
        json!({
            "broken": broken_count(row),
            "seal": seal_rate(row),
            "position": position_cap(row),
        })
    });
    let day = book["days"].get(date).cloned().map(|mut day| {
        if let Some(seats) = day["auction"].as_array_mut() {
            for seat in seats {
                seat["ratio"] = json!(auction_ratio(seat));
                seat["screen"] = json!(auction_screen(seat));
            }
        }
        day
    });
    json!({
        "date": date,
        "thermo": thermo,
        "computed": computed,
        "day": day,
        "issues": validate_book(book, date),
    })
}

pub fn schema_payload() -> Value {
    json!({
        "sheets": [
            {
                "name": "市场情绪温度计",
                "inputs": ["turnover", "limitUp", "touch", "limitDown", "limitPremium", "boardPremium", "boardCount", "highest", "highestName", "nuke", "stage"],
                "formulas": {"broken": "=D-C", "seal": "=C/D", "position": POSITION_FORMULA},
                "stages": STAGE_LABELS,
            },
            {"name": "连板梯队与主线拆解", "rows": ["7板", "6板", "5板", "4板", "3板", "2板", "首板"], "rule": "七档家数合计必须等于涨停家数（不含ST）"},
            {"name": "早盘竞价弱转强筛选器", "formulas": {"ratio": AUCTION_K, "screen": AUCTION_L}, "note": "竞价涨幅写小数。取不到写不可还原或待补录。"},
            {"name": "复盘总览", "layout": "条目 + 长文本"},
            {"name": "龙虎榜成色拆解", "columns": ["检查项目", "可确认内容", "核查过程与数据口径", "结论"]}
        ],
        "missing": ["不可还原", "待补录"]
    })
}

fn query_date(url: &str) -> Option<String> {
    url.split('?').nth(1)?.split('&').find_map(|pair| {
        let mut parts = pair.splitn(2, '=');
        let key = parts.next()?;
        let value = parts.next().unwrap_or("");
        if key == "date" {
            Some(percent_decode(value))
        } else {
            None
        }
    })
}

fn percent_decode(value: &str) -> String {
    let bytes = value.as_bytes();
    let mut out = Vec::new();
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%' && index + 2 < bytes.len() {
            if let Ok(hex) = u8::from_str_radix(&value[index + 1..index + 3], 16) {
                out.push(hex);
                index += 3;
                continue;
            }
        }
        out.push(if bytes[index] == b'+' { b' ' } else { bytes[index] });
        index += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn query_param(url: &str, wanted: &str) -> String {
    let Some((_, query)) = url.split_once('?') else {
        return String::new();
    };
    for pair in query.split('&') {
        let (key, value) = pair.split_once('=').unwrap_or((pair, ""));
        if key == wanted {
            let bytes = value.as_bytes();
            let mut out = Vec::new();
            let mut index = 0;
            while index < bytes.len() {
                if bytes[index] == b'%' && index + 2 < bytes.len() {
                    let high = (bytes[index + 1] as char).to_digit(16);
                    let low = (bytes[index + 2] as char).to_digit(16);
                    if let (Some(high), Some(low)) = (high, low) {
                        out.push((high * 16 + low) as u8);
                        index += 3;
                        continue;
                    }
                }
                out.push(if bytes[index] == b'+' { b' ' } else { bytes[index] });
                index += 1;
            }
            return String::from_utf8_lossy(&out).into_owned();
        }
    }
    String::new()
}

pub fn handle_write(state: &SharedState, body: &Value) -> Result<Value, String> {
    let date = body["date"].as_str().unwrap_or("");
    let _guard = state.lock.lock().map_err(|_| "数据锁失败")?;
    let mut book = load_book(&state.paths.data_dir, &state.paths.seed_path)?;
    match body["action"].as_str() {
        Some("upsertSeatAlias") => {
            let entry = body.get("entry").ok_or("缺少 entry（游资对照条目）")?;
            let result = crate::store::upsert_seat_alias(&mut book, entry)?;
            save_book(&state.paths.data_dir, &book)?;
            return Ok(result);
        }
        Some("deleteSeatAlias") => {
            let alias = body["alias"].as_str().ok_or("缺少 alias（游资称呼）")?;
            let result = crate::store::delete_seat_alias(&mut book, alias)?;
            save_book(&state.paths.data_dir, &book)?;
            return Ok(result);
        }
        _ => {}
    }
    match body["action"].as_str() {
        Some("create") => create_review(&mut book, date)?,
        Some("thermometer") => write_thermometer(&mut book, date, &body["thermometer"])?,
        Some("day") => write_day(&mut book, date, &body["day"])?,
        Some("dragonBoard") => write_dragon_board(&mut book, date, &body["board"])?,
        _ => return Err("未知动作".into()),
    }
    save_book(&state.paths.data_dir, &book)?;
    Ok(json!({"ok": true, "date": date, "issues": validate_book(&book, date)}))
}

fn with_book<T>(state: &SharedState, f: impl FnOnce(&Value) -> Result<T, String>) -> Result<T, String> {
    let _guard = state.lock.lock().map_err(|_| "数据锁失败")?;
    let book = load_book(&state.paths.data_dir, &state.paths.seed_path)?;
    f(&book)
}

pub fn start_api(state: Arc<SharedState>) -> Result<(), String> {
    let server = Server::http(("127.0.0.1", MCP_PORT)).map_err(|error| error.to_string())?;
    std::thread::spawn(move || {
        for mut request in server.incoming_requests() {
            let url = request.url().to_string();
            let path = url.split('?').next().unwrap_or("").to_string();
            let method = request.method().clone();

            if method == Method::Get && path == "/api/health" {
                respond_json(request, 200, json!({"ok": true}));
                continue;
            }
            if method == Method::Get && path == "/api/schema" {
                respond_json(request, 200, schema_payload());
                continue;
            }
            if method == Method::Get && path == "/api/book" {
                match with_book(&state, |book| Ok(book_payload(book))) {
                    Ok(body) => respond_json(request, 200, body),
                    Err(error) => respond_json(request, 400, json!({"error": error})),
                }
                continue;
            }
            if method == Method::Get && path == "/api/seat-aliases" {
                let query = query_param(&url, "query");
                let kind = query_param(&url, "kind");
                match with_book(&state, |book| crate::store::list_seat_aliases(book, &query, &kind)) {
                    Ok(body) => respond_json(request, 200, body),
                    Err(error) => respond_json(request, 400, json!({"error": error})),
                }
                continue;
            }
            if method == Method::Get && path == "/api/day" {
                let date = query_date(&url).unwrap_or_default();
                if date.len() != 10 {
                    respond_json(request, 400, json!({"error": "日期格式应为 YYYY-MM-DD"}));
                    continue;
                }
                match with_book(&state, |book| Ok(day_payload(book, &date))) {
                    Ok(body) => respond_json(request, 200, body),
                    Err(error) => respond_json(request, 400, json!({"error": error})),
                }
                continue;
            }
            if method == Method::Get && path == "/api/export" {
                let exported = with_book(&state, |book| {
                    let date = query_date(&url).unwrap_or_else(|| latest_date(book));
                    export_workbook(book, &date, &state.paths.template_path)
                });
                match exported {
                    Ok((filename, bytes)) => {
                        // HTTP 头只能是 ASCII：中文文件名用 RFC 5987 的 filename* 传，另给 ASCII 回退名。
                        let ascii: String = filename
                            .chars()
                            .map(|ch| if ch.is_ascii() && ch != '"' && ch != '\\' { ch } else { '_' })
                            .collect();
                        let encoded: String = filename
                            .as_bytes()
                            .iter()
                            .map(|&b| {
                                if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~') {
                                    (b as char).to_string()
                                } else {
                                    format!("%{:02X}", b)
                                }
                            })
                            .collect();
                        let disposition = format!(
                            "attachment; filename=\"{ascii}\"; filename*=UTF-8''{encoded}"
                        );
                        let response = Response::from_data(bytes)
                            .with_status_code(StatusCode(200))
                            .with_header(
                                Header::from_bytes(
                                    "Content-Type",
                                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                                )
                                .unwrap(),
                            )
                            .with_header(Header::from_bytes("Content-Disposition", disposition).unwrap());
                        let _ = request.respond(response);
                    }
                    Err(error) => respond_json(request, 400, json!({"error": error})),
                }
                continue;
            }
            if method == Method::Post && path == "/api/write" {
                let mut raw = String::new();
                if request.as_reader().read_to_string(&mut raw).is_err() {
                    respond_json(request, 400, json!({"error": "读不到写入内容"}));
                    continue;
                }
                match serde_json::from_str::<Value>(&raw) {
                    Ok(body) => match handle_write(&state, &body) {
                        Ok(payload) => respond_json(request, 200, payload),
                        Err(error) => respond_json(request, 400, json!({"error": error})),
                    },
                    Err(error) => respond_json(request, 400, json!({"error": error.to_string()})),
                }
                continue;
            }
            respond_json(request, 404, json!({"error": "没有这个接口"}));
        }
    });
    Ok(())
}
