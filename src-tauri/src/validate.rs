use crate::formulas::{num, seal_rate, STAGE_LABELS};
use serde_json::{json, Value};

fn weekday_gaps(previous: &str, current: &str) -> Vec<String> {
    let mut missing = Vec::new();
    let Ok(mut cursor) = chrono_naive(previous) else {
        return missing;
    };
    let Ok(end) = chrono_naive(current) else {
        return missing;
    };
    cursor += 1;
    while cursor < end {
        let weekday = weekday_of(cursor);
        if weekday != 0 && weekday != 6 {
            missing.push(format_date(cursor));
        }
        cursor += 1;
    }
    missing
}

// Days since 1970-01-01, UTC date only. 1970-01-01 was a Thursday.
fn chrono_naive(date: &str) -> Result<i64, ()> {
    let mut parts = date.split('-');
    let year: i32 = parts.next().ok_or(())?.parse().map_err(|_| ())?;
    let month: u32 = parts.next().ok_or(())?.parse().map_err(|_| ())?;
    let day: u32 = parts.next().ok_or(())?.parse().map_err(|_| ())?;
    if !(1..=12).contains(&month) || day == 0 {
        return Err(());
    }
    Ok(days_from_civil(year, month, day))
}

fn days_from_civil(year: i32, month: u32, day: u32) -> i64 {
    let y = if month <= 2 { year - 1 } else { year };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = (y - era * 400) as u32;
    let mp = if month > 2 { month - 3 } else { month + 9 };
    let doy = (153 * mp + 2) / 5 + day - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    (era as i64) * 146097 + doe as i64 - 719468
}

fn civil_from_days(days: i64) -> (i32, u32, u32) {
    let z = days + 719468;
    let era = if z >= 0 { z } else { z - 146096 } / 146097;
    let doe = (z - era * 146097) as u32;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let y = yoe as i32 + era as i32 * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = if m <= 2 { y + 1 } else { y };
    (year, m, d)
}

fn format_date(days: i64) -> String {
    let (year, month, day) = civil_from_days(days);
    format!("{year:04}-{month:02}-{day:02}")
}

fn weekday_of(days: i64) -> u32 {
    // 1970-01-01 Thursday = 4 if Sunday = 0.
    ((days + 4).rem_euclid(7)) as u32
}

pub fn judge_stage(row: &Value) -> Option<Value> {
    let limit_down = num(&row["limitDown"])?;
    let highest = num(&row["highest"])?;
    let boards = num(&row["boardCount"])?;
    let limit_up = num(&row["limitUp"])?;
    let seal = seal_rate(row)?;
    let premium = num(&row["limitPremium"])?;
    let board_premium = num(&row["boardPremium"])?;
    let mut path = Vec::new();
    let ice = limit_down > 10.0 && highest <= 3.0 && boards <= 5.0;
    path.push(format!("R-1 {}", if ice { "命中" } else { "未命中" }));
    if ice {
        return Some(json!({"stage": "1-冰点期", "cap": 0.2, "path": path}));
    }
    let ebb = limit_down > 10.0;
    path.push(format!("R0 {}", if ebb { "命中" } else { "未命中" }));
    if ebb {
        return Some(json!({"stage": "6-主跌退潮期", "cap": 0.0, "path": path}));
    }
    let climax = seal >= 0.8 && premium >= 0.04;
    path.push(format!("R1 {}", if climax { "命中" } else { "未命中" }));
    if climax {
        return Some(json!({"stage": "4-高潮加速期", "cap": 0.5, "path": path}));
    }
    let warm = limit_up >= 100.0 && seal >= 0.75;
    path.push(format!("R2 {}", if warm { "命中" } else { "未命中" }));
    if warm {
        return Some(json!({"stage": "3-回暖主升期", "cap": 0.8, "path": path}));
    }
    let split = (0.6..=0.75).contains(&seal) && limit_up >= 80.0 && limit_down <= 3.0;
    path.push(format!("R3 {}", if split { "命中" } else { "未命中" }));
    if split {
        return Some(json!({"stage": "5-高位分歧期", "cap": 0.3, "path": path}));
    }
    let high_split = seal < 0.6 && board_premium >= 0.015;
    path.push(format!("R4 {}", if high_split { "命中" } else { "未命中" }));
    if high_split {
        return Some(json!({"stage": "5-高位分歧期", "cap": 0.3, "path": path}));
    }
    path.push("R5 兜底".into());
    Some(json!({"stage": "2-混沌试错期", "cap": 0.4, "path": path}))
}

