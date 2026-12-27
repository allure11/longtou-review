pub mod api;
pub mod excel;
pub mod formulas;
pub mod mcp;
pub mod store;
pub mod validate;

use api::{day_payload, start_api, AppPaths, SharedState, MCP_PORT};
use excel::export_workbook;
use serde_json::{json, Value};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use store::{latest_date, load_book};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::DialogExt;

pub struct RuntimeState {
    pub shared: Arc<SharedState>,
}

fn repo_root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..")
}

fn resolve_paths(app: &AppHandle) -> Result<AppPaths, String> {
    let data_dir = if let Ok(dir) = std::env::var("FUPAN_DATA_DIR") {
        PathBuf::from(dir)
    } else {
        app.path().app_data_dir().map_err(|error| error.to_string())?
    };
    let dev_seed = repo_root().join("seed").join("reviews.json");
    let dev_template = repo_root().join("fixtures").join("炒股复盘12.25.xlsx");
    let (seed_path, template_path) = if dev_seed.exists() && dev_template.exists() {
        (dev_seed, dev_template)
    } else {
        let resources = app.path().resource_dir().map_err(|error| error.to_string())?;
        let nested_seed = resources.join("resources").join("reviews.json");
        let flat_seed = resources.join("reviews.json");
        if nested_seed.exists() {
            (
                nested_seed,
                resources.join("resources").join("review-template.xlsx"),
            )
        } else {
            (flat_seed, resources.join("review-template.xlsx"))
        }
    };
    Ok(AppPaths {
        data_dir,
        seed_path,
        template_path,
    })
}

#[tauri::command]
fn book(state: State<RuntimeState>) -> Result<Value, String> {
    let _guard = state.shared.lock.lock().map_err(|_| "数据锁失败")?;
    let book = load_book(&state.shared.paths.data_dir, &state.shared.paths.seed_path)?;
    Ok(api::book_payload(&book))
}

#[tauri::command]
fn day(state: State<RuntimeState>, date: String) -> Result<Value, String> {
    let _guard = state.shared.lock.lock().map_err(|_| "数据锁失败")?;
    let book = load_book(&state.shared.paths.data_dir, &state.shared.paths.seed_path)?;
    Ok(day_payload(&book, &date))
}

#[tauri::command]
fn data_dir(state: State<RuntimeState>) -> String {
    state.shared.paths.data_dir.display().to_string()
}

#[tauri::command]
fn export_review(app: AppHandle, state: State<RuntimeState>, date: String) -> Result<Value, String> {
    let (filename, bytes) = {
        let _guard = state.shared.lock.lock().map_err(|_| "数据锁失败")?;
        let book = load_book(&state.shared.paths.data_dir, &state.shared.paths.seed_path)?;
        let chosen = if date.is_empty() { latest_date(&book) } else { date };
        export_workbook(&book, &chosen, &state.shared.paths.template_path)?
    };
    let saved = app
        .dialog()
        .file()
        .set_file_name(&filename)
        .add_filter("Excel", &["xlsx"])
        .blocking_save_file();
    let Some(path) = saved else {
        return Ok(json!({"canceled": true}));
    };
    let path = path.into_path().map_err(|error| error.to_string())?;
    std::fs::write(&path, bytes).map_err(|error| error.to_string())?;
    Ok(json!({"canceled": false, "path": path.display().to_string(), "filename": filename}))
}

fn first_existing(candidates: &[PathBuf]) -> Option<PathBuf> {
    candidates.iter().find(|path| path.exists()).cloned()
}

fn cli_data_dir() -> PathBuf {
    if let Ok(dir) = std::env::var("FUPAN_DATA_DIR") {
        return PathBuf::from(dir);
    }
    #[cfg(target_os = "macos")]
    if let Some(home) = std::env::var_os("HOME") {
        return PathBuf::from(home).join("Library/Application Support/com.longtou.review");
    }
    std::env::temp_dir().join("longtou-review-cli")
}

fn cli_seed_and_template() -> Result<(PathBuf, PathBuf), String> {
    let root = repo_root();
    let mut seeds = vec![root.join("seed").join("reviews.json")];
    let mut templates = vec![root.join("fixtures").join("炒股复盘12.25.xlsx")];
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            for base in [
                dir.to_path_buf(),
                dir.join("resources"),
                dir.join("../Resources"),
                dir.join("../Resources/resources"),
            ] {
                seeds.push(base.join("reviews.json"));
                templates.push(base.join("review-template.xlsx"));
            }
        }
    }
    let seed = first_existing(&seeds).ok_or("读不到复盘种子数据")?;
    let template = first_existing(&templates).ok_or("读不到导出模板")?;
    Ok((seed, template))
}

pub fn export_cli(date: &str, dest: &str) -> Result<(), String> {
    let data_dir = cli_data_dir();
    let (seed, template) = cli_seed_and_template()?;
    let book = load_book(&data_dir, &seed)?;
    let chosen = if date.is_empty() { latest_date(&book) } else { date.to_string() };
    let filename = excel::write_export(&book, &chosen, &template, PathBuf::from(dest).as_path())?;
    println!("{filename}");
    Ok(())
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let paths = resolve_paths(app.handle())?;
            load_book(&paths.data_dir, &paths.seed_path).map_err(|error| error.to_string())?;
            let shared = Arc::new(SharedState {
                paths,
                lock: Mutex::new(()),
            });
            if let Err(error) = start_api(shared.clone()) {
                eprintln!("本地 MCP 端口 {MCP_PORT} 没有启动：{error}");
            }
            app.manage(RuntimeState { shared });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![book, day, data_dir, export_review])
        .run(tauri::generate_context!())
        .expect("启动龙头战法复盘失败");
}
