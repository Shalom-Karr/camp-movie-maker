pub mod engine;
pub mod store;
use base64::Engine as _;
use engine::{Engine, Item, Project, Song};
use serde_json::Value;
use std::path::{Path, PathBuf};
use store::{Cache, Store, Version};
use std::sync::{atomic::{AtomicBool, Ordering}, Arc};
use tauri::{AppHandle, Emitter, Manager, State};

struct App { store: Store, engine: Arc<Engine>, stop: Arc<AtomicBool>, busy: Arc<AtomicBool> }

async fn work<T: Send + 'static>(app: &State<'_, App>, f: impl FnOnce(&Engine) -> Result<T, String> + Send + 'static) -> Result<T, String> {
    let e = app.engine.clone();
    tauri::async_runtime::spawn_blocking(move || f(&e)).await.map_err(|e| e.to_string())?
}

#[tauri::command]
async fn load_folder(app: State<'_, App>, folder: PathBuf) -> Result<(Vec<Item>, Vec<String>), String> { work(&app, move |e| e.arrange(&folder)).await }

#[tauri::command]
async fn read_videos(app: State<'_, App>, paths: Vec<PathBuf>) -> Result<Vec<Item>, String> {
    work(&app, move |e| Ok(paths.iter().map(|p| e.video(p, false)).collect::<Result<Vec<_>, _>>()?.into_iter().flatten().collect())).await
}

#[tauri::command]
async fn read_songs(app: State<'_, App>, paths: Vec<PathBuf>) -> Result<Vec<Song>, String> {
    work(&app, move |e| {
        let mut out = vec![];
        for p in paths { let i = e.probe(&p)?; if i.audio && i.dur >= 5.0 { out.push(Song { path: p.to_string_lossy().into_owned(), dur: i.dur }); } }
        Ok(out)
    }).await
}

#[tauri::command]
async fn ready_blocks(app: State<'_, App>) -> Result<Vec<Item>, String> { work(&app, |e| Ok(e.ready_blocks())).await }

#[tauri::command]
async fn find_block(app: State<'_, App>, top: String, main: String) -> Result<Option<Item>, String> { work(&app, move |e| Ok(e.ready_block(&top, &main))).await }

#[tauri::command]
async fn new_block(app: State<'_, App>, top: String, main: String, frames: Vec<String>) -> Result<Item, String> {
    work(&app, move |e| {
        let f = frames.iter().map(|x| base64::engine::general_purpose::STANDARD.decode(x)).collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())?;
        e.new_block(&top, &main, &f)
    }).await
}

#[tauri::command]
async fn thumb(app: State<'_, App>, path: PathBuf) -> Result<PathBuf, String> { work(&app, move |e| e.thumb(&path)).await }

#[tauri::command]
async fn make_movie(handle: AppHandle, app: State<'_, App>, project: Project) -> Result<PathBuf, String> {
    if app.busy.swap(true, Ordering::SeqCst) { return Err("A movie is already being made.".into()); }
    let (stop, busy) = (app.stop.clone(), app.busy.clone());
    stop.store(false, Ordering::SeqCst);
    app.store.made_in(Path::new(&project.folder));
    let r = work(&app, move |e| {
        let mut last = std::time::Instant::now();
        let mut old = String::new();
        e.make(&project, &mut |text, pct| {
            if text == old && last.elapsed().as_millis() < 200 { return; }
            last = std::time::Instant::now(); old = text.into();
            let _ = handle.emit("progress", (text, pct));
        }, &stop)
    }).await;
    busy.store(false, Ordering::SeqCst);
    r
}

#[tauri::command]
fn stop_movie(app: State<'_, App>) { app.stop.store(true, Ordering::SeqCst); }

/// The last list, saved after every change.
#[tauri::command]
fn load_project(app: State<'_, App>) -> Option<Value> { app.store.load() }

#[tauri::command]
fn save_project(app: State<'_, App>, project: Value, label: String) -> Result<(), String> {
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_err(|e| e.to_string())?.as_millis() as u64;
    app.store.save(&project, &label, now)
}

#[tauri::command(async)]
fn versions(app: State<'_, App>) -> Vec<Version> { app.store.versions() }

#[tauri::command]
fn version(app: State<'_, App>, id: u64) -> Result<Value, String> { app.store.version(id) }

#[tauri::command(async)]
fn cache_size(app: State<'_, App>, folder: PathBuf) -> Cache { app.store.cache(&folder) }

#[tauri::command(async)]
fn clear_cache(app: State<'_, App>, folder: PathBuf) -> Result<u64, String> {
    if app.busy.swap(true, Ordering::SeqCst) { return Err("A movie is being made right now. Wait until it is done.".into()); }
    let r = app.store.clear(&folder);
    app.busy.store(false, Ordering::SeqCst);
    r
}

#[tauri::command]
fn exists(paths: Vec<PathBuf>) -> Vec<bool> { paths.iter().map(|p| p.exists()).collect() }

#[tauri::command]
fn default_folder(handle: AppHandle) -> Result<PathBuf, String> { handle.path().video_dir().map(|p| p.join("Camp Movie")).map_err(|e| e.to_string()) }

/// Play the finished movie, or show it in its folder.
#[tauri::command]
fn open_movie(path: PathBuf, folder: bool) -> Result<(), String> {
    if !is_movie(&path) { return Err("That is not a movie file.".into()); }
    let mut c = std::process::Command::new("explorer.exe");
    #[cfg(windows)]
    { use std::os::windows::process::CommandExt; if folder { c.raw_arg(format!("/select,\"{}\"", path.display())); } else { c.arg(&path); } }
    #[cfg(not(windows))]
    { let _ = folder; c.arg(&path); }
    c.spawn().map(|_| ()).map_err(|e| e.to_string())
}
fn is_movie(p: &Path) -> bool { p.is_file() && p.extension().is_some_and(|e| e.eq_ignore_ascii_case("mp4")) }

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let res = app.path().resource_dir()?.join("resources");
            let data = std::env::var_os("CAMP_MOVIE_DATA").map_or_else(|| app.path().app_local_data_dir(), |d| Ok(d.into()))?; // the window test keeps its list apart from yours
            std::fs::create_dir_all(&data)?;
            let plain = |p: PathBuf| PathBuf::from(p.to_string_lossy().trim_start_matches(r"\\?\").to_string()); // ffmpeg lists and web links do not like \\?\ paths
            app.manage(App { store: Store { data: plain(data.clone()) }, engine: Arc::new(Engine { ffmpeg: plain(res.join("ffmpeg.exe")), ready: plain(res.join("blocks")), data: plain(data) }), stop: Default::default(), busy: Default::default() });
            Ok(())
        })
        .on_window_event(|w, e| if let tauri::WindowEvent::Destroyed = e { w.state::<App>().stop.store(true, Ordering::SeqCst); })
        .invoke_handler(tauri::generate_handler![load_folder, read_videos, read_songs, ready_blocks, find_block, new_block, thumb, make_movie, stop_movie, load_project, save_project, versions, version, cache_size, clear_cache, exists, default_folder, open_movie])
        .run(tauri::generate_context!())
        .expect("the window could not open");
}
