#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    let mut args = std::env::args().skip(1);
    match args.next().as_deref() {
        Some("--mcp") => {
            if let Err(error) = longtou_review_lib::mcp::run_stdio() {
                eprintln!("{error}");
                std::process::exit(1);
            }
        }
        Some("--export") => {
            let date = args.next().unwrap_or_default();
            let path = args.next().unwrap_or_default();
            if let Err(error) = longtou_review_lib::export_cli(&date, &path) {
                eprintln!("{error}");
                std::process::exit(1);
            }
        }
        _ => longtou_review_lib::run(),
    }
}
