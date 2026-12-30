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
    if file.exists() {
        let text = fs::read_to_string(&file).map_err(|error| error.to_string())?;
        serde_json::from_str(&text).map_err(|error| error.to_string())
    } else {
        let text = fs::read_to_string(seed_path).map_err(|error| format!("读不到种子数据：{error}"))?;
        let book: Value = serde_json::from_str(&text).map_err(|error| error.to_string())?;
        save_book(data_dir, &book)?;
        Ok(book)
    }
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