pub fn validate_book(book: &Value, date: &str) -> Vec<Value> {
    let mut issues = Vec::new();
    let rows = book["thermometer"].as_array().cloned().unwrap_or_default();
    if rows.is_empty() {
        issues.push(json!({"level": "error", "message": "温度计没有交易日。"}));
    }
    for index in 1..rows.len() {
        let previous = rows[index - 1]["date"].as_str().unwrap_or("");
        let current = rows[index]["date"].as_str().unwrap_or("");
        if current <= previous {
            issues.push(json!({"level": "error", "message": format!("温度计日期未递增：{previous} → {current}")}));
        }
        let gaps = weekday_gaps(previous, current);
        if !gaps.is_empty() {
            issues.push(json!({
                "level": "warning",
                "message": format!("温度计在 {previous} 与 {current} 之间缺工作日 {}。若当日休市可忽略，否则应补录，不能跳过已有历史。", gaps.join("、"))
            }));
        }
    }
    let Some(row) = rows.iter().find(|item| item["date"].as_str() == Some(date)) else {
        issues.push(json!({"level": "error", "message": format!("温度计没有 {date}。")}));
        return issues;
    };
    for key in ["brokenFormula", "sealFormula", "positionFormula"] {
        if !row[key].as_str().unwrap_or("").starts_with('=') {
            issues.push(json!({"level": "error", "message": format!("{date} 的炸板、封板率或仓位上限不是公式。")}));
            break;
        }
    }
    if let Some(stage) = row["stage"].as_str() {
        if !stage.is_empty() && !STAGE_LABELS.contains(&stage) {
            issues.push(json!({"level": "error", "message": format!("情绪周期阶段不在六档内：{stage}")}));
        }
    }
    if let (Some(judged), Some(stage)) = (judge_stage(row), row["stage"].as_str()) {
        if !stage.is_empty() && judged["stage"].as_str() != Some(stage) {
            let path = judged["path"]
                .as_array()
                .map(|items| {
                    items
                        .iter()
                        .filter_map(|item| item.as_str())
                        .collect::<Vec<_>>()
                        .join("；")
                })
                .unwrap_or_default();
            issues.push(json!({
                "level": "warning",
                "message": format!("{date} 填写的阶段是 {stage}，按判定树应为 {}。{path}", judged["stage"].as_str().unwrap_or(""))
            }));
        }
    }
    let Some(day) = book["days"].get(date) else {
        issues.push(json!({"level": "warning", "message": format!("{date} 还没有五表正文。")}));
        return issues;
    };
    let ladder = day["ladder"].as_array().cloned().unwrap_or_default();
    if ladder.len() != 7 {
        issues.push(json!({"level": "error", "message": "连板梯队必须是七档。"}));
    }
    let counts: Vec<Option<f64>> = ladder.iter().map(|item| num(&item["count"])).collect();
    if let Some(limit_up) = num(&row["limitUp"]) {
        if !counts.is_empty() && counts.iter().all(|item| item.is_some()) {
            let sum: f64 = counts.iter().map(|item| item.unwrap()).sum();
            if (sum - limit_up).abs() > 1e-9 {
                issues.push(json!({"level": "error", "message": format!("七档家数合计 {sum}，不等于涨停家数（不含ST）{limit_up}。")}));
            }
        }
    }
    if let Some(seats) = day["auction"].as_array() {
        for seat in seats {
            if let Some(formula) = seat["ratioFormula"].as_str() {
                if !formula.is_empty() && !formula.starts_with('=') {
                    issues.push(json!({"level": "error", "message": "竞价量比列被写成了常数。"}));
                }
            }
            if let Some(formula) = seat["screenFormula"].as_str() {
                if !formula.is_empty() && !formula.starts_with('=') {
                    issues.push(json!({"level": "error", "message": "竞价初筛列被写成了常数。"}));
                }
            }
        }
    }
    issues
}

