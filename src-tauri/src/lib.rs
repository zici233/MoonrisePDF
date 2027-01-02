mod db;
mod llm;

use db::{CacheDb, CachedTranslationRow};
use llm::{ChatMessagePayload, StreamEvent, StreamManager};
use serde::Serialize;
use std::path::Path;
use std::sync::Mutex;
use tauri::ipc::Channel;
use tauri::{Manager, State};

struct LaunchFileState(Mutex<Option<String>>);

#[derive(Serialize)]
struct DirectoryFilePayload {
    path: String,
    content_base64: String,
}

const B64_TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

fn encode_base64(input: &[u8]) -> String {
    let mut out = String::with_capacity((input.len() + 2) / 3 * 4);
    for chunk in input.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
        let n = (b0 << 16) | (b1 << 8) | b2;
        out.push(B64_TABLE[((n >> 18) & 0x3f) as usize] as char);
        out.push(B64_TABLE[((n >> 12) & 0x3f) as usize] as char);
        out.push(if chunk.len() > 1 { B64_TABLE[((n >> 6) & 0x3f) as usize] as char } else { '=' });
        out.push(if chunk.len() > 2 { B64_TABLE[(n & 0x3f) as usize] as char } else { '=' });
    }
    out
}

fn is_latex_project_file(path: &Path) -> bool {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_lowercase())
        .unwrap_or_default();
    matches!(
        ext.as_str(),
        "tex" | "bib" | "bbl" | "sty" | "cls" | "png" | "jpg" | "jpeg" | "webp" | "gif" | "svg" | "pdf"
    )
}

fn collect_latex_dir(
    root: &Path,
    dir: &Path,
    depth: usize,
    total_bytes: &mut usize,
    out: &mut Vec<DirectoryFilePayload>,
) -> Result<(), String> {
    const MAX_DEPTH: usize = 6;
    const MAX_FILES: usize = 300;
    const MAX_TOTAL_BYTES: usize = 60 * 1024 * 1024;

    if depth > MAX_DEPTH || out.len() >= MAX_FILES || *total_bytes >= MAX_TOTAL_BYTES {
        return Ok(());
    }

    let entries = std::fs::read_dir(dir).map_err(|e| format!("读取目录失败: {}", e))?;
    for entry in entries.flatten() {
        if out.len() >= MAX_FILES || *total_bytes >= MAX_TOTAL_BYTES {
            break;
        }
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with('.') || name == "node_modules" || name == "target" || name == "__MACOSX" {
            continue;
        }
        if path.is_dir() {
            let _ = collect_latex_dir(root, &path, depth + 1, total_bytes, out);
        } else if path.is_file() && is_latex_project_file(&path) {
            if let Ok(meta) = entry.metadata() {
                let fsize = meta.len() as usize;
                if *total_bytes + fsize > MAX_TOTAL_BYTES {
                    continue;
                }
                if let Ok(bytes) = std::fs::read(&path) {
                    *total_bytes += bytes.len();
                    let rel = path
                        .strip_prefix(root)
                        .unwrap_or(&path)
                        .to_string_lossy()
                        .replace('\\', "/");
                    out.push(DirectoryFilePayload {
                        path: rel,
                        content_base64: encode_base64(&bytes),
                    });
                }
            }
        }
    }
    Ok(())
}

#[tauri::command]
fn read_latex_directory(dir_path: String) -> Result<Vec<DirectoryFilePayload>, String> {
    let root = Path::new(&dir_path);
    if !root.is_dir() {
        return Err("指定的 LaTeX 项目目录不存在".to_string());
    }
    let mut out = Vec::new();
    let mut total_bytes = 0usize;
    collect_latex_dir(root, root, 0, &mut total_bytes, &mut out)?;
    Ok(out)
}

#[tauri::command]
fn get_launch_file(state: State<'_, LaunchFileState>) -> Option<String> {
    state.0.lock().ok().and_then(|mut opt| opt.take())
}

#[tauri::command]
fn read_pdf_bytes(path: String) -> Result<tauri::ipc::Response, String> {
    let bytes = std::fs::read(&path).map_err(|e| format!("读取 PDF 文件失败: {}", e))?;
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
fn cache_get_translations(
    db: State<'_, CacheDb>,
    file_hash: String,
) -> Result<Vec<CachedTranslationRow>, String> {
    db.get_translations(&file_hash)
}

#[tauri::command]
fn cache_save_translation(
    db: State<'_, CacheDb>,
    file_hash: String,
    block_id: String,
    page_number: i32,
    source_text: String,
    translated_text: String,
) -> Result<(), String> {
    db.save_translation(&file_hash, &block_id, page_number, &source_text, &translated_text)
}

#[tauri::command]
fn cache_get_summary(db: State<'_, CacheDb>, file_hash: String) -> Result<Option<String>, String> {
    db.get_summary(&file_hash)
}

#[tauri::command]
fn cache_save_summary(
    db: State<'_, CacheDb>,
    file_hash: String,
    content: String,
) -> Result<(), String> {
    db.save_summary(&file_hash, &content)
}

#[tauri::command]
async fn llm_stream_chat(
    streams: State<'_, StreamManager>,
    request_id: String,
    protocol: String,
    endpoint: String,
    api_key: String,
    model: String,
    temperature: f32,
    messages: Vec<ChatMessagePayload>,
    on_event: Channel<StreamEvent>,
) -> Result<(), String> {
    streams
        .stream_chat(
            request_id,
            protocol,
            endpoint,
            api_key,
            model,
            temperature,
            messages,
            on_event,
        )
        .await
}

#[tauri::command]
fn llm_abort_stream(streams: State<'_, StreamManager>, request_id: String) {
    streams.abort(&request_id);
}

#[tauri::command]
async fn llm_fetch_models(
    streams: State<'_, StreamManager>,
    protocol: String,
    endpoint: String,
    api_key: String,
) -> Result<Vec<String>, String> {
    streams.fetch_models(protocol, endpoint, api_key).await
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Capture optional .pdf or LaTeX source file path passed via OS file association double-click
    let launch_file = std::env::args().skip(1).find(|arg| {
        let low = arg.to_lowercase();
        low.ends_with(".pdf")
            || low.ends_with(".tex")
            || low.ends_with(".zip")
            || low.ends_with(".tar.gz")
            || low.ends_with(".tgz")
            || low.ends_with(".tar")
    });

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .manage(LaunchFileState(Mutex::new(launch_file)))
        .manage(StreamManager::new())
        .setup(|app| {
            let app_data_dir = app
                .path()
                .app_data_dir()
                .expect("failed to resolve app_data_dir");
            let cache_db = CacheDb::open(app_data_dir).expect("failed to initialize SQLite cache");
            app.manage(cache_db);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_launch_file,
            read_pdf_bytes,
            read_latex_directory,
            cache_get_translations,
            cache_save_translation,
            cache_get_summary,
            cache_save_summary,
            llm_stream_chat,
            llm_abort_stream,
            llm_fetch_models
        ])
        .run(tauri::generate_context!())
        .expect("error while running MoonrisePDF");
}
