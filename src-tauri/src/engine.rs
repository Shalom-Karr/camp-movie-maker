//! Everything that touches video: reading files, sorting them into camp order, and building the movie with ffmpeg.
use crate::blends::blend as filters;
use crate::store::{is_ours, WORK};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::ffi::OsStr;
use std::fs;
use std::hash::{Hash, Hasher};
use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};

pub const STOPPED: &str = "stopped";
pub const VIDEO: [&str; 6] = ["mp4", "mov", "m4v", "avi", "wmv", "mkv"];
/// A setup file: the order, title blocks and sound of one camp. Nothing about any camp is built in.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Setup {
    /// name of the movie
    pub name: String,
    /// file names that begin with these are left out
    #[serde(default)]
    pub skip: Vec<String>,
    #[serde(default)]
    pub first: Option<Group>,
    pub weeks: Vec<Week>,
    #[serde(default)]
    pub last: Option<Group>,
    #[serde(default)]
    pub closing: Option<Words>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Group { pub r#match: Vec<String>, #[serde(default)] pub sound: bool }
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Words { #[serde(default)] pub top: String, pub title: String }
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Week { #[serde(default)] pub title: String, pub days: Vec<Day> }
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Day {
    /// 2026-07-06, for videos kept in a folder called 7.6.26
    #[serde(default)]
    pub date: String,
    #[serde(default)]
    pub top: String,
    pub title: String,
    /// words to look for in the file name; the title if empty
    #[serde(default, rename = "match")]
    pub words: Vec<String>,
    #[serde(default)]
    pub sound: bool,
}
impl Day { fn ymd(&self) -> Option<(u32, u32, u32)> { let n: Vec<u32> = self.date.split('-').map(|x| x.parse().ok()).collect::<Option<_>>()?; (n.len() == 3 && n[0] > 1999 && (1..=12).contains(&n[1]) && (1..=31).contains(&n[2])).then(|| (n[0], n[1], n[2])) } }

impl Setup {
    pub fn read(p: &Path) -> Res<Setup> {
        let t = fs::read_to_string(p).map_err(|_| "This file could not be read.".to_string())?;
        let mut s: Setup = serde_json::from_str(t.trim_start_matches('\u{feff}')).map_err(|e| format!("This is not a setup file for this program.\n\n{e}"))?;
        for w in &mut s.weeks { w.title = w.title.trim().to_uppercase(); for d in &mut w.days {
            d.top = d.top.trim().to_uppercase(); d.title = d.title.trim().to_uppercase();
            if d.words.is_empty() { d.words.push(d.title.clone()); }
            if d.words.iter().any(|w| flat(w).is_empty()) { return Err("A day in the setup file has no title.".into()); }
            if !d.date.is_empty() && d.ymd().is_none() { return Err(format!("{} has a date that is not like 2026-07-06: {}", d.title, d.date)); }
        } }
        if let Some(c) = &mut s.closing { c.top = c.top.trim().to_uppercase(); c.title = c.title.trim().to_uppercase(); }
        if s.first.iter().chain(&s.last).any(|g| g.r#match.iter().any(|w| flat(w).is_empty())) { return Err("\"match\" in the setup file has an empty word.".into()); }
        if s.weeks.iter().all(|w| w.days.is_empty()) { return Err("The setup file has no days in it.".into()); }
        Ok(s)
    }
    fn days(&self) -> Vec<(&Week, &Day)> { self.weeks.iter().flat_map(|w| w.days.iter().map(move |d| (w, d))).collect() }
    fn spot(&self, p: &Path) -> Spot {
        let (name, days) = (flat(&name_of(p)), self.days()); let has = |words: &[String]| words.iter().any(|w| name.contains(&flat(w)));
        let hits: Vec<usize> = (0..days.len()).filter(|&i| has(&days[i].1.words)).collect();
        if hits.len() == 1 { return Spot::Day(hits[0]); }
        if !hits.is_empty() { return Spot::Unknown; }
        if self.first.as_ref().is_some_and(|g| has(&g.r#match)) { return Spot::Start; }
        if self.last.as_ref().is_some_and(|g| has(&g.r#match)) { return Spot::End; }
        folder_day(p).and_then(|f| days.iter().position(|d| d.1.ymd() == Some(f))).map_or(Spot::Unknown, Spot::Day)
    }
}
fn flat(s: &str) -> String { s.to_uppercase().chars().filter(|c| c.is_alphanumeric()).collect() }
/// "Day 2" before "Day 10"
fn natural(s: &str) -> Vec<(u64, String)> {
    let mut v = vec![(0u64, String::new())];
    for c in s.to_lowercase().chars() {
        if let Some(d) = c.to_digit(10) { if !v[v.len() - 1].1.is_empty() { v.push((0, String::new())); } let l = v.len() - 1; v[l].0 = v[l].0.saturating_mul(10).saturating_add(d as u64); } else { let l = v.len() - 1; v[l].1.push(c); }
    }
    v
}
type Res<T> = Result<T, String>;

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Item {
    /// "video" or "block"
    pub kind: String,
    #[serde(default)]
    pub top: String,
    #[serde(default)]
    pub main: String,
    pub path: String,
    #[serde(default)]
    pub sound: bool,
    /// seconds in the movie, after cutting and speed
    pub dur: f64,
    #[serde(default, skip_serializing_if = "Edit::is_plain")]
    pub edit: Edit,
}
/// What detailed mode can change on one clip.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Edit {
    /// seconds into the file where the clip begins, and the length of the whole file (0 = not cut yet)
    pub start: f64,
    pub full: f64,
    pub speed: f64,
    pub vol: f64,
    /// quarter turns clockwise, in degrees
    pub turn: u32,
    pub fill: bool,
    pub bright: f64,
    pub color: f64,
    /// how the clip begins: "" = short fade, "cut" = nothing, or one of BLENDS over join_len seconds
    pub join: String,
    pub join_len: f64,
    /// "", in, out, left, right, up or down: a slow zoom or move over the whole clip
    pub motion: String,
    /// words and elements, bottom one first
    pub layers: Vec<Layer>,
}
/// Something drawn over the picture. The window draws it; img is that drawing, 1920x1080 and see-through.
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Layer {
    pub img: String,
    /// how long it stays, 0 = as long as the clip
    pub secs: f64,
    /// "", "bounce" or "sway"
    pub r#move: String,
}
impl Default for Edit { fn default() -> Self { Edit { start: 0.0, full: 0.0, speed: 1.0, vol: 1.0, turn: 0, fill: false, bright: 1.0, color: 1.0, join: String::new(), join_len: 1.0, motion: String::new(), layers: vec![] } } }
impl Edit { fn is_plain(&self) -> bool { *self == Edit::default() } fn pace(&self) -> f64 { self.speed.clamp(0.25, 8.0) } }
const FPS: u64 = 25;

/// A stretch of one clip, in movie frames.
struct Part<'a> { it: &'a Item, from: u64, len: u64, fade_in: bool, fade_out: bool }
/// One piece of the finished movie: a stretch of a clip, or two of them blending.
struct Piece<'a> { n: usize, a: Part<'a>, b: Option<Part<'a>> }

fn frames(it: &Item) -> u64 { ((it.dur * FPS as f64).round() as u64).max(1) }

/// Split the list into pieces. The window counts the same way (plan in player.js), so both agree on every time.
fn pieces(items: &[Item]) -> Vec<Piece<'_>> {
    let n = items.len();
    let blend = |k: usize| -> u64 { // frames that clip k shares with the one before it
        if k == 0 || k >= n || filters(&items[k].edit.join, 1.0).is_none() { return 0; }
        let d = ((items[k].edit.join_len.clamp(0.2, 3.0) * FPS as f64).round() as u64).min(frames(&items[k]) / 2).min(frames(&items[k - 1]) / 2);
        if d < 2 { 0 } else { d }
    };
    let soft = |k: usize| k == 0 || k >= n || items[k].edit.join != "cut" && blend(k) == 0;
    let mut out = vec![];
    for (k, it) in items.iter().enumerate() {
        let (head, tail, len, video) = (blend(k), blend(k + 1), frames(it), it.kind != "block");
        if head > 0 { let p = &items[k - 1]; out.push(Piece { n: k, a: Part { it: p, from: frames(p) - head, len: head, fade_in: false, fade_out: false }, b: Some(Part { it, from: 0, len: head, fade_in: false, fade_out: false }) }); }
        if len > head + tail { out.push(Piece { n: k, a: Part { it, from: head, len: len - head - tail, fade_in: video && soft(k), fade_out: video && soft(k + 1) }, b: None }); }
    }
    out
}

impl Part<'_> {
    fn secs(&self) -> f64 { self.len as f64 / FPS as f64 }
    fn input(&self) -> Vec<String> {
        let e = &self.it.edit;
        args(&["-ss", &format!("{:.4}", e.start.max(0.0) + self.from as f64 / FPS as f64 * e.pace()), "-t", &format!("{:.4}", self.secs() * e.pace() + 1.0), "-i", &self.it.path])
    }
    /// The layers that show in this stretch, and for how many frames of the clip (0 = all).
    fn layers(&self) -> Vec<(&Layer, u64)> {
        self.it.edit.layers.iter().filter_map(|c| { let end = (c.secs * FPS as f64).round() as u64; if end == 0 || end >= frames(self.it) { Some((c, 0)) } else { (end > self.from).then_some((c, end)) } }).collect()
    }
    /// The zoom or move, smooth because it does not round to whole pixels. pose in player.js is the same thing.
    fn motion(&self) -> String {
        let p = format!("((on-1+{})/{})", self.from, (frames(self.it) - 1).max(1));
        let (z, x, y) = match self.it.edit.motion.as_str() {
            "in" => (format!("(1+0.25*{p})"), "0.5".into(), "0.5".into()), "out" => (format!("(1.25-0.25*{p})"), "0.5".into(), "0.5".into()),
            "left" => ("1.2".into(), format!("(1-{p})"), "0.5".into()), "right" => ("1.2".into(), p, "0.5".into()),
            "up" => ("1.2".into(), "0.5".into(), format!("(1-{p})")), "down" => ("1.2".into(), "0.5".to_string(), p), _ => return String::new(),
        };
        let (l, t) = (format!("W*(1-1/{z})*{x}"), format!("H*(1-1/{z})*{y}")); let (r, b) = (format!("{l}+W/{z}"), format!("{t}+H/{z}"));
        format!(",perspective=eval=frame:sense=source:interpolation=linear:x0='{l}':y0='{t}':x1='{r}':y1='{t}':x2='{l}':y2='{b}':x3='{r}':y3='{b}'")
    }
    /// 1080p25 picture of exactly this many frames, from input k to [out]; the last picture is held if the file runs out early. first = the input with its first layer.
    fn picture(&self, k: usize, first: usize, out: &str) -> String {
        let e = &self.it.edit; let mut f = format!("[{k}:v:0]");
        if e.pace() != 1.0 { f += &format!("setpts=PTS/{},", e.pace()); }
        f += "fps=25:start_time=0,";
        f += match e.turn { 90 => "transpose=1,", 180 => "hflip,vflip,", 270 => "transpose=2,", _ => "" };
        f += if e.fill { "scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080,setsar=1" } else { "scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:-1:-1,setsar=1" };
        if e.color != 1.0 { f += &format!(",eq=saturation={:.2}", e.color.clamp(0.0, 2.0)); }
        if e.bright != 1.0 { let b = e.bright.clamp(0.2, 2.0); f += &format!(",colorchannelmixer=rr={b:.2}:gg={b:.2}:bb={b:.2}"); }
        f += &format!(",tpad=stop_mode=clone:stop=-1,trim=end_frame={}", self.len);
        f += &self.motion();
        let t = self.from as f64 / FPS as f64;
        for (n, (layer, end)) in self.layers().into_iter().enumerate() {
            let still = if end == 0 { "null".into() } else { // a layer for part of the clip fades in and out; time runs from the start of the clip
                format!("format=rgba,loop=loop=-1:size=1,setpts=N/25/TB+{t}/TB,trim=end={0},fade=t=in:d=0.3:alpha=1,fade=t=out:st={1:.2}:d=0.3:alpha=1,setpts=PTS-{t}/TB", end as f64 / FPS as f64, (end as f64 / FPS as f64 - 0.3).max(0.0))
            };
            let go = match layer.r#move.as_str() { "bounce" => format!("x=0:y='-20*abs(sin((t+{t})*3.8))':"), "sway" => format!("x='26*sin((t+{t})*2.5)':y=0:"), _ => String::new() };
            f += &format!("[{out}p{n}];[{}:v:0]{still}[{out}w{n}];[{out}p{n}][{out}w{n}]overlay={go}eof_action={}", first + n, if end == 0 { "repeat" } else { "pass" });
        }
        if self.fade_in { f += ",fade=t=in:d=0.3"; }
        if self.fade_out { f += &format!(",fade=t=out:st={:.2}:d=0.3", (self.secs() - 0.3).max(0.0)); }
        f + &format!(",format=yuv420p[{out}]")
    }
    fn sound(&self) -> String {
        let e = &self.it.edit; let mut f = "aresample=48000:async=1:first_pts=0,aformat=channel_layouts=stereo".to_string();
        let mut left = e.pace(); // atempo is only clean between half and double speed
        while left < 0.5 { f += ",atempo=0.5"; left *= 2.0; } while left > 2.0 { f += ",atempo=2"; left /= 2.0; }
        if left != 1.0 { f += &format!(",atempo={left}"); }
        if e.vol != 1.0 { f += &format!(",volume={:.2}", e.vol.clamp(0.0, 2.0)); }
        if self.fade_in { f += ",afade=t=in:d=0.3"; }
        if self.fade_out { f += &format!(",afade=t=out:st={:.2}:d=0.3", (self.secs() - 0.3).max(0.0)); }
        f + &format!(",apad,atrim=end_sample={}", self.len * 48000 / FPS)
    }
}
#[derive(Clone, Debug, Serialize, Deserialize)]
/// dur = how much of it is used, from start on; full = the whole file (0 in lists from before 1.6); gap = seconds without music before it; blend = how long it blends with the one before it, when the window has already worked that out.
pub struct Song { pub path: String, pub dur: f64, #[serde(default)] pub start: f64, #[serde(default)] pub full: f64, #[serde(default)] pub gap: f64, #[serde(default, skip_serializing_if = "Option::is_none")] pub blend: Option<f64> }
/// The songs in the order they play, the list starting over until the time is filled: which song, and the space before it. The first song's gap is only for the start of the movie. ui/songs.js (lay) counts the same way, and turns songs with their own days or places into a plain list first (forMovie).
fn turns(songs: &[Song], secs: f64) -> Vec<(usize, f64)> {
    let (mut out, mut have) = (vec![], 0.0);
    while have < secs {
        let k = out.len(); let n = k % songs.len(); let gap = if k > 0 && n == 0 { 0.0 } else { songs[n].gap.max(0.0) };
        have += songs[n].dur + if gap > 0.0 || k == 0 { gap } else { -songs[(k - 1) % songs.len()].overlap(&songs[n]) };
        out.push((n, gap));
    }
    out
}
impl Song {
    /// Songs blend for 2 seconds; two parts that belong together just go on. ui/songs.js counts the same way.
    fn overlap(&self, next: &Song) -> f64 { if let Some(b) = next.blend { b.clamp(0.0, 2.0) } else if self.path == next.path && (self.start + self.dur - next.start).abs() < 0.05 { 0.0 } else { 2.0 } }
}
#[derive(Clone, Debug, Serialize, Deserialize)]
/// levels = where the music gets louder or quieter: the moment in the movie, and how much is added from there on (it starts at 1).
pub struct Project { pub items: Vec<Item>, pub songs: Vec<Song>, pub volume: f64, pub folder: String, pub name: String, #[serde(default)] pub levels: Vec<(f64, f64)> }
#[derive(Debug, Default)]
pub struct Info { pub dur: f64, pub video: bool, pub audio: bool }

/// Where ffmpeg and the saved title blocks live.
pub struct Engine { pub ffmpeg: PathBuf, pub data: PathBuf }

fn err<E: std::fmt::Display>(e: E) -> String { e.to_string() }
fn name_of(p: &Path) -> String { p.file_name().unwrap_or_default().to_string_lossy().into_owned() }
fn is_video(p: &Path) -> bool { p.extension().and_then(OsStr::to_str).is_some_and(|e| VIDEO.contains(&e.to_lowercase().as_str())) }
fn hash(parts: impl Hash) -> String { let mut h = std::collections::hash_map::DefaultHasher::new(); parts.hash(&mut h); format!("{:016x}", h.finish()) }

fn walk(dir: &Path, out: &mut Vec<PathBuf>) {
    let Ok(rd) = fs::read_dir(dir) else { return };
    let mut all: Vec<_> = rd.flatten().collect();
    all.sort_by_cached_key(|e| natural(&e.file_name().to_string_lossy()));
    for e in all {
        match e.file_type() { Ok(t) if t.is_dir() => walk(&e.path(), out), Ok(t) if t.is_file() && is_video(&e.path()) => out.push(e.path()), _ => {} }
    }
}

/// Year, month and day from "7.21.26" or "7.21.2026" anywhere in the folder part of a path.
fn folder_day(p: &Path) -> Option<(u32, u32, u32)> {
    p.parent()?.components().rev().find_map(|c| {
        let n: Vec<u32> = c.as_os_str().to_str()?.split('.').map(|x| x.parse().ok()).collect::<Option<_>>()?;
        (n.len() == 3).then(|| (if n[2] < 100 { 2000 + n[2] } else { n[2] }, n[0], n[1]))
    })
}

#[derive(Debug, PartialEq)]
enum Spot { Start, Day(usize), End, Unknown }

/// Look for files by name in a folder and everything under it.
pub fn find(dir: &Path, names: &[String], out: &mut BTreeMap<String, PathBuf>, deep: u32) {
    for e in fs::read_dir(dir).into_iter().flatten().flatten() {
        match e.file_type() {
            Ok(t) if t.is_dir() && deep > 0 => find(&e.path(), names, out, deep - 1),
            Ok(t) if t.is_file() => { let n = e.file_name().to_string_lossy().to_lowercase(); if names.contains(&n) { out.entry(n).or_insert_with(|| e.path()); } }
            _ => {}
        }
    }
}

impl Engine {
    fn cmd(&self) -> Command {
        let mut c = Command::new(&self.ffmpeg);
        #[cfg(windows)]
        std::os::windows::process::CommandExt::creation_flags(&mut c, 0x0800_0000); // no black console window
        c.args(["-hide_banner", "-nostdin"]);
        c
    }

    pub fn probe(&self, p: &Path) -> Res<Info> {
        let o = self.cmd().arg("-i").arg(p).stdin(Stdio::null()).output().map_err(|e| format!("The video tool did not start: {e}"))?;
        Ok(parse_info(&String::from_utf8_lossy(&o.stderr)))
    }

    /// Run ffmpeg, reporting seconds done; ffmpeg's own words come back on failure.
    fn run(&self, args: &[String], tick: &mut dyn FnMut(f64), stop: &AtomicBool) -> Res<()> {
        let mut p = self.cmd().args(["-y", "-v", "error", "-progress", "pipe:1"]).args(args).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn().map_err(err)?;
        let mut e = p.stderr.take().unwrap();
        let said = std::thread::spawn(move || { let mut b = vec![]; let _ = e.read_to_end(&mut b); String::from_utf8_lossy(&b).into_owned() });
        for line in BufReader::new(p.stdout.take().unwrap()).lines().map_while(Result::ok) {
            if stop.load(Ordering::Relaxed) { let _ = p.kill(); let _ = p.wait(); return Err(STOPPED.into()); }
            if let Some(us) = line.strip_prefix("out_time_us=").and_then(|x| x.trim().parse::<f64>().ok()) { tick((us / 1e6).max(0.0)); }
        }
        let ok = p.wait().map_err(err)?.success();
        let said = said.join().unwrap_or_default();
        if ok { Ok(()) } else { Err(said.trim().chars().rev().take(500).collect::<Vec<_>>().into_iter().rev().collect()) }
    }

    pub fn video(&self, p: &Path, sound: bool) -> Res<Option<Item>> {
        let i = self.probe(p)?;
        Ok((i.video && i.dur > 0.0).then(|| Item { kind: "video".into(), top: String::new(), main: String::new(), path: p.to_string_lossy().into_owned(), sound: sound && i.audio, dur: i.dur, edit: Edit::default() }))
    }

    /// Not in "blocks": version 1.6.1 drew title blocks without their words there. The window draws those again (redraw in app.js).
    fn block_path(&self, top: &str, main: &str) -> PathBuf { self.data.join("title blocks").join(hash((top, main)) + ".mp4") }

    /// A title block that was drawn before.
    pub fn ready_block(&self, top: &str, main: &str) -> Option<Item> {
        let p = self.block_path(top, main);
        let dur = self.probe(&p).ok().filter(|i| i.video)?.dur;
        Some(Item { path: p.to_string_lossy().into_owned(), dur, ..blank(top, main) })
    }

    /// A new title block from pictures drawn by the window (25 a second, JPEG).
    pub fn new_block(&self, top: &str, main: &str, frames: &[Vec<u8>]) -> Res<Item> {
        let p = self.block_path(top, main);
        if !p.exists() {
            fs::create_dir_all(p.parent().unwrap()).map_err(err)?;
            let part = p.with_extension("part.mp4");
            let mut c = self.cmd();
            c.args(["-y", "-v", "error", "-f", "image2pipe", "-c:v", "mjpeg", "-r", "25", "-i", "pipe:0"]).args(LOOK).arg(&part);
            let mut k = c.stdin(Stdio::piped()).stdout(Stdio::null()).stderr(Stdio::null()).spawn().map_err(err)?;
            let mut i = k.stdin.take().unwrap();
            for f in frames { i.write_all(f).map_err(err)?; }
            drop(i);
            if !k.wait().map_err(err)?.success() { return Err("The title block could not be made.".into()); }
            fs::rename(&part, &p).map_err(err)?;
        }
        self.ready_block(top, main).ok_or_else(|| "The title block could not be made.".into())
    }

    /// Keep the drawing of a layer; the same drawing always gets the same name.
    pub fn title_image(&self, png: &[u8]) -> Res<PathBuf> {
        let p = self.data.join("titles").join(hash(png) + ".png");
        if !p.exists() { fs::create_dir_all(p.parent().unwrap()).map_err(err)?; fs::write(&p, png).map_err(err)?; }
        Ok(p)
    }

    pub fn thumb(&self, p: &Path, at: f64) -> Res<PathBuf> {
        let m = fs::metadata(p).map_err(err)?;
        let out = self.data.join("thumbs").join(hash((p, m.len(), m.modified().ok(), format!("{at:.1}"))) + ".jpg");
        if out.exists() { return Ok(out); }
        fs::create_dir_all(out.parent().unwrap()).map_err(err)?;
        for at in [format!("{at:.1}").as_str(), "0"] {
            let ok = self.cmd().args(["-y", "-v", "error", "-ss", at, "-i"]).arg(p).args(["-frames:v", "1", "-vf", "scale=320:180:force_original_aspect_ratio=increase,crop=320:180", "-q:v", "4"]).arg(&out).status().map_err(err)?.success();
            if ok && out.exists() { return Ok(out); }
        }
        Err("no picture".into())
    }

    /// A picture of how loud a sound file is from start to end.
    pub fn wave(&self, p: &Path) -> Res<PathBuf> {
        let m = fs::metadata(p).map_err(err)?;
        let out = self.data.join("thumbs").join(hash((p, m.len(), m.modified().ok(), "wave")) + ".png");
        if out.exists() { return Ok(out); }
        fs::create_dir_all(out.parent().unwrap()).map_err(err)?;
        let ok = self.cmd().args(["-y", "-v", "error", "-i"]).arg(p).args(["-filter_complex", "[0:a:0]aformat=channel_layouts=mono,showwavespic=s=1000x100:colors=#57c99a:scale=sqrt", "-frames:v", "1"]).arg(&out).status().map_err(err)?.success();
        if ok && out.exists() { Ok(out) } else { Err("no picture".into()) }
    }

    /// The videos in a folder, plus notes about anything unusual. With a setup file: its order, sound and title blocks (path is empty until the window draws them). Without: by name, each with its own sound.
    pub fn arrange(&self, folder: &Path, setup: Option<&Setup>) -> Res<(Vec<Item>, Vec<String>)> {
        let mut files = vec![];
        walk(folder, &mut files);
        let made: Vec<PathBuf> = files.iter().filter_map(|p| Some(p.with_file_name(format!("{}.mp4", name_of(p).strip_suffix(PLAIN)?)))).collect(); // movies from this program
        files.retain(|p| !made.contains(p) && !name_of(p).ends_with(PLAIN) && !p.components().any(|c| c.as_os_str() == WORK));
        let (mut items, mut notes, mut unread) = (vec![], vec![], vec![]);
        let mut add = |items: &mut Vec<Item>, p: &PathBuf, sound| -> Res<()> { match self.video(p, sound)? { Some(v) => items.push(v), None => unread.push(name_of(p)) } Ok(()) };
        if let Some(s) = setup {
            files.retain(|p| { let n = name_of(p).to_uppercase(); !s.skip.iter().chain([&s.name]).any(|x| !x.is_empty() && n.starts_with(&x.to_uppercase())) });
            let (mut first, mut last, mut other, mut found) = (vec![], vec![], vec![], BTreeMap::<usize, Vec<PathBuf>>::new());
            for p in files { match s.spot(&p) { Spot::Start => first.push(p), Spot::End => last.push(p), Spot::Day(d) => found.entry(d).or_default().push(p), Spot::Unknown => other.push(p) } }
            for p in &first { add(&mut items, p, s.first.as_ref().is_some_and(|g| g.sound))?; }
            let (days, mut week) = (s.days(), None);
            for (&d, ps) in &found {
                let (w, day) = days[d];
                if week != Some(w as *const Week) { week = Some(w); if !w.title.is_empty() { items.push(blank("", &w.title)); } }
                items.push(blank(&day.top, &day.title));
                for p in ps { add(&mut items, p, day.sound)?; }
                if ps.len() > 1 { notes.push(format!("{} has {} videos. Remove the ones you do not want.", day.title, ps.len())); }
            }
            for p in &last { add(&mut items, p, s.last.as_ref().is_some_and(|g| g.sound))?; }
            if let Some(c) = s.closing.as_ref().filter(|_| !last.is_empty()) { items.push(blank(&c.top, &c.title)); }
            for p in &other { add(&mut items, p, false)?; }
            if !other.is_empty() { notes.push(format!("{} did not match a day in the setup and went to the end of the movie: {}", other.len(), other.iter().map(|p| name_of(p)).collect::<Vec<_>>().join(", "))); }
            let miss: Vec<_> = (0..days.len()).filter(|d| !found.contains_key(d)).map(|d| days[d].1.title.as_str()).collect();
            if !found.is_empty() && !miss.is_empty() { notes.push(format!("No video found for: {}", miss.join(", "))); }
        } else { for p in &files { add(&mut items, p, true)?; } }
        if !unread.is_empty() { notes.push(format!("These files could not be read: {}", unread.join(", "))); }
        Ok((items, notes))
    }

    /// One piece as a picture file and a wav of exactly the same length. Both are named after everything that shaped them, so an unchanged piece is reused.
    fn segment(&self, p: &Piece, work: &Path, tick: &mut dyn FnMut(f64), stop: &AtomicBool) -> Res<(PathBuf, PathBuf)> {
        let parts: Vec<&Part> = std::iter::once(&p.a).chain(&p.b).collect(); let len = p.a.len;
        let mut stamp = vec![];
        for x in &parts { let m = fs::metadata(&x.it.path).map_err(|_| format!("This file is not there any more: {}", x.it.path))?; stamp.push((m.len(), m.modified().ok())); }
        let mut x: Vec<String> = parts.iter().flat_map(|p| p.input()).collect(); let mut n = parts.len();
        let img: Vec<usize> = parts.iter().map(|p| { let first = n; for l in p.layers() { x.extend(args(&["-i", &l.0.img])); n += 1; } first }).collect();
        let look = match &p.b {
            None => p.a.picture(0, img[0], "v"),
            Some(b) => format!("{};{};{},tpad=stop_mode=clone:stop=-1,trim=end_frame={len}[v]", p.a.picture(0, img[0], "a"), b.picture(1, img[1], "b"), filters(&b.it.edit.join, b.secs()).unwrap_or_default()),
        };
        x.extend(args(&["-filter_complex", &look, "-map", "[v]"])); x.extend(args(&LOOK));
        let v = work.join(hash((&x, &stamp)) + ".mp4");
        if !v.exists() {
            let part = v.with_extension("part.mp4"); x.push(s(&part));
            self.run(&x, tick, stop)?;
            if (self.probe(&part)?.dur - p.a.secs()).abs() > 0.05 { return Err(format!("This part of the video has no picture: {}", parts[parts.len() - 1].it.path)); }
            fs::rename(&part, &v).map_err(err)?;
        }
        let (mut x, mut f, mut real) = (vec![], vec![], vec![]);
        for (k, p) in parts.iter().enumerate() {
            let own = p.it.sound && p.it.edit.vol > 0.0 && self.probe(Path::new(&p.it.path))?.audio; real.push(own.then_some(stamp[k]));
            if own { x.extend(p.input()); f.push(format!("[{k}:a:0]{}", p.sound())); } else { x.extend(args(&["-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo"])); f.push(format!("[{k}:a:0]atrim=end_sample={}", len * 48000 / FPS)); }
        }
        let f = if parts.len() == 1 { format!("{}[o]", f[0]) } else { let d = p.a.secs(); format!("{},afade=t=out:d={d}:curve=qsin[a];{},afade=t=in:d={d}:curve=qsin[b];[a][b]amix=inputs=2:normalize=0[o]", f[0], f[1]) };
        x.extend(args(&["-filter_complex", &f, "-map", "[o]", "-c:a", "pcm_s16le"]));
        let a = work.join(hash((&x, &real)) + ".wav");
        if !a.exists() { let part = a.with_extension("part.wav"); x.push(s(&part)); self.run(&x, &mut |_| {}, stop)?; fs::rename(&part, &a).map_err(err)?; }
        Ok((v, a))
    }

    /// Build the movie. The music is also saved apart from the camp sound, so it can be swapped later.
    pub fn make(&self, p: &Project, say: &mut dyn FnMut(&str, f64), stop: &AtomicBool) -> Res<PathBuf> {
        if p.items.is_empty() { return Err("There is nothing in the movie yet.".into()); }
        for f in p.items.iter().map(|i| &i.path).chain(p.songs.iter().map(|x| &x.path)) { if !Path::new(f).exists() { return Err(format!("This file is not there any more: {f}")); } }
        let name: String = p.name.chars().filter(|c| !c.is_control() && !"\\/:*?\"<>|".contains(*c)).collect();
        let name = name.trim().trim_end_matches('.'); let name = if name.is_empty() { "Camp movie" } else { name };
        let out = PathBuf::from(&p.folder); let work = out.join(WORK); fs::create_dir_all(&work).map_err(err)?;
        let all = pieces(&p.items); let total: f64 = all.iter().map(|x| x.a.secs()).sum();
        if let Some(free) = free_space(&out) { if free < total * 5e6 { return Err(format!("Not enough space on this drive: about {:.0} GB needed, {:.0} GB free.", total * 5e-3 + 0.5, free / 1e9)); } }
        let (mut segs, mut done) = (vec![], 0.0);
        for x in &all {
            let (k, it) = (x.n, &p.items[x.n]);
            let label = format!("{} of {}: {}", k + 1, p.items.len(), if it.kind == "block" { it.main.clone() } else { name_of(Path::new(&it.path)) });
            say(&label, 85.0 * done / total);
            segs.push(self.segment(x, &work, &mut |t| say(&label, 85.0 * (done + t.min(x.a.secs())) / total), stop)?);
            done += x.a.secs();
        }
        let n = total;
        let list = |f: &str, it: Vec<&PathBuf>| -> Res<Vec<String>> {
            let l = work.join(f); fs::write(&l, it.iter().map(|x| format!("file '{}'\n", s(x).replace('\\', "/").replace('\'', "'\\''"))).collect::<String>()).map_err(err)?;
            Ok(args(&["-f", "concat", "-safe", "0", "-i", &s(&l)]))
        };
        let file = |tail: &str| s(&out.join(format!("{name}{tail}"))); let (plain, music, last) = (file(PLAIN), file(" (music only).m4a"), file(".mp4"));
        let done_audio = ["-c:v", "copy", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart"];
        let mut x = list("picture.txt", segs.iter().map(|x| &x.0).collect())?; x.extend(list("sound.txt", segs.iter().map(|x| &x.1).collect())?);
        x.extend(args(&["-map", "0:v", "-map", "1:a"])); x.extend(args(&done_audio)); x.push(plain.clone());
        self.run(&x, &mut |t| say("Putting it all together", 85.0 + 5.0 * (t / n).min(1.0)), stop)?;
        let mut result = plain.clone();
        if !p.songs.is_empty() {
            if let Some(b) = p.songs.iter().find(|x| x.dur < 0.99) { return Err(format!("This song is shorter than a second: {}", b.path)); }
            let (many, order) = (p.songs.len(), turns(&p.songs, n + 3.0)); let used = order.len();
            let mut f: Vec<String> = p.songs.iter().enumerate().take(used).map(|(k, g)| {
                let turns: Vec<_> = (k..used).step_by(many).map(|i| format!("[s{i}]")).collect();
                format!("[{k}:a:0]aresample=48000,aformat=channel_layouts=stereo,atrim=start={}:duration={},asetpts=PTS-STARTPTS,asplit={}{}", g.start, g.dur, turns.len(), turns.concat())
            }).collect();
            for (i, &(g, gap)) in order.iter().enumerate() { // around a space without music the song fades out, and the next one waits
                let mut x = vec![]; if order.get(i + 1).is_some_and(|o| o.1 > 0.0) { x.push(format!("afade=t=out:st={}:d=1", (p.songs[g].dur - 1.0).max(0.0))); }
                if gap > 0.0 { x.push(format!("afade=t=in:d=0.3,adelay={}S:all=1", (gap * 48000.0).round())); }
                f.push(format!("[s{i}]{}[t{i}]", if x.is_empty() { "anull".into() } else { x.join(",") }));
            }
            let mut cur = "[t0]".to_string();
            for i in 1..used {
                let over = p.songs[(i - 1) % many].overlap(&p.songs[i % many]); let join = if order[i].1 > 0.0 || over < 0.01 { "concat=n=2:v=0:a=1".to_string() } else { format!("acrossfade=d={over}:c1=tri:c2=tri") };
                f.push(format!("{cur}[t{i}]{join}[m{i}]")); cur = format!("[m{i}]");
            }
            let louder = if p.levels.is_empty() { String::new() } else { // each step takes 0.3 seconds, half before its moment and half after
                format!("volume=eval=frame:volume='max(0,1{})',alimiter=limit=0.97:level=0,", p.levels.iter().map(|(t, by)| format!("{by:+.4}*clip((t-{t:.3})/0.3+0.5,0,1)")).collect::<String>())
            };
            f.push(format!("{cur}atrim=0:{n},{louder}afade=t=in:d=0.5,afade=t=out:st={}:d=3[bed]", (n - 3.0).max(0.0)));
            let mut x: Vec<String> = p.songs.iter().take(used).flat_map(|g| ["-i".to_string(), g.path.clone()]).collect();
            let plan = work.join("music.txt"); fs::write(&plan, f.join(";\n")).map_err(err)?; // a short part that plays many times is too long for a command line
            x.extend(args(&["-/filter_complex", &s(&plan), "-map", "[bed]", "-c:a", "aac", "-b:a", "128k", &music]));
            self.run(&x, &mut |t| say("Adding the music", 90.0 + 5.0 * (t / n).min(1.0)), stop)?;
            // the music goes quiet by itself wherever a day keeps its own sound
            let mix = format!("[0:a]asplit=2[camp][key];[1:a]volume={:.2},apad[bed];[bed][key]sidechaincompress=threshold=0.015:ratio=14:attack=150:release=700[low];[camp][low]amix=inputs=2:normalize=0:duration=first,alimiter=limit=0.95:level=0[a]", p.volume.clamp(0.0, 1.0));
            let mut x = args(&["-i", &plain, "-i", &music, "-filter_complex", &mix, "-map", "0:v", "-map", "[a]"]); x.extend(args(&done_audio)); x.push(last.clone());
            self.run(&x, &mut |t| say("Adding the music", 95.0 + 5.0 * (t / n).min(1.0)), stop)?;
            result = last;
        }
        let keep: Vec<&PathBuf> = segs.iter().flat_map(|x| [&x.0, &x.1]).collect(); // pieces of removed items would only fill the drive
        for e in fs::read_dir(&work).map_err(err)?.flatten() { if is_ours(&e.path()) && !keep.contains(&&e.path()) { let _ = fs::remove_file(e.path()); } }
        say("Done", 100.0);
        Ok(result.into())
    }
}

const PLAIN: &str = " (no music).mp4";
fn blank(top: &str, main: &str) -> Item { Item { kind: "block".into(), top: top.into(), main: main.into(), path: String::new(), sound: false, dur: 2.0, edit: Edit::default() } }
/// At most 9 Mbit a second, so 27 minutes stay under 2 GB. The slower preset makes up for the bits that phone videos would take without a limit.
const LOOK: [&str; 17] = ["-an", "-c:v", "libx264", "-preset", "fast", "-crf", "19", "-maxrate", "9M", "-bufsize", "12M", "-pix_fmt", "yuv420p", "-r", "25", "-video_track_timescale", "12800"];
fn args(a: &[&str]) -> Vec<String> { a.iter().map(|x| x.to_string()).collect() }
fn s(p: &Path) -> String { p.to_string_lossy().into_owned() }

fn parse_info(t: &str) -> Info {
    let dur = t.split("Duration: ").nth(1).and_then(|x| x.split(',').next()).and_then(|x| x.trim().split(':').map(|n| n.parse::<f64>().ok()).try_fold(0.0, |a, n| n.map(|n| a * 60.0 + n))).unwrap_or(0.0);
    let has = |k: &str| t.lines().any(|l| l.trim_start().starts_with("Stream #") && l.contains(k) && !l.contains("(attached pic)"));
    Info { dur, video: has(" Video: "), audio: has(" Audio: ") }
}

#[cfg(windows)]
fn free_space(p: &Path) -> Option<f64> {
    let w: Vec<u16> = std::os::windows::ffi::OsStrExt::encode_wide(p.as_os_str()).chain([0]).collect(); let mut free = 0u64;
    // SAFETY: w is a zero-terminated path and free outlives the call
    (unsafe { windows_sys::Win32::Storage::FileSystem::GetDiskFreeSpaceExW(w.as_ptr(), &mut free, std::ptr::null_mut(), std::ptr::null_mut()) } != 0).then_some(free as f64)
}
#[cfg(not(windows))]
fn free_space(_: &Path) -> Option<f64> { None }

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn names_go_to_the_right_place() {
        let s = Setup::read(&Path::new(env!("CARGO_MANIFEST_DIR")).join("../setups/camp-bounce-2026.json")).unwrap();
        assert_eq!((s.days().len(), s.weeks.len()), (22, 5));
        let day = |t: &str| Spot::Day(s.days().iter().position(|d| d.1.title == t).unwrap());
        for (p, want) in [
            (r"C:\v\freeze pop.mp4", day("FREEZEPOP")), (r"C:\v\7.6.2026\final.mp4", day("DRAWSTRING")), (r"C:\v\8.5.26\movie.mp4", day("SNAPSHOT")), (r"C:\v\High Chair v2.mp4", day("HIGHCHAIR")),
            (r"C:\v\Highlights.mp4", Spot::Start), (r"C:\v\Favorite part of camp.mp4", Spot::End), (r"C:\v\random.mp4", Spot::Unknown), (r"C:\v\bedtime and keyboard.mp4", Spot::Unknown), (r"C:\v\7.12.26\x.mp4", Spot::Unknown), (r"C:\v\7.6.25\x.mp4", Spot::Unknown),
        ] { assert_eq!(s.spot(Path::new(p)), want, "{p}"); }
        let mut v = ["Day 10", "day 2", "Day 1b", "Day 1"]; v.sort_by_key(|x| natural(x)); assert_eq!(v, ["Day 1", "Day 1b", "day 2", "Day 10"]);
    }
    #[test]
    fn wrong_setup_files_are_explained() {
        let f = std::env::temp_dir().join(format!("cmm-setup-{}.json", std::process::id()));
        for (text, want) in [
            ("hello", "not a setup file"), (r#"{"name":"x","weeks":[]}"#, "no days"), (r#"{"name":"x","weeks":[{"days":[{"title":"A","sond":true}]}]}"#, "sond"),
            (r#"{"name":"x","weeks":[{"days":[{"title":"A","date":"7/6/27"}]}]}"#, "7/6/27"), (r#"{"name":"x","weeks":[{"days":[{"title":" "}]}]}"#, "no title"),
        ] { fs::write(&f, text).unwrap(); let e = Setup::read(&f).unwrap_err(); assert!(e.contains(want), "{text}: {e}"); }
        fs::write(&f, "\u{feff}{\"name\":\"Camp 2027\",\"weeks\":[{\"days\":[{\"title\":\"pool day\"}]}]}").unwrap();
        let s = Setup::read(&f).unwrap(); assert_eq!(s.spot(Path::new("Pool Day.mp4")), Spot::Day(0)); fs::remove_file(&f).unwrap();
    }
    #[test]
    fn list_becomes_pieces() {
        let clip = |kind: &str, dur: f64, join: &str| Item { kind: kind.into(), top: String::new(), main: String::new(), path: "x".into(), sound: true, dur, edit: Edit { join: join.into(), ..Edit::default() } };
        let see = |v: &[Item]| pieces(v).iter().map(|p| (p.n, p.a.from, p.a.len, p.a.fade_in, p.a.fade_out, p.b.is_some())).collect::<Vec<_>>();
        assert_eq!(see(&[clip("block", 2.0, ""), clip("video", 4.0, ""), clip("video", 4.0, "cut")]), [(0, 0, 50, false, false, false), (1, 0, 100, true, false, false), (2, 0, 100, false, true, false)]);
        // a one second blend is taken from the end of one clip and the start of the next
        assert_eq!(see(&[clip("video", 4.0, "fade"), clip("video", 4.0, "fade")]), [(0, 0, 75, true, false, false), (1, 75, 25, false, false, true), (1, 25, 75, false, true, false)]);
        // short clips blend for at most half their length, and a clip that is all blend has no middle
        assert_eq!(see(&[clip("video", 4.0, ""), clip("video", 0.4, "fade"), clip("video", 4.0, "fade")]), [(0, 0, 95, true, false, false), (1, 95, 5, false, false, true), (2, 5, 5, false, false, true), (2, 5, 95, false, true, false)]);
        // unknown names act like the usual fade; lists saved before detailed mode still open
        assert!(see(&[clip("video", 1.0, ""), clip("video", 1.0, "x;y")])[1].3);
        let old: Item = serde_json::from_str(r#"{"kind":"video","path":"a","dur":3.0}"#).unwrap(); assert!(old.edit.is_plain() && !serde_json::to_string(&old).unwrap().contains("edit"));
    }
    #[test]
    fn reads_what_ffmpeg_says() {
        let i = parse_info("  Duration: 00:01:02.50, start: 0\n  Stream #0:0[0x1](und): Video: h264, 1920x1080\n  Stream #0:1: Audio: aac");
        assert_eq!((i.dur, i.video, i.audio), (62.5, true, true));
        let i = parse_info("  Duration: 00:03:00.00\n  Stream #0:0: Audio: mp3\n  Stream #0:1: Video: mjpeg, 500x500 (attached pic)");
        assert!(!i.video && i.audio);
        assert_eq!(parse_info("Invalid data found").dur, 0.0);
    }
}
