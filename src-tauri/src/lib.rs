pub mod blends;
pub mod engine;
pub mod store;
use base64::Engine as _;
use engine::{Engine, Item, Project, Setup, Song};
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
async fn load_folder(app: State<'_, App>, folder: PathBuf, setup: Option<Setup>) -> Result<(Vec<Item>, Vec<String>), String> { work(&app, move |e| e.arrange(&folder, setup.as_ref())).await }

#[tauri::command]
fn read_setup(path: PathBuf) -> Result<Setup, String> { Setup::read(&path) }

#[tauri::command]
async fn read_videos(app: State<'_, App>, paths: Vec<PathBuf>, sound: bool) -> Result<Vec<Item>, String> {
    work(&app, move |e| Ok(paths.iter().map(|p| e.video(p, sound)).collect::<Result<Vec<_>, _>>()?.into_iter().flatten().collect())).await
}

#[tauri::command]
async fn read_songs(app: State<'_, App>, paths: Vec<PathBuf>) -> Result<Vec<Song>, String> {
    work(&app, move |e| {
        let mut out = vec![];
        for p in paths { let i = e.probe(&p)?; if i.audio && i.dur >= 5.0 { out.push(Song { path: p.to_string_lossy().into_owned(), dur: i.dur, start: 0.0, full: i.dur, gap: 0.0, blend: None }); } }
        Ok(out)
    }).await
}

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
async fn title_image(app: State<'_, App>, png: String) -> Result<PathBuf, String> {
    work(&app, move |e| e.title_image(&base64::engine::general_purpose::STANDARD.decode(png).map_err(|e| e.to_string())?)).await
}

#[tauri::command]
async fn thumb(app: State<'_, App>, path: PathBuf, at: f64) -> Result<PathBuf, String> { work(&app, move |e| e.thumb(&path, at)).await }

#[tauri::command]
async fn wave(app: State<'_, App>, path: PathBuf) -> Result<PathBuf, String> { work(&app, move |e| e.wave(&path)).await }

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
fn save_project(app: State<'_, App>, project: Value, label: String, stamp: String) -> Result<(), String> { app.store.save(&project, &label, now(), &stamp) }
fn now() -> u64 { std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64) }

#[tauri::command]
fn save_file(path: PathBuf, project: Value) -> Result<PathBuf, String> {
    let path = if is_skvid(&path) { path } else { PathBuf::from(format!("{}.skvid", path.display())) };
    store::write_skvid(&path, &project, "", now()).map(|_| path).map_err(|e| format!("It could not be saved there: {e}"))
}

/// How an AI edits a movie: the same text as video-tool.shalomkarr.com/ai.txt.
#[tauri::command]
fn ai_guide() -> &'static str { include_str!("../../site/public/ai.txt") }

/// The movie as text for an AI; always a .json file, so nothing else can be written over.
#[tauri::command]
fn save_text(path: PathBuf, text: String) -> Result<PathBuf, String> {
    let path = if path.extension().is_some_and(|e| e.eq_ignore_ascii_case("json")) { path } else { PathBuf::from(format!("{}.json", path.display())) };
    std::fs::write(&path, text).map(|_| path).map_err(|e| format!("It could not be saved there: {e}"))
}
#[tauri::command]
fn read_text(path: PathBuf) -> Result<String, String> {
    if std::fs::metadata(&path).map_err(|e| e.to_string())?.len() > 5_000_000 { return Err("This file is too big to be an answer of an AI.".into()); }
    std::fs::read_to_string(&path).map_err(|_| "This file is not text.".into())
}

/// The movie in a .skvid file, and whether that file is one of the automatic saves.
#[tauri::command]
fn open_file(app: State<'_, App>, path: PathBuf) -> Result<(Value, bool), String> { Ok((store::read_skvid(&path)?["project"].take(), path.parent() == Some(&app.store.autosaves))) }

/// The .skvid file that was double-clicked to start the program.
#[tauri::command]
fn started_with() -> Option<PathBuf> { skvid_in(std::env::args(), &std::env::current_dir().ok()?) }
fn skvid_in(args: impl IntoIterator<Item = String>, cwd: &Path) -> Option<PathBuf> { args.into_iter().skip(1).map(|a| cwd.join(a)).find(|p| is_skvid(p) && p.is_file()) }
fn is_skvid(p: &Path) -> bool { p.extension().is_some_and(|e| e.eq_ignore_ascii_case("skvid")) }

/// The window test does not look for updates.
#[tauri::command]
fn looks_for_updates() -> bool { std::env::var_os("CAMP_MOVIE_DATA").is_none() }

/// Only for the window test: another window size, in the points the page counts in.
#[tauri::command]
fn test_size(w: tauri::WebviewWindow, width: f64, height: f64) -> Result<(), String> {
    if looks_for_updates() { return Err("only for tests".into()); }
    w.set_size(tauri::LogicalSize::new(width, height)).map_err(|e| e.to_string())
}

#[tauri::command]
fn show_autosaves(app: State<'_, App>) -> Result<(), String> {
    std::fs::create_dir_all(&app.store.autosaves).and_then(|_| std::process::Command::new("explorer.exe").arg(&app.store.autosaves).spawn()).map(|_| ()).map_err(|e| e.to_string())
}

#[tauri::command(async)]
fn find_files(folder: PathBuf, names: Vec<String>) -> std::collections::BTreeMap<String, PathBuf> { let mut out = Default::default(); engine::find(&folder, &names, &mut out, 8); out }

#[tauri::command(async)]
fn versions(app: State<'_, App>) -> Vec<Version> { app.store.versions() }

#[tauri::command]
fn version(app: State<'_, App>, id: String) -> Result<Value, String> { app.store.version(&id) }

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
    let test = std::env::var_os("CAMP_MOVIE_DATA").map(PathBuf::from); // the window test keeps its list apart from yours
    let mut b = tauri::Builder::default();
    if test.is_none() { // two windows would overwrite each other's list, so a second start hands its file to the first
        b = b.plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            if let Some(w) = app.get_webview_window("main") { let _ = w.unminimize(); let _ = w.set_focus(); }
            if let Some(f) = skvid_in(args, Path::new(&cwd)) { let _ = app.emit("open-file", f); }
        }));
    }
    b
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(move |app| {
            let res = app.path().resource_dir()?.join("resources");
            if let (Some(_), Some(w)) = (&test, app.get_webview_window("main")) { // tests run beside the screen, so nobody's mouse gets in the way
                w.set_skip_taskbar(true)?; w.unmaximize()?; w.set_size(tauri::PhysicalSize::new(1600, 900))?; w.set_position(tauri::PhysicalPosition::new(-20000, 0))?;
            }
            let autosaves = match &test { Some(t) => t.clone(), None => app.path().document_dir()?.join("Camp Movie Maker") }.join("Auto saves");
            let data = test.map_or_else(|| app.path().app_local_data_dir(), Ok)?;
            std::fs::create_dir_all(&data)?;
            let plain = |p: PathBuf| PathBuf::from(p.to_string_lossy().trim_start_matches(r"\\?\").to_string()); // ffmpeg lists and web links do not like \\?\ paths
            app.manage(App { store: Store { data: plain(data.clone()), autosaves: plain(autosaves) }, engine: Arc::new(Engine { ffmpeg: plain(res.join("ffmpeg.exe")), data: plain(data) }), stop: Default::default(), busy: Default::default() });
            Ok(())
        })
        .on_window_event(|w, e| if let tauri::WindowEvent::Destroyed = e { w.state::<App>().stop.store(true, Ordering::SeqCst); })
        .invoke_handler(tauri::generate_handler![load_folder, read_videos, read_songs, read_setup, find_block, new_block, title_image, thumb, wave, make_movie, stop_movie, load_project, save_project, save_file, open_file, ai_guide, save_text, read_text, started_with, looks_for_updates, test_size, show_autosaves, find_files, versions, version, cache_size, clear_cache, exists, default_folder, open_movie])
        .run(tauri::generate_context!())
        .expect("the window could not open");
}
