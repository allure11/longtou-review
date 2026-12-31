use crate::formulas::{AUCTION_K, AUCTION_L, POSITION_FORMULA};
use crate::validate::empty_day;
use serde_json::{json, Value};
use std::fs;
use std::path::{Path, PathBuf};

pub fn data_file(data_dir: &Path) -> PathBuf {
    data_dir.join("review-book.json")
}

pub fn load_book(data_dir: &Path, seed_path: &Path) -> Result<Value, String> {
    fs::create_dir_all(data_dir).map_err(|error| error.to_string())?;
    let file = data_file(data_dir);
    let mut book: Value = if file.exists() {
        let text = fs::read_to_string(&file).map_err(|error| error.to_string())?;
        serde_json::from_str(&text).map_err(|error| error.to_string())?
    } else {
        let text = fs::read_to_string(seed_path).map_err(|error| format!("读不到种子数据：{error}"))?;
        let book: Value = serde_json::from_str(&text).map_err(|error| error.to_string())?;
        save_book(data_dir, &book)?;
        book
    };
    // 旧数据只在内存中补默认对照表；读取不写回磁盘。
    fill_seat_aliases(&mut book);
    Ok(book)
}

pub fn save_book(data_dir: &Path, book: &Value) -> Result<(), String> {
    fs::create_dir_all(data_dir).map_err(|error| error.to_string())?;
    let file = data_file(data_dir);
    let tmp = data_dir.join("review-book.json.tmp");
    let text = serde_json::to_string_pretty(book).map_err(|error| error.to_string())?;
    fs::write(&tmp, text).map_err(|error| error.to_string())?;
    fs::rename(&tmp, &file).map_err(|error| error.to_string())?;
    Ok(())
}

pub fn latest_date(book: &Value) -> String {
    book["thermometer"]
        .as_array()
        .and_then(|rows| rows.last())
        .and_then(|row| row["date"].as_str())
        .unwrap_or("")
        .to_string()
}

fn valid_date(date: &str) -> bool {
    let bytes = date.as_bytes();
    bytes.len() == 10
        && bytes[4] == b'-'
        && bytes[7] == b'-'
        && date.chars().enumerate().all(|(index, ch)| {
            if index == 4 || index == 7 {
                ch == '-'
            } else {
                ch.is_ascii_digit()
            }
        })
}

fn ensure_auction_formulas(day: &mut Value) {
    let Some(seats) = day["auction"].as_array_mut() else {
        return;
    };
    for (index, seat) in seats.iter_mut().enumerate() {
        let row = index + 3;
        seat["ratioFormula"] = json!(AUCTION_K.replace("{r}", &row.to_string()));
        seat["screenFormula"] = json!(AUCTION_L.replace("{r}", &row.to_string()));
    }
}

pub fn create_review(book: &mut Value, date: &str) -> Result<(), String> {
    if !valid_date(date) {
        return Err("交易日格式应为 YYYY-MM-DD".into());
    }
    let rows = book["thermometer"].as_array().cloned().unwrap_or_default();
    let exists = rows.iter().any(|row| row["date"].as_str() == Some(date));
    let last = rows.last().and_then(|row| row["date"].as_str()).unwrap_or("");
    if !exists {
        if !last.is_empty() && date < last {
            return Err(format!("不能在 {last} 之前插入 {date}，历史行必须保留。"));
        }
        if !last.is_empty() && date <= last {
            return Err("新交易日必须晚于温度计最后一行。".into());
        }
        let row_number = rows.len() + 3;
        let row = json!({
            "date": date,
            "turnover": null,
            "limitUp": null,
            "touch": null,
            "brokenFormula": format!("=D{row_number}-C{row_number}"),
            "sealFormula": format!("=C{row_number}/D{row_number}"),
            "limitDown": null,
            "limitPremium": null,
            "boardPremium": null,
            "boardCount": null,
            "highest": null,
            "highestName": null,
            "nuke": null,
            "stage": null,
            "positionFormula": POSITION_FORMULA.replace("{r}", &row_number.to_string())
        });
        book["thermometer"]
            .as_array_mut()
            .ok_or("温度计数据损坏")?
            .push(row);
    }
    if book["days"].get(date).is_none() {
        book["days"][date] = empty_day(date);
    }
    if let Some(day) = book["days"].get_mut(date) {
        ensure_auction_formulas(day);
    }
    Ok(())
}

