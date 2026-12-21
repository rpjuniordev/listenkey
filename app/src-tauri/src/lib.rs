mod lkey;
#[cfg(desktop)]
mod engine;

use std::path::PathBuf;

/// Open a .lkey package (Editor and Player).
#[tauri::command]
fn open_lkey(app: tauri::AppHandle, path: PathBuf) -> Result<lkey::OpenedLkey, String> {
    lkey::open(&app, &path)
}

/// The .lkey the system asked to open (double click on the file), if any.
#[cfg(desktop)]
#[tauri::command]
fn initial_file() -> Option<PathBuf> {
    std::env::args_os().skip(1).map(PathBuf::from)
        .find(|p| p.extension().is_some_and(|e| e.eq_ignore_ascii_case("lkey")) && p.is_file())
        .and_then(|p| std::path::absolute(p).ok())
}

/// Bytes of a media file inside an opened package (audio, stems, video). The webview
/// plays them from memory (Blob URL): instant play and seek, unlike streaming through
/// the asset protocol, which on Windows waited a long time before playing.
#[tauri::command]
fn read_media(app: tauri::AppHandle, dir: PathBuf, rel: String) -> Result<tauri::ipc::Response, String> {
    use tauri::Manager;
    let cache = app.path().app_cache_dir().map_err(|e| e.to_string())?;
    if !dir.starts_with(cache.join("lkey")) || rel.contains("..") {
        return Err("arquivo fora do pacote aberto".into());
    }
    std::fs::read(dir.join(&rel))
        .map(tauri::ipc::Response::new)
        .map_err(|e| format!("{rel}: {e}"))
}

/// Save the package's MIDI (one track per instrument) where the user chose.
#[tauri::command]
fn export_midi(dir: PathBuf, dest: PathBuf) -> Result<(), String> {
    std::fs::copy(dir.join("tracks.mid"), &dest)
        .map(|_| ())
        .map_err(|e| format!("não consegui exportar o MIDI: {e}"))
}

#[tauri::command]
fn save_midi(dest: PathBuf, data: Vec<u8>) -> Result<(), String> {
    std::fs::write(&dest, data).map_err(|e| format!("não consegui salvar o MIDI: {e}"))
}

/// Editor only: analyse a file/link and produce a .lkey. Runs off the UI thread.
#[cfg(desktop)]
#[tauri::command]
async fn analyze(
    app: tauri::AppHandle,
    config: engine::EngineConfig,
    source: String,
    out_dir: PathBuf,
    out_lkey: PathBuf,
    separate: bool,
    tracks: Option<Vec<String>>,
    solo: Option<String>,
    title: Option<String>,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        engine::analyze_to_lkey(&app, &config, source, out_dir, out_lkey, separate, tracks, solo, title)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Editor only: is the engine bundled with the app installed and up to date?
#[cfg(desktop)]
#[tauri::command]
fn engine_status(app: tauri::AppHandle) -> engine::EngineStatus {
    engine::status(&app)
}

/// Editor only: install the bundled engine's libraries and models (first run).
#[cfg(desktop)]
#[tauri::command]
async fn engine_setup(app: tauri::AppHandle) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || engine::setup(&app))
        .await
        .map_err(|e| e.to_string())?
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init());
    #[cfg(desktop)]
    let builder = builder.invoke_handler(tauri::generate_handler![open_lkey, read_media, export_midi, save_midi, initial_file, analyze, engine_status, engine_setup]);
    #[cfg(mobile)]
    let builder = builder.invoke_handler(tauri::generate_handler![open_lkey, read_media, export_midi, save_midi]);
    builder
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