pub fn empty_day(date: &str) -> Value {
    let ladder: Vec<Value> = ["7板", "6板", "5板", "4板", "3板", "2板", "首板"]
        .into_iter()
        .map(|height| {
            json!({
                "height": height,
                "count": null,
                "promotion": null,
                "leaders": null,
                "theme": null,
                "sealType": null,
                "firstSeal": null,
                "turnover": null,
                "amount": null,
                "diagnosis": "待补录",
                "strategy": null
            })
        })
        .collect();
    let auction: Vec<Value> = (1..=5)
        .map(|n| {
            json!({
                "slot": format!("观察{n}号"),
                "code": null,
                "name": null,
                "role": null,
                "yesterday": null,
                "yesterdayAmount": null,
                "hold": "待补录",
                "pattern": "待补录",
                "auctionChange": null,
                "auctionAmount": null,
                "ratioFormula": null,
                "screenFormula": null,
                "confirm": "待补录",
                "order": null,
                "position": null,
                "note": null
            })
        })
        .collect();
    json!({
        "date": date,
        "ladderTitle": format!("连板梯队金字塔与主线结构拆解表 ｜ 数据日 {date}"),
        "ladder": ladder,
        "auctionTitle": format!("早盘竞价弱转强筛选器 ｜ 数据日 {date}"),
        "auction": auction,
        "auctionNote": "",
        "overview": [{"item": "待补录", "text": "待补录"}],
        "dragonTitle": format!("龙虎榜成色拆解 · 数据日 {date}"),
        "dragon": [{"item": "待补录", "confirmed": "待补录", "process": "待补录", "conclusion": "待补录"}]
    })
}

const SEAT_KINDS: [&str; 4] = ["youzi", "institution", "quant", "other"];

fn check_kind(value: &Value, where_: &str) -> Result<(), String> {
    if value.is_null() {
        return Ok(());
    }
    match value.as_str() {
        Some(kind) if SEAT_KINDS.contains(&kind) => Ok(()),
        _ => Err(format!("{where_} 的 kind 只能是 youzi、institution、quant 或 other。")),
    }
}

fn check_net(value: &Value, where_: &str) -> Result<(), String> {
    if value.is_null() || value.is_number() {
        return Ok(());
    }
    Err(format!("{where_} 的净额 net 必须是以万元为单位的数字，缺失时写 null。"))
}

/// 校验 dragonBoard 结构。字段缺失允许（向后兼容），类型不对则拒绝写入。
pub fn check_dragon_board(board: &Value) -> Result<(), String> {
    if !board.is_object() {
        return Err("dragonBoard 必须是对象，包含 seats 或 stocks。".into());
    }
    if let Some(seats) = board.get("seats") {
        let seats = seats.as_array().ok_or("dragonBoard.seats 必须是列表")?;
        for (index, seat) in seats.iter().enumerate() {
            let label = format!("席位第 {} 条", index + 1);
            if !seat.is_object() {
                return Err(format!("{label}必须是对象"));
            }
            if seat["name"].as_str().unwrap_or("").is_empty() {
                return Err(format!("{label}缺少席位名 name"));
            }
            check_kind(&seat["kind"], &label)?;
            if let Some(trades) = seat.get("trades") {
                let trades = trades.as_array().ok_or_else(|| format!("{label}的 trades 必须是列表"))?;
                for trade in trades {
                    if trade["stock"].as_str().unwrap_or("").is_empty() {
                        return Err(format!("{label}有一笔交易缺少股票名 stock"));
                    }
                    check_net(&trade["net"], &label)?;
                }
            }
        }
    }
    if let Some(stocks) = board.get("stocks") {
        let stocks = stocks.as_array().ok_or("dragonBoard.stocks 必须是列表")?;
        for (index, stock) in stocks.iter().enumerate() {
            let label = format!("个股第 {} 条", index + 1);
            if !stock.is_object() {
                return Err(format!("{label}必须是对象"));
            }
            if stock["name"].as_str().unwrap_or("").is_empty() {
                return Err(format!("{label}缺少股票名 name"));
            }
            if !(stock["changePct"].is_null() || stock.get("changePct").is_none() || stock["changePct"].is_number()) {
                return Err(format!("{label}的涨跌幅 changePct 必须是小数，例如 9.98% 写 0.0998"));
            }
            if let Some(seats) = stock.get("seats") {
                let seats = seats.as_array().ok_or_else(|| format!("{label}的 seats 必须是列表"))?;
                for seat in seats {
                    if seat["name"].as_str().unwrap_or("").is_empty() {
                        return Err(format!("{label}有席位缺少席位名 name"));
                    }
                    check_kind(&seat["kind"], &label)?;
                    check_net(&seat["net"], &label)?;
                }
            }
        }
    }
    Ok(())
}