pub fn write_thermometer(book: &mut Value, date: &str, input: &Value) -> Result<(), String> {
    create_review(book, date)?;
    for key in ["broken", "seal", "position", "brokenFormula", "sealFormula", "positionFormula"] {
        if input.get(key).is_some() {
            return Err(format!("{key} 是公式列，不能改写。"));
        }
    }
    let writable = [
        "turnover",
        "limitUp",
        "touch",
        "limitDown",
        "limitPremium",
        "boardPremium",
        "boardCount",
        "highest",
        "highestName",
        "nuke",
        "stage",
    ];
    let rows = book["thermometer"].as_array_mut().ok_or("温度计数据损坏")?;
    let row = rows
        .iter_mut()
        .find(|item| item["date"].as_str() == Some(date))
        .ok_or_else(|| format!("没有 {date}"))?;
    for key in writable {
        if let Some(value) = input.get(key) {
            row[key] = value.clone();
        }
    }
    Ok(())
}

pub fn write_day(book: &mut Value, date: &str, patch: &Value) -> Result<(), String> {
    create_review(book, date)?;
    let day = book["days"].get_mut(date).ok_or_else(|| format!("没有 {date}"))?;
    if let Some(title) = patch.get("ladderTitle") {
        day["ladderTitle"] = title.clone();
    }
    if let Some(ladder) = patch.get("ladder") {
        let rows = ladder.as_array().ok_or("连板梯队必须是列表")?;
        if rows.len() != 7 {
            return Err("连板梯队必须提交七档。".into());
        }
        day["ladder"] = ladder.clone();
    }
    if let Some(title) = patch.get("auctionTitle") {
        day["auctionTitle"] = title.clone();
    }
    if let Some(auction) = patch.get("auction") {
        day["auction"] = auction.clone();
        ensure_auction_formulas(day);
    }
    if let Some(note) = patch.get("auctionNote") {
        day["auctionNote"] = note.clone();
    }
    if let Some(overview) = patch.get("overview") {
        day["overview"] = overview.clone();
    }
    if let Some(title) = patch.get("dragonTitle") {
        day["dragonTitle"] = title.clone();
    }
    if let Some(dragon) = patch.get("dragon") {
        day["dragon"] = dragon.clone();
    }
    if let Some(board) = patch.get("dragonBoard") {
        merge_dragon_board(day, board)?;
    }
    Ok(())
}

/// 龙虎榜游资/机构明细（可选字段 dragonBoard）。只合并传入的 seats / stocks，
/// 没传的一侧保持原样；不触碰 dragonTitle 与 dragon 成色拆解。
fn merge_dragon_board(day: &mut Value, board: &Value) -> Result<(), String> {
    if board.is_null() {
        if let Some(object) = day.as_object_mut() {
            object.remove("dragonBoard");
        }
        return Ok(());
    }
    crate::validate::check_dragon_board(board)?;
    let mut current = match day.get("dragonBoard") {
        Some(existing) if existing.is_object() => existing.clone(),
        _ => json!({}),
    };
    for key in ["seats", "stocks"] {
        if let Some(value) = board.get(key) {
            current[key] = value.clone();
        }
    }
    day["dragonBoard"] = current;
    Ok(())
}

/// 单独写入某一交易日的 dragonBoard。dragon 成色拆解与其它表保持不变。
pub fn write_dragon_board(book: &mut Value, date: &str, board: &Value) -> Result<(), String> {
    if board.get("seats").is_none() && board.get("stocks").is_none() && !board.is_null() {
        return Err("dragonBoard 至少要有 seats 或 stocks。".into());
    }
    create_review(book, date)?;
    let day = book["days"].get_mut(date).ok_or_else(|| format!("没有 {date}"))?;
    merge_dragon_board(day, board)
}

pub fn default_seat_aliases() -> Value {
    serde_json::from_str(include_str!("../../seed/seat-aliases.json"))
        .expect("内置游资对照表不是合法 JSON")
}

pub fn effective_seat_aliases(book: &Value) -> Value {
    match book.get("seatAliases") {
        Some(value) if value.is_array() => value.clone(),
        _ => default_seat_aliases(),
    }
}

