mod db;
mod llm;

use db::{CacheDb, CachedTranslationRow};
use llm::{ChatMessagePayload, StreamEvent, StreamManager};
use std::sync::Mutex;
use tauri::ipc::Channel;
use tauri::{Manager, State};

struct LaunchFileState(Mutex<Option<String>>);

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
    // Capture optional .pdf file path passed via OS file association double-click
    let launch_pdf = std::env::args()
        .skip(1)
        .find(|arg| arg.to_lowercase().ends_with(".pdf"));

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .manage(LaunchFileState(Mutex::new(launch_pdf)))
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