pub fn validate_seat_alias_entry(entry: &Value) -> Result<(), String> {
    let object = entry.as_object().ok_or("游资对照条目必须是对象")?;
    let allowed = [
        "alias", "newAlias", "kind", "source", "person", "tier", "capital", "style", "risk",
        "names", "seats", "rules", "no", "usage", "keepName",
    ];
    for key in object.keys() {
        if !allowed.contains(&key.as_str()) {
            return Err(format!("游资对照条目包含未知字段：{key}"));
        }
    }
    if entry.get("alias").and_then(Value::as_str).map(str::trim).unwrap_or("").is_empty() {
        return Err("alias（游资称呼）必填，且必须是非空字符串。".into());
    }
    if let Some(value) = entry.get("newAlias") {
        alias_nonempty(value, "newAlias")?;
    }
    if let Some(kind) = entry.get("kind") {
        match kind.as_str() {
            Some(k) if SEAT_KINDS.contains(&k) => {}
            _ => return Err("kind 只能是 youzi、institution、quant 或 other。".into()),
        }
    }
    for key in ["source", "person", "tier", "capital", "style", "risk", "usage"] {
        if let Some(value) = entry.get(key) {
            if !value.is_string() {
                return Err(format!("{key} 必须是字符串。"));
            }
        }
    }
    if let (Some(tier), Some(capital)) = (entry.get("tier"), entry.get("capital")) {
        if tier != capital {
            return Err("tier 与 capital 不一致，请只传 tier。".into());
        }
    }
    if let Some(value) = entry.get("no") {
        if !value.is_u64() {
            return Err("no 必须是非负整数。".into());
        }
    }
    if let Some(value) = entry.get("keepName") {
        if !value.is_boolean() {
            return Err("keepName 必须是布尔值。".into());
        }
    }
    if let Some(value) = entry.get("names") {
        alias_string_list(value, "names")?;
    }
    if let Some(value) = entry.get("seats") {
        let seats = value.as_array().ok_or("seats 必须是数组，每项包含 role、label、note。")?;
        for (index, seat) in seats.iter().enumerate() {
            let place = format!("seats[{index}]");
            let seat_object = seat.as_object().ok_or_else(|| format!("{place} 必须是对象。"))?;
            for key in seat_object.keys() {
                if !["role", "label", "note", "exact"].contains(&key.as_str()) {
                    return Err(format!("{place} 包含未知字段：{key}"));
                }
            }
            alias_nonempty(&seat["label"], &format!("{place}.label"))?;
            for key in ["role", "note"] {
                if let Some(v) = seat.get(key) {
                    if !v.is_string() {
                        return Err(format!("{place}.{key} 必须是字符串。"));
                    }
                }
            }
            if let Some(v) = seat.get("exact") {
                alias_string_list(v, &format!("{place}.exact"))?;
            }
        }
    }
    if let Some(value) = entry.get("rules") {
        let rules = value.as_array().ok_or("rules 必须是数组，每项包含 broker、keywords，可选 exclude。")?;
        for (index, rule) in rules.iter().enumerate() {
            let place = format!("rules[{index}]");
            let rule_object = rule.as_object().ok_or_else(|| format!("{place} 必须是对象。"))?;
            for key in rule_object.keys() {
                if !["broker", "keywords", "exclude", "role"].contains(&key.as_str()) {
                    return Err(format!("{place} 包含未知字段：{key}"));
                }
            }
            alias_nonempty(&rule["broker"], &format!("{place}.broker"))?;
            let keywords = rule.get("keywords").ok_or_else(|| format!("{place}.keywords 必填。"))?;
            alias_string_list(keywords, &format!("{place}.keywords"))?;
            if keywords.as_array().map(|a| a.is_empty()).unwrap_or(true) {
                return Err(format!("{place}.keywords 至少要有一个营业部或路名关键词，避免匹配整个券商。"));
            }
            if let Some(v) = rule.get("exclude") {
                alias_string_list(v, &format!("{place}.exclude"))?;
            }
            if let Some(v) = rule.get("role") {
                if !v.is_string() {
                    return Err(format!("{place}.role 必须是字符串。"));
                }
            }
        }
    }
    Ok(())
}