fn fill_seat_aliases(book: &mut Value) {
    if let Some(object) = book.as_object_mut() {
        if !object.get("seatAliases").map(Value::is_array).unwrap_or(false) {
            object.insert("seatAliases".to_string(), default_seat_aliases());
        }
    }
}

pub fn list_seat_aliases(book: &Value, query: &str, kind: &str) -> Result<Value, String> {
    let kind = kind.trim();
    if !kind.is_empty() && kind != "all" && !["youzi", "institution", "quant", "other"].contains(&kind) {
        return Err("kind 只能是 youzi、institution、quant 或 other。".into());
    }
    let all = effective_seat_aliases(book);
    let entries = all.as_array().ok_or("游资对照表数据损坏")?;
    let query = query.to_lowercase();
    let terms: Vec<&str> = query.split_whitespace().collect();
    let mut result = Vec::new();
    for entry in entries {
        let entry_kind = entry["kind"].as_str().unwrap_or("youzi");
        if !kind.is_empty() && kind != "all" && entry_kind != kind {
            continue;
        }
        let mut fields: Vec<&str> = Vec::new();
        for key in ["alias", "person", "style"] {
            if let Some(text) = entry[key].as_str() {
                fields.push(text);
            }
        }
        if let Some(names) = entry["names"].as_array() {
            fields.extend(names.iter().filter_map(Value::as_str));
        }
        if let Some(seats) = entry["seats"].as_array() {
            fields.extend(seats.iter().filter_map(|seat| seat["label"].as_str()));
        }
        if let Some(rules) = entry["rules"].as_array() {
            for rule in rules {
                if let Some(keywords) = rule["keywords"].as_array() {
                    fields.extend(keywords.iter().filter_map(Value::as_str));
                }
            }
        }
        let hay = fields.join(" ").to_lowercase();
        if terms.iter().all(|term| hay.contains(*term)) {
            result.push(entry.clone());
        }
    }
    Ok(json!({"count": result.len(), "total": entries.len(), "seatAliases": result}))
}

fn push_unique_name(names: &mut Vec<Value>, name: &str) {
    let name = name.trim();
    if !name.is_empty() && !names.iter().any(|n| n.as_str() == Some(name)) {
        names.push(Value::String(name.to_string()));
    }
}

