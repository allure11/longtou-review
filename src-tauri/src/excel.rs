use crate::formulas::{
    auction_ratio, auction_screen, broken_count, formula_body, is_blank, position_cap, seal_rate,
    AUCTION_K, AUCTION_L,
};
use crate::validate::empty_day;
use regex::Regex;
use serde_json::Value;
use std::fs::File;
use std::io::{Cursor, Read, Write};
use std::path::Path;
use zip::write::SimpleFileOptions;
use zip::{ZipArchive, ZipWriter};

pub fn export_filename(date: &str) -> String {
    let month = date.get(5..7).unwrap_or("").trim_start_matches('0');
    let day = date.get(8..10).unwrap_or("");
    let month = if month.is_empty() { "0" } else { month };
    format!("炒股复盘{month}.{day}.xlsx")
}

fn xml_text(value: &str) -> String {
    value
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}

fn format_number(value: f64) -> String {
    if value.is_finite() && value.fract() == 0.0 && value.abs() < 1e15 {
        format!("{}", value as i64)
    } else {
        let text = format!("{value:.12}");
        text.trim_end_matches('0').trim_end_matches('.').to_string()
    }
}

fn cell_style(cell: &str) -> Option<String> {
    let re = Regex::new(r#"\ss="([^"]+)""#).unwrap();
    re.captures(cell).map(|caps| caps[1].to_string())
}

fn find_cell(xml: &str, coord: &str) -> Option<(usize, usize)> {
    let needle = format!(r#"<c r="{coord}""#);
    let start = xml.find(&needle)?;
    let after = start + needle.len();
    let next = xml[after..].chars().next()?;
    if next != ' ' && next != '>' && next != '/' {
        return None;
    }
    let tail = &xml[start..];
    let gt = tail.find('>')?;
    if tail.as_bytes().get(gt.wrapping_sub(1)) == Some(&b'/') {
        return Some((start, start + gt + 1));
    }
    let end = tail.find("</c>")? + 4;
    Some((start, start + end))
}

fn find_row(xml: &str, row: u32) -> Option<(usize, usize)> {
    let needle = format!(r#"<row r="{row}""#);
    let mut search_from = 0;
    while let Some(relative) = xml[search_from..].find(&needle) {
        let start = search_from + relative;
        let after = start + needle.len();
        let next = xml[after..].chars().next();
        if matches!(next, Some(' ') | Some('>')) {
            let end = xml[start..].find("</row>")? + 6;
            return Some((start, start + end));
        }
        search_from = after;
    }
    None
}

fn retarget_row(template: &str, from: u32, to: u32) -> String {
    let mut out = template.replacen(&format!(r#"<row r="{from}""#), &format!(r#"<row r="{to}""#), 1);
    for col in b'A'..=b'P' {
        let col = col as char;
        out = out.replace(&format!(r#"r="{col}{from}""#), &format!(r#"r="{col}{to}""#));
    }
    let re = Regex::new(&format!(r"([A-Z]){from}([^0-9]|$)")).unwrap();
    re.replace_all(&out, format!("${{1}}{to}${{2}}")).into_owned()
}

fn style_attr(style: Option<&str>) -> String {
    style.map(|value| format!(r#" s="{value}""#)).unwrap_or_default()
}

fn value_cell(coord: &str, style: Option<&str>, value: &Value) -> String {
    let style = style_attr(style);
    if value.is_null() || (value.is_string() && value.as_str() == Some("")) {
        return format!(r#"<c r="{coord}"{style} />"#);
    }
    if let Some(number) = value.as_f64() {
        return format!(
            r#"<c r="{coord}"{style} t="n"><v>{}</v></c>"#,
            format_number(number)
        );
    }
    if let Some(number) = value.as_i64() {
        return format!(r#"<c r="{coord}"{style} t="n"><v>{number}</v></c>"#);
    }
    let text = match value {
        Value::String(text) => text.clone(),
        Value::Bool(flag) => flag.to_string(),
        other => other.to_string(),
    };
    let space = if text.starts_with(' ') || text.ends_with(' ') {
        r#" xml:space="preserve""#
    } else {
        ""
    };
    format!(
        r#"<c r="{coord}"{style} t="inlineStr"><is><t{space}>{}</t></is></c>"#,
        xml_text(&text)
    )
}

fn formula_cell(coord: &str, style: Option<&str>, formula: &str, cached: Option<&str>, cached_text: bool) -> String {
    let style = style_attr(style);
    let body = xml_text(&formula_body(formula));
    match cached {
        Some(value) if cached_text => format!(
            r#"<c r="{coord}"{style} t="str"><f>{body}</f><v>{}</v></c>"#,
            xml_text(value)
        ),
        Some(value) => format!(r#"<c r="{coord}"{style}><f>{body}</f><v>{}</v></c>"#, xml_text(value)),
        None => format!(r#"<c r="{coord}"{style}><f>{body}</f></c>"#),
    }
}

fn array_formula_cell(coord: &str, style: Option<&str>, formula: &str, cached: &str) -> String {
    let style = style_attr(style);
    let body = xml_text(&formula_body(formula));
    format!(
        r#"<c r="{coord}"{style} t="str"><f t="array" ref="{coord}">{body}</f><v>{}</v></c>"#,
        xml_text(cached)
    )
}

fn set_cell(xml: &mut String, row: u32, coord: &str, cell_xml: &str) -> Result<(), String> {
    if let Some((start, end)) = find_cell(xml, coord) {
        xml.replace_range(start..end, cell_xml);
        return Ok(());
    }
    if let Some((_start, end)) = find_row(xml, row) {
        let insert_at = end - "</row>".len();
        xml.insert_str(insert_at, cell_xml);
        return Ok(());
    }
    let marker = "</sheetData>";
    let at = xml.find(marker).ok_or("工作表缺少 sheetData")?;
    xml.insert_str(at, &format!(r#"<row r="{row}">{cell_xml}</row>"#));
    Ok(())
}

fn existing_style(xml: &str, coord: &str) -> Option<String> {
    let (start, end) = find_cell(xml, coord)?;
    cell_style(&xml[start..end])
}

fn write_value(xml: &mut String, row: u32, col: &str, value: &Value) -> Result<(), String> {
    let coord = format!("{col}{row}");
    let style = existing_style(xml, &coord);
    let cell = value_cell(&coord, style.as_deref(), value);
    set_cell(xml, row, &coord, &cell)
}

fn write_formula(
    xml: &mut String,
    row: u32,
    col: &str,
    formula: &str,
    cached: Option<String>,
    cached_text: bool,
) -> Result<(), String> {
    let coord = format!("{col}{row}");
    let style = existing_style(xml, &coord);
    let cell = formula_cell(&coord, style.as_deref(), formula, cached.as_deref(), cached_text);
    set_cell(xml, row, &coord, &cell)
}

fn set_dimension(xml: &mut String, reference: &str) {
    let re = Regex::new(r#"<dimension ref="[^"]*"\s*/>"#).unwrap();
    if re.is_match(xml) {
        *xml = re
            .replace(xml, format!(r#"<dimension ref="{reference}" />"#))
            .into_owned();
    }
}

fn remove_rows_after(xml: &mut String, last_row: u32) {
    let re = Regex::new(r#"<row r="(\d+)""#).unwrap();
    let mut rows: Vec<u32> = re
        .captures_iter(xml)
        .filter_map(|caps| caps[1].parse().ok())
        .filter(|row| *row > last_row)
        .collect();
    rows.sort_unstable();
    rows.dedup();
    for row in rows.into_iter().rev() {
        if let Some((start, end)) = find_row(xml, row) {
            xml.replace_range(start..end, "");
        }
    }
}

fn ensure_row(xml: &mut String, row: u32, template_row: &str, template_number: u32) -> Result<(), String> {
    if find_row(xml, row).is_some() {
        return Ok(());
    }
    let cloned = retarget_row(template_row, template_number, row);
    let marker = "</sheetData>";
    let at = xml.find(marker).ok_or("工作表缺少 sheetData")?;
    xml.insert_str(at, &cloned);
    Ok(())
}

fn json_or_null(value: &Value) -> Value {
    if value.is_null() {
        Value::Null
    } else {
        value.clone()
    }
}

fn fill_thermometer(xml: &mut String, rows: &[Value]) -> Result<(), String> {
    let template_number = 45;
    let template_row = find_row(xml, template_number)
        .map(|(start, end)| xml[start..end].to_string())
        .ok_or("模板温度计缺少第 45 行")?;
    for (index, row) in rows.iter().enumerate() {
        let excel_row = (index as u32) + 3;
        ensure_row(xml, excel_row, &template_row, template_number)?;
        write_value(xml, excel_row, "A", &json_or_null(&row["date"]))?;
        write_value(xml, excel_row, "B", &json_or_null(&row["turnover"]))?;
        write_value(xml, excel_row, "C", &json_or_null(&row["limitUp"]))?;
        write_value(xml, excel_row, "D", &json_or_null(&row["touch"]))?;
        let broken = broken_count(row).map(format_number);
        let seal = seal_rate(row).map(|value| format!("{value:.15}").trim_end_matches('0').trim_end_matches('.').to_string());
        let position = position_cap(row).map(format_number);
        let broken_formula = row["brokenFormula"]
            .as_str()
            .map(str::to_string)
            .unwrap_or_else(|| format!("=D{excel_row}-C{excel_row}"));
        let seal_formula = row["sealFormula"]
            .as_str()
            .map(str::to_string)
            .unwrap_or_else(|| format!("=C{excel_row}/D{excel_row}"));
        let position_formula = row["positionFormula"]
            .as_str()
            .ok_or("仓位上限公式缺失")?
            .to_string();
        write_formula(xml, excel_row, "E", &broken_formula, broken, false)?;
        write_formula(xml, excel_row, "F", &seal_formula, seal, false)?;
        write_value(xml, excel_row, "G", &json_or_null(&row["limitDown"]))?;
        write_value(xml, excel_row, "H", &json_or_null(&row["limitPremium"]))?;
        write_value(xml, excel_row, "I", &json_or_null(&row["boardPremium"]))?;
        write_value(xml, excel_row, "J", &json_or_null(&row["boardCount"]))?;
        write_value(xml, excel_row, "K", &json_or_null(&row["highest"]))?;
        write_value(xml, excel_row, "L", &json_or_null(&row["highestName"]))?;
        write_value(xml, excel_row, "M", &json_or_null(&row["nuke"]))?;
        write_value(xml, excel_row, "N", &json_or_null(&row["stage"]))?;
        write_formula(xml, excel_row, "O", &position_formula, position, false)?;
    }
    let last = rows.len() as u32 + 2;
    remove_rows_after(xml, last);
    set_dimension(xml, &format!("A1:O{last}"));
    Ok(())
}

fn fill_ladder(xml: &mut String, day: &Value) -> Result<(), String> {
    write_value(xml, 1, "A", &json_or_null(&day["ladderTitle"]))?;
    let rows = day["ladder"].as_array().cloned().unwrap_or_default();
    let keys = [
        "height",
        "count",
        "promotion",
        "leaders",
        "theme",
        "sealType",
        "firstSeal",
        "turnover",
        "amount",
        "diagnosis",
        "strategy",
    ];
    for (index, item) in rows.iter().enumerate() {
        let excel_row = index as u32 + 3;
        for (offset, key) in keys.iter().enumerate() {
            let col = ((b'A' + offset as u8) as char).to_string();
            write_value(xml, excel_row, &col, &json_or_null(&item[*key]))?;
        }
    }
    Ok(())
}

fn fill_auction(xml: &mut String, day: &Value) -> Result<(), String> {
    write_value(xml, 1, "A", &json_or_null(&day["auctionTitle"]))?;
    let seats = day["auction"].as_array().cloned().unwrap_or_default();
    for (index, seat) in seats.iter().enumerate() {
        let excel_row = index as u32 + 3;
        let inputs = [
            ("A", "slot"),
            ("B", "code"),
            ("C", "name"),
            ("D", "role"),
            ("E", "yesterday"),
            ("F", "yesterdayAmount"),
            ("G", "hold"),
            ("H", "pattern"),
            ("I", "auctionChange"),
            ("J", "auctionAmount"),
            ("M", "confirm"),
            ("N", "order"),
            ("O", "position"),
            ("P", "note"),
        ];
        for (col, key) in inputs {
            write_value(xml, excel_row, col, &json_or_null(&seat[key]))?;
        }
        let ratio_formula = seat["ratioFormula"]
            .as_str()
            .filter(|formula| formula.starts_with('='))
            .map(str::to_string)
            .unwrap_or_else(|| AUCTION_K.replace("{r}", &excel_row.to_string()));
        let screen_formula = seat["screenFormula"]
            .as_str()
            .filter(|formula| formula.starts_with('='))
            .map(str::to_string)
            .unwrap_or_else(|| AUCTION_L.replace("{r}", &excel_row.to_string()));
        let blank_amount = is_blank(&seat["auctionAmount"]);
        let ratio_cache = if blank_amount {
            Some(String::new())
        } else {
            auction_ratio(seat).map(|value| format!("{value:.15}").trim_end_matches('0').trim_end_matches('.').to_string())
        };
        write_formula(xml, excel_row, "K", &ratio_formula, ratio_cache, blank_amount)?;
        let coord = format!("L{excel_row}");
        let style = existing_style(xml, &coord);
        let cell = array_formula_cell(&coord, style.as_deref(), &screen_formula, &auction_screen(seat));
        set_cell(xml, excel_row, &coord, &cell)?;
    }
    if let Some(note) = day["auctionNote"].as_str() {
        if !note.is_empty() {
            write_value(xml, 8, "A", &Value::String(note.to_string()))?;
        }
    }
    Ok(())
}

fn fill_overview(xml: &mut String, day: &Value) -> Result<(), String> {
    let rows = day["overview"].as_array().cloned().unwrap_or_default();
    let template_row = find_row(xml, 79)
        .or_else(|| find_row(xml, 2))
        .map(|(start, end)| xml[start..end].to_string())
        .unwrap_or_else(|| r#"<row r="2"><c r="A2" /><c r="B2" /></row>"#.into());
    let template_number = if find_row(xml, 79).is_some() { 79 } else { 2 };
    let existing_last = Regex::new(r#"<row r="(\d+)""#)
        .unwrap()
        .captures_iter(xml)
        .filter_map(|caps| caps[1].parse::<u32>().ok())
        .max()
        .unwrap_or(1);
    let needed = rows.len().max(1) as u32;
    for excel_row in 1..=needed.max(existing_last) {
        if excel_row > existing_last {
            ensure_row(xml, excel_row, &template_row, template_number)?;
        }
        let item = rows.get((excel_row - 1) as usize);
        let left = item.map(|row| json_or_null(&row["item"])).unwrap_or(Value::Null);
        let right = item.map(|row| json_or_null(&row["text"])).unwrap_or(Value::Null);
        write_value(xml, excel_row, "A", &left)?;
        write_value(xml, excel_row, "B", &right)?;
    }
    if needed < existing_last {
        // Keep unused styled rows, but clear their text so an older day does not show another day's sentences.
        for excel_row in (needed + 1)..=existing_last {
            write_value(xml, excel_row, "A", &Value::Null)?;
            write_value(xml, excel_row, "B", &Value::Null)?;
        }
    }
    set_dimension(xml, &format!("A1:B{}", needed.max(existing_last)));
    Ok(())
}

fn fill_dragon(xml: &mut String, day: &Value) -> Result<(), String> {
    write_value(xml, 1, "A", &json_or_null(&day["dragonTitle"]))?;
    let rows = day["dragon"].as_array().cloned().unwrap_or_default();
    let existing_last = Regex::new(r#"<row r="(\d+)""#)
        .unwrap()
        .captures_iter(xml)
        .filter_map(|caps| caps[1].parse::<u32>().ok())
        .max()
        .unwrap_or(2);
    let needed_last = (rows.len() as u32 + 2).max(2);
    let template_number = existing_last.max(3);
    let template_row = find_row(xml, template_number)
        .map(|(start, end)| xml[start..end].to_string())
        .unwrap_or_default();
    for excel_row in 3..=needed_last.max(existing_last) {
        if find_row(xml, excel_row).is_none() && !template_row.is_empty() {
            ensure_row(xml, excel_row, &template_row, template_number)?;
        }
        let item = rows.get((excel_row - 3) as usize);
        write_value(xml, excel_row, "A", &item.map(|row| json_or_null(&row["item"])).unwrap_or(Value::Null))?;
        write_value(xml, excel_row, "B", &item.map(|row| json_or_null(&row["confirmed"])).unwrap_or(Value::Null))?;
        write_value(xml, excel_row, "C", &item.map(|row| json_or_null(&row["process"])).unwrap_or(Value::Null))?;
        write_value(xml, excel_row, "D", &item.map(|row| json_or_null(&row["conclusion"])).unwrap_or(Value::Null))?;
    }
    set_dimension(xml, &format!("A1:D{}", needed_last.max(existing_last)));
    Ok(())
}

fn read_zip_text(archive: &mut ZipArchive<Cursor<Vec<u8>>>, name: &str) -> Result<String, String> {
    let mut file = archive.by_name(name).map_err(|error| format!("模板缺少 {name}：{error}"))?;
    let mut text = String::new();
    file.read_to_string(&mut text).map_err(|error| error.to_string())?;
    Ok(text)
}

pub fn export_workbook(book: &Value, date: &str, template_path: &Path) -> Result<(String, Vec<u8>), String> {
    let rows: Vec<Value> = book["thermometer"]
        .as_array()
        .ok_or("温度计数据损坏")?
        .iter()
        .filter(|row| row["date"].as_str().unwrap_or("") <= date)
        .cloned()
        .collect();
    if !rows.iter().any(|row| row["date"].as_str() == Some(date)) {
        return Err(format!("没有 {date} 的温度计行"));
    }
    let day = book["days"]
        .get(date)
        .cloned()
        .unwrap_or_else(|| empty_day(date));

    let template = std::fs::read(template_path).map_err(|error| format!("读不到导出模板：{error}"))?;
    let mut archive = ZipArchive::new(Cursor::new(template)).map_err(|error| error.to_string())?;
    let mut workbook = read_zip_text(&mut archive, "xl/workbook.xml")?;
    let mut sheet1 = read_zip_text(&mut archive, "xl/worksheets/sheet1.xml")?;
    let mut sheet2 = read_zip_text(&mut archive, "xl/worksheets/sheet2.xml")?;
    let mut sheet3 = read_zip_text(&mut archive, "xl/worksheets/sheet3.xml")?;
    let mut sheet4 = read_zip_text(&mut archive, "xl/worksheets/sheet4.xml")?;
    let mut sheet5 = read_zip_text(&mut archive, "xl/worksheets/sheet5.xml")?;

    fill_thermometer(&mut sheet1, &rows)?;
    fill_ladder(&mut sheet2, &day)?;
    fill_auction(&mut sheet3, &day)?;
    fill_overview(&mut sheet4, &day)?;
    fill_dragon(&mut sheet5, &day)?;

    let sheet_name = format!("{date} 复盘总览");
    let re = Regex::new(r#"name="[^"]*复盘总览""#).unwrap();
    workbook = re
        .replace(&workbook, format!(r#"name="{}""#, xml_text(&sheet_name)))
        .into_owned();
    if workbook.contains("fullCalcOnLoad=\"0\"") {
        workbook = workbook.replace("fullCalcOnLoad=\"0\"", "fullCalcOnLoad=\"1\"");
    }

    let mut output = Cursor::new(Vec::new());
    {
        let mut writer = ZipWriter::new(&mut output);
        let options = SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
        for index in 0..archive.len() {
            let mut file = archive.by_index(index).map_err(|error| error.to_string())?;
            let name = file.name().to_string();
            let mut bytes = Vec::new();
            file.read_to_end(&mut bytes).map_err(|error| error.to_string())?;
            let replacement = match name.as_str() {
                "xl/workbook.xml" => Some(workbook.as_bytes()),
                "xl/worksheets/sheet1.xml" => Some(sheet1.as_bytes()),
                "xl/worksheets/sheet2.xml" => Some(sheet2.as_bytes()),
                "xl/worksheets/sheet3.xml" => Some(sheet3.as_bytes()),
                "xl/worksheets/sheet4.xml" => Some(sheet4.as_bytes()),
                "xl/worksheets/sheet5.xml" => Some(sheet5.as_bytes()),
                _ => None,
            };
            writer
                .start_file(name, options)
                .map_err(|error| error.to_string())?;
            writer
                .write_all(replacement.unwrap_or(&bytes))
                .map_err(|error| error.to_string())?;
        }
        writer.finish().map_err(|error| error.to_string())?;
    }
    Ok((export_filename(date), output.into_inner()))
}

pub fn write_export(book: &Value, date: &str, template_path: &Path, dest: &Path) -> Result<String, String> {
    let (filename, bytes) = export_workbook(book, date, template_path)?;
    if let Some(parent) = dest.parent() {
        std::fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    }
    let mut file = File::create(dest).map_err(|error| error.to_string())?;
    file.write_all(&bytes).map_err(|error| error.to_string())?;
    Ok(filename)
}