fn alias_nonempty(value: &Value, place: &str) -> Result<(), String> {
    match value.as_str() {
        Some(text) if !text.trim().is_empty() => Ok(()),
        _ => Err(format!("{place} 必须是非空字符串。")),
    }
}

fn alias_string_list(value: &Value, place: &str) -> Result<(), String> {
    let list = value.as_array().ok_or_else(|| format!("{place} 必须是字符串数组。"))?;
    for (index, item) in list.iter().enumerate() {
        alias_nonempty(item, &format!("{place}[{index}]"))?;
    }
    Ok(())
}

/// 只提供 seats.label 时，从营业部名称生成匹配规则；无法识别时要求调用方补传 rules。
pub fn derive_seat_alias_rule(seat: &Value) -> Result<Option<Value>, String> {
    if seat.get("exact").and_then(Value::as_array).map(|a| !a.is_empty()).unwrap_or(false) {
        return Ok(None);
    }
    let label = seat["label"].as_str().unwrap_or("");
    let text: String = label
        .chars()
        .filter(|c| !c.is_whitespace() && *c != '·' && *c != '•')
        .map(|c| match c {
            '（' => '(',
            '）' => ')',
            _ => c,
        })
        .collect::<String>()
        .replace("(山东)", "");
    if ["机构专用", "沪股通专用", "深股通专用"].contains(&text.as_str()) {
        return Ok(None);
    }
    const BROKERS: &[(&str, &[&str])] = &[
        ("国泰海通", &["国泰海通", "国泰君安", "海通证券"]),
        ("中金财富", &["中金财富", "中投证券", "中金公司"]),
        ("中信建投", &["中信建投"]),
        ("中信证券", &["中信证券", "中信"]),
        ("中国银河", &["中国银河", "银河证券"]),
        ("申万宏源", &["申万宏源", "申银万国", "宏源证券"]),
        ("东方财富", &["东方财富"]),
        ("东方证券", &["东方证券"]),
        ("东亚前海", &["东亚前海"]),
        ("华鑫证券", &["华鑫证券"]),
        ("华泰证券", &["华泰证券"]),
        ("华林证券", &["华林证券"]),
        ("光大证券", &["光大证券"]),
        ("兴业证券", &["兴业证券"]),
        ("浙商证券", &["浙商证券"]),
        ("南京证券", &["南京证券"]),
        ("方正证券", &["方正证券"]),
        ("东北证券", &["东北证券"]),
        ("招商证券", &["招商证券"]),
        ("广发证券", &["广发证券"]),
        ("财通证券", &["财通证券"]),
        ("联储证券", &["联储证券"]),
        ("国盛证券", &["国盛证券"]),
        ("国信证券", &["国信证券"]),
        ("国新证券", &["国新证券"]),
        ("开源证券", &["开源证券"]),
        ("高盛", &["高盛"]),
    ];
    let mut found: Option<(String, usize)> = None;
    for (canon, aliases) in BROKERS {
        // 按券商分组顺序识别，保持中信建投与中信证券分开。
        let mut best: Option<(usize, usize)> = None;
        for name in *aliases {
            if let Some(index) = text.find(name) {
                let end = index + name.len();
                match best {
                    Some((bi, be)) if bi < index || (bi == index && be >= end) => {}
                    _ => best = Some((index, end)),
                }
            }
        }
        if let Some((_, end)) = best {
            found = Some((canon.to_string(), end));
            break;
        }
    }
    if found.is_none() {
        if let Some(index) = text.find("证券") {
            if index > 0 {
                let end = index + "证券".len();
                found = Some((text[..end].to_string(), end));
            }
        }
    }
    let (broker, end) = found.ok_or_else(|| {
        format!("无法从 seats.label「{label}」识别券商，请同时传 rules，例如 [{{broker: 西南证券, keywords: [陕西分公司]}}]。")
    })?;
    let mut rest = &text[end..];
    for suffix in ["证券股份有限公司", "证券有限责任公司", "证券有限公司", "股份有限公司", "有限责任公司", "有限公司", "证券"] {
        if let Some(next) = rest.strip_prefix(suffix) {
            rest = next;
            break;
        }
    }
    for suffix in ["证券营业部", "营业部"] {
        if let Some(next) = rest.strip_suffix(suffix) {
            rest = next;
            break;
        }
    }
    if rest.trim().is_empty() {
        return Err(format!("seats.label「{label}」缺少营业部或路名，请同时传 rules。"));
    }
    let role = seat.get("role").and_then(Value::as_str).unwrap_or("");
    Ok(Some(json!({"broker": broker, "keywords": [rest.trim()], "role": role})))
}