fn seats_from_rules(rules: &[Value]) -> Value {
    Value::Array(
        rules
            .iter()
            .map(|rule| {
                let broker = rule["broker"].as_str().unwrap_or("");
                let keywords: Vec<&str> = rule["keywords"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter_map(Value::as_str)
                    .collect();
                let role = rule["role"].as_str().filter(|s| !s.is_empty()).unwrap_or("核心席位A");
                json!({"role": role, "label": format!("{}·{}", broker, keywords.join("")), "note": ""})
            })
            .collect(),
    )
}

/// 按 alias 新增或局部更新。只改动内存中的对照表，由调用方持锁保存。
pub fn upsert_seat_alias(book: &mut Value, input: &Value) -> Result<Value, String> {
    crate::validate::validate_seat_alias_entry(input)?;
    if !book.is_object() {
        return Err("复盘数据损坏：根节点不是对象。".into());
    }
    let alias = input["alias"].as_str().unwrap_or("").trim().to_string();
    let mut entries = effective_seat_aliases(book)
        .as_array()
        .cloned()
        .unwrap_or_default();
    let existing = entries
        .iter()
        .position(|entry| entry["alias"].as_str().map(str::trim) == Some(alias.as_str()));
    let created = existing.is_none();
    let mut merged = match existing {
        Some(index) => entries[index].clone(),
        None => json!({
            "alias": alias,
            "kind": "youzi",
            "source": "MCP 新增",
            "person": "",
            "tier": "",
            "style": "",
            "risk": "",
            "names": [alias],
            "seats": [],
            "rules": []
        }),
    };
    if !merged.is_object() {
        return Err("游资对照表数据损坏".into());
    }
    let mut patch = input.as_object().cloned().unwrap_or_default();
    patch.remove("newAlias");
    if let Some(capital) = patch.remove("capital") {
        patch.entry("tier".to_string()).or_insert(capital);
        if let Some(object) = merged.as_object_mut() {
            object.remove("capital");
        }
    }
    for (key, value) in patch {
        merged[key.as_str()] = value;
    }

    let final_alias = input
        .get("newAlias")
        .and_then(Value::as_str)
        .map(str::trim)
        .unwrap_or(alias.as_str())
        .to_string();
    if final_alias != alias {
        if created {
            return Err(format!("没有找到游资称呼「{alias}」，无法重命名；新增时只传 alias。"));
        }
        if entries.iter().any(|entry| entry["alias"].as_str().map(str::trim) == Some(final_alias.as_str())) {
            return Err(format!("游资称呼「{final_alias}」已存在，不能重命名为重复称呼。"));
        }
    }
    merged["alias"] = Value::String(final_alias.clone());

    let mut warnings: Vec<String> = Vec::new();
    let has_seats = input.get("seats").is_some();
    let has_rules = input.get("rules").is_some();

    // 更新营业部或匹配规则时，未传的另一侧同步重建，避免展示与实际匹配不一致。
    let derive_rules = has_seats && !has_rules;
    let derive_seats = has_rules && !has_seats;
    let mut derived_names: Vec<String> = Vec::new();

    if derive_rules {
        let seats = merged["seats"].as_array().cloned().unwrap_or_default();
        let mut rules = Vec::new();
        for seat in &seats {
            match crate::validate::derive_seat_alias_rule(seat)? {
                Some(rule) => rules.push(rule),
                None => {
                    if let Some(exact) = seat["exact"].as_array() {
                        derived_names.extend(exact.iter().filter_map(Value::as_str).map(str::to_string));
                    } else if let Some(label) = seat["label"].as_str() {
                        derived_names.push(label.trim().to_string());
                    }
                }
            }
        }
        merged["rules"] = Value::Array(rules);
        if !seats.is_empty() {
            warnings.push("未传 rules，已根据 seats.label 自动生成匹配规则；如需调整，请传入 rules。".to_string());
        }
    } else if derive_seats {
        merged["seats"] = seats_from_rules(merged["rules"].as_array().map(Vec::as_slice).unwrap_or(&[]));
    }

    if let Some(seats) = merged.get_mut("seats").and_then(Value::as_array_mut) {
        for seat in seats {
            if let Some(object) = seat.as_object_mut() {
                object.entry("role".to_string()).or_insert(json!("核心席位A"));
                object.entry("note".to_string()).or_insert(json!(""));
            }
        }
    }

    let mut names: Vec<Value> = Vec::new();
    push_unique_name(&mut names, &final_alias);
    if let Some(list) = merged["names"].as_array() {
        for name in list.iter().filter_map(Value::as_str) {
            if final_alias != alias && input.get("names").is_none() && name.trim() == alias {
                continue;
            }
            push_unique_name(&mut names, name);
        }
    }
    for name in &derived_names {
        push_unique_name(&mut names, name);
    }
    merged["names"] = Value::Array(names);
    crate::validate::validate_seat_alias_entry(&merged)?;

    match existing {
        Some(index) => entries[index] = merged.clone(),
        None => entries.push(merged.clone()),
    }
    let total = entries.len();
    book["seatAliases"] = Value::Array(entries);
    let mut result = json!({"ok": true, "created": created, "entry": merged, "total": total});
    if !warnings.is_empty() {
        result["warnings"] = json!(warnings);
    }
    Ok(result)
}

pub fn delete_seat_alias(book: &mut Value, alias: &str) -> Result<Value, String> {
    let alias = alias.trim();
    if alias.is_empty() {
        return Err("alias（游资称呼）必填，且必须是非空字符串。".into());
    }
    if !book.is_object() {
        return Err("复盘数据损坏：根节点不是对象。".into());
    }
    let mut entries = effective_seat_aliases(book)
        .as_array()
        .cloned()
        .unwrap_or_default();
    let index = entries
        .iter()
        .position(|entry| entry["alias"].as_str().map(str::trim) == Some(alias))
        .ok_or_else(|| format!("游资对照表中没有「{alias}」，未删除任何条目。"))?;
    let deleted = entries.remove(index);
    let total = entries.len();
    book["seatAliases"] = Value::Array(entries);
    Ok(json!({"ok": true, "alias": alias, "deleted": deleted, "total": total}))
}
