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
