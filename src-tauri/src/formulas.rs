use serde_json::Value;

pub const STAGE_LABELS: [&str; 6] = [
    "1-冰点期",
    "2-混沌试错期",
    "3-回暖主升期",
    "4-高潮加速期",
    "5-高位分歧期",
    "6-主跌退潮期",
];

pub const POSITION_FORMULA: &str = r#"=IF(N{r}="1-冰点期",0.2,IF(N{r}="2-混沌试错期",0.4,IF(N{r}="3-回暖主升期",0.8,IF(N{r}="4-高潮加速期",0.5,IF(N{r}="5-高位分歧期",0.3,IF(N{r}="6-主跌退潮期",0,0.4))))))"#;

pub const AUCTION_K: &str = r#"=IF(OR(ISBLANK(J{r}),J{r}=""),"",J{r}/F{r})"#;

pub const AUCTION_L: &str = r#"=IF(OR(ISBLANK(J{r}),J{r}=""),"⏳ 待录入竞价数据",IF(J{r}=0,"⛔ 竞价无成交·无效",IF(OR(ISBLANK(I{r}),I{r}=""),"⏳ 待录入竞价涨幅",IF(I{r}<0,"⚠️ 竞价翻绿·降级观察(须09:31~09:33三根K站稳水上二次确认)",IF(K{r}>0.15,"⛔ 过度放量(量比>15%·假强势·放弃)",IF(K{r}<0.03,"⛔ 严重缩量(量比<3%·虚高骗炮·放弃)",IF(K{r}<0.08,"⚠️ 量能不足(量比3%~8%未达黄金区·放弃)",IF(I{r}>0.06,"⚠️ 高开超上限(追高·放弃)","✅ 黄金达标(量比8%~15%+高开≤6%)"))))))))"#;

pub fn num(value: &Value) -> Option<f64> {
    match value {
        Value::Number(number) => number.as_f64(),
        Value::String(text) => {
            let trimmed = text.trim();
            if trimmed.is_empty() || trimmed == "—" || trimmed == "-" {
                None
            } else {
                trimmed.parse().ok()
            }
        }
        _ => None,
    }
}

pub fn text(value: &Value) -> String {
    match value {
        Value::Null => String::new(),
        Value::String(text) => text.clone(),
        Value::Number(number) => number.to_string(),
        Value::Bool(flag) => flag.to_string(),
        other => other.to_string(),
    }
}

pub fn is_blank(value: &Value) -> bool {
    match value {
        Value::Null => true,
        Value::String(text) => text.trim().is_empty(),
        _ => false,
    }
}

pub fn broken_count(row: &Value) -> Option<f64> {
    Some(num(&row["touch"])? - num(&row["limitUp"])?)
}

pub fn seal_rate(row: &Value) -> Option<f64> {
    let touch = num(&row["touch"])?;
    let limit_up = num(&row["limitUp"])?;
    if touch == 0.0 {
        None
    } else {
        Some(limit_up / touch)
    }
}

pub fn position_cap(row: &Value) -> Option<f64> {
    let stage = row["stage"].as_str().unwrap_or("");
    let formula = row["positionFormula"].as_str().unwrap_or("");
    let chaos = if formula.contains("\"2-混沌试错期\",0.2") {
        0.2
    } else {
        0.4
    };
    let fallback = if formula.contains("\"6-主跌退潮期\",0,0.4)") {
        0.4
    } else {
        0.0
    };
    match stage {
        "1-冰点期" => Some(0.2),
        "2-混沌试错期" => Some(chaos),
        "3-回暖主升期" => Some(0.8),
        "4-高潮加速期" => Some(0.5),
        "5-高位分歧期" => Some(0.3),
        "6-主跌退潮期" => Some(0.0),
        "" => None,
        _ => Some(fallback),
    }
}

pub fn auction_ratio(seat: &Value) -> Option<f64> {
    if is_blank(&seat["auctionAmount"]) {
        return None;
    }
    let auction = num(&seat["auctionAmount"])?;
    let yesterday = num(&seat["yesterdayAmount"])?;
    if yesterday == 0.0 {
        None
    } else {
        Some(auction / yesterday)
    }
}

pub fn auction_screen(seat: &Value) -> String {
    if is_blank(&seat["auctionAmount"]) {
        return "⏳ 待录入竞价数据".into();
    }
    if num(&seat["auctionAmount"]) == Some(0.0) {
        return "⛔ 竞价无成交·无效".into();
    }
    if is_blank(&seat["auctionChange"]) {
        return "⏳ 待录入竞价涨幅".into();
    }
    let Some(change) = num(&seat["auctionChange"]) else {
        return "⏳ 待录入竞价涨幅".into();
    };
    if change < 0.0 {
        return "⚠️ 竞价翻绿·降级观察(须09:31~09:33三根K站稳水上二次确认)".into();
    }
    let Some(ratio) = auction_ratio(seat) else {
        return "⏳ 待录入竞价数据".into();
    };
    if ratio > 0.15 {
        "⛔ 过度放量(量比>15%·假强势·放弃)".into()
    } else if ratio < 0.03 {
        "⛔ 严重缩量(量比<3%·虚高骗炮·放弃)".into()
    } else if ratio < 0.08 {
        "⚠️ 量能不足(量比3%~8%未达黄金区·放弃)".into()
    } else if change > 0.06 {
        "⚠️ 高开超上限(追高·放弃)".into()
    } else {
        "✅ 黄金达标(量比8%~15%+高开≤6%)".into()
    }
}

pub fn formula_body(formula: &str) -> String {
    formula.trim().trim_start_matches('=').to_string()
}
