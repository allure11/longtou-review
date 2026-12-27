use longtou_review_lib::excel::export_workbook;
use longtou_review_lib::formulas::{auction_ratio, auction_screen, broken_count, position_cap, seal_rate};
use longtou_review_lib::store::{create_review, load_book};
use serde_json::Value;
use std::path::PathBuf;

fn root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..")
}

fn seed() -> Value {
    let text = std::fs::read_to_string(root().join("seed/reviews.json")).unwrap();
    serde_json::from_str(&text).unwrap()
}

#[test]
fn seed_history_and_ladder_sum() {
    let book = seed();
    let dates: Vec<&str> = book["thermometer"]
        .as_array()
        .unwrap()
        .iter()
        .map(|row| row["date"].as_str().unwrap())
        .collect();
    assert_eq!(dates.first().copied(), Some("2026-10-28"));
    assert_eq!(dates.last().copied(), Some("2026-12-25"));
    assert_eq!(dates.len(), 43);
    let day = &book["days"]["2026-12-25"];
    let sum: i64 = day["ladder"]
        .as_array()
        .unwrap()
        .iter()
        .map(|row| row["count"].as_i64().unwrap())
        .sum();
    let thermo = book["thermometer"]
        .as_array()
        .unwrap()
        .iter()
        .find(|row| row["date"] == "2026-12-25")
        .unwrap();
    assert_eq!(sum, 24);
    assert_eq!(thermo["limitUp"], 24);
    assert_eq!(broken_count(thermo), Some(15.0));
    assert!((seal_rate(thermo).unwrap() - (24.0 / 39.0)).abs() < 1e-12);
    assert_eq!(position_cap(thermo), Some(0.0));
    assert_eq!(auction_screen(&day["auction"][0]), "⏳ 待录入竞价数据");
}

#[test]
fn previous_day_auction_matches_1224() {
    let book = seed();
    let seat = &book["days"]["2026-12-24"]["auction"][0];
    let ratio = auction_ratio(seat).unwrap();
    assert!((ratio - 0.0895675675675676).abs() < 1e-9);
    assert!(auction_screen(seat).contains("高开超上限"));
}

#[test]
fn create_review_keeps_history() {
    let dir = tempfile::tempdir().unwrap();
    let mut book = load_book(dir.path(), &root().join("seed/reviews.json")).unwrap();
    create_review(&mut book, "2026-12-28").unwrap();
    let dates: Vec<&str> = book["thermometer"]
        .as_array()
        .unwrap()
        .iter()
        .map(|row| row["date"].as_str().unwrap())
        .collect();
    assert_eq!(dates.first().copied(), Some("2026-10-28"));
    assert_eq!(dates.last().copied(), Some("2026-12-28"));
    assert!(dates.contains(&"2026-12-25"));
    assert_eq!(book["days"]["2026-12-28"]["auction"][0]["hold"], "待补录");
    assert!(create_review(&mut book, "2026-12-20").is_err());
}

#[test]
fn export_1225_writes_workbook() {
    let book = seed();
    let (filename, bytes) = export_workbook(
        &book,
        "2026-12-25",
        &root().join("fixtures/炒股复盘12.25.xlsx"),
    )
    .unwrap();
    assert_eq!(filename, "炒股复盘12.25.xlsx");
    assert!(bytes.starts_with(b"PK"));
    let out = root().join("output/炒股复盘12.25.xlsx");
    std::fs::create_dir_all(out.parent().unwrap()).unwrap();
    std::fs::write(&out, bytes).unwrap();
}