#[cfg(test)]
mod seat_alias_tests {
    use super::*;
    use crate::api::{handle_write, book_payload, AppPaths, SharedState};
    use crate::store::{
        data_file, default_seat_aliases, delete_seat_alias, list_seat_aliases, load_book,
        save_book, upsert_seat_alias,
    };
    use std::fs;
    use std::sync::Mutex;

    fn legacy_book() -> Value {
        json!({
            "thermometer": [{"date": "2026-12-25", "turnover": 123}],
            "days": {
                "2026-12-25": {
                    "dragonTitle": "原龙虎榜",
                    "dragon": [{"检查项目": "保留"}],
                    "dragonBoard": {"seats": [], "stocks": [{"name": "中国长城", "code": "000066"}]}
                }
            },
            "custom": {"keep": true}
        })
    }

    #[test]
    fn seat_aliases_load_defaults_without_writing_legacy_file() {
        let dir = tempfile::tempdir().unwrap();
        let original = legacy_book();
        save_book(dir.path(), &original).unwrap();
        let before = fs::read(data_file(dir.path())).unwrap();
        let loaded = load_book(dir.path(), &dir.path().join("missing-seed.json")).unwrap();
        let aliases = loaded["seatAliases"].as_array().unwrap();
        assert_eq!(aliases.len(), 35);
        for entry in aliases {
            validate_seat_alias_entry(entry).unwrap();
        }
        assert_eq!(aliases[0]["alias"], "章盟主");
        assert_eq!(book_payload(&loaded)["seatAliases"], default_seat_aliases());
        assert_eq!(before, fs::read(data_file(dir.path())).unwrap());
        assert_eq!(loaded["days"], original["days"]);
        assert_eq!(loaded["thermometer"], original["thermometer"]);
    }

    #[test]
    fn seat_aliases_crud_persists_and_preserves_other_data() {
        let dir = tempfile::tempdir().unwrap();
        let original = legacy_book();
        save_book(dir.path(), &original).unwrap();
        let state = SharedState {
            paths: AppPaths {
                data_dir: dir.path().to_path_buf(),
                seed_path: dir.path().join("missing-seed.json"),
                template_path: dir.path().join("missing-template.xlsx"),
            },
            lock: Mutex::new(()),
        };

        let added = handle_write(&state, &json!({"action": "upsertSeatAlias", "entry": {
            "alias": "测试游资",
            "style": "打板",
            "rules": [{"broker": "西南证券", "keywords": ["陕西分公司"]}]
        }})).unwrap();
        assert_eq!(added["created"], true);
        assert_eq!(added["total"], 36);
        assert_eq!(added["entry"]["kind"], "youzi");
        let disk: Value = serde_json::from_str(&fs::read_to_string(data_file(dir.path())).unwrap()).unwrap();
        assert_eq!(disk["seatAliases"].as_array().unwrap().len(), 36);

        let updated = handle_write(&state, &json!({"action": "upsertSeatAlias", "entry": {
            "alias": "测试游资", "kind": "quant", "risk": "中风险"
        }})).unwrap();
        assert_eq!(updated["created"], false);
        assert_eq!(updated["total"], 36);
        assert_eq!(updated["entry"]["style"], "打板");
        assert_eq!(updated["entry"]["rules"][0]["broker"], "西南证券");

        let loaded = load_book(dir.path(), &state.paths.seed_path).unwrap();
        let found = list_seat_aliases(&loaded, "陕西分公司", "quant").unwrap();
        assert_eq!(found["count"], 1);
        assert_eq!(list_seat_aliases(&loaded, "测试游资", "youzi").unwrap()["count"], 0);

        let deleted = handle_write(&state, &json!({"action": "deleteSeatAlias", "alias": " 测试游资 "})).unwrap();
        assert_eq!(deleted["total"], 35);
        assert!(handle_write(&state, &json!({"action": "deleteSeatAlias", "alias": "测试游资"})).is_err());

        let disk: Value = serde_json::from_str(&fs::read_to_string(data_file(dir.path())).unwrap()).unwrap();
        assert_eq!(disk["seatAliases"], default_seat_aliases());
        for key in ["thermometer", "days", "custom"] {
            assert_eq!(disk[key], original[key]);
        }
    }

    #[test]
    fn seat_aliases_reject_invalid_entries_without_changing_book() {
        let mut book = legacy_book();
        let before = book.clone();
        let invalid = [
            json!({"alias": "  "}),
            json!({"kind": "youzi"}),
            json!({"alias": "测试", "kind": "invalid"}),
            json!({"alias": "测试", "kind": null}),
            json!({"alias": "测试", "rules": "bad"}),
            json!({"alias": "测试", "rules": [{"broker": "中信", "keywords": []}]}),
            json!({"alias": "测试", "rules": [{"broker": "", "keywords": ["江苏路"]}]}),
            json!({"alias": "测试", "rules": [{"broker": "中信", "keywords": [1]}]}),
        ];
        for entry in invalid {
            assert!(upsert_seat_alias(&mut book, &entry).is_err());
            assert_eq!(book, before);
        }
    }

    #[test]
    fn seat_aliases_support_derived_rules_rename_and_empty_table() {
        let mut book = legacy_book();
        let added = upsert_seat_alias(&mut book, &json!({
            "alias": "自动规则",
            "seats": [{"label": "西南证券股份有限公司陕西分公司"}]
        })).unwrap();
        assert_eq!(added["entry"]["rules"][0]["broker"], "西南证券");
        assert_eq!(added["entry"]["rules"][0]["keywords"], json!(["陕西分公司"]));

        let renamed = upsert_seat_alias(&mut book, &json!({"alias": "自动规则", "newAlias": "新称呼"})).unwrap();
        assert_eq!(renamed["entry"]["alias"], "新称呼");
        assert_eq!(renamed["entry"]["names"], json!(["新称呼"]));

        let names: Vec<String> = book["seatAliases"]
            .as_array()
            .unwrap()
            .iter()
            .map(|entry| entry["alias"].as_str().unwrap().to_string())
            .collect();
        for name in names {
            delete_seat_alias(&mut book, &name).unwrap();
        }
        let dir = tempfile::tempdir().unwrap();
        save_book(dir.path(), &book).unwrap();
        let loaded = load_book(dir.path(), &dir.path().join("missing-seed.json")).unwrap();
        assert_eq!(loaded["seatAliases"], json!([]));
    }
}
