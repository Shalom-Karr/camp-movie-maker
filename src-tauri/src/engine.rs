//! Everything that touches video: reading files, sorting them into camp order, and building the movie with ffmpeg.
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
/// month, day, weekday, theme, keeps its own sound
const DAYS: [(u32, u32, &str, &str, bool); 22] = [
    (7, 6, "MONDAY", "DRAWSTRING", false), (7, 7, "TUESDAY", "HIGHCHAIR", false), (7, 8, "WEDNESDAY", "STARFRUIT", false), (7, 9, "THURSDAY", "BUTTERFLY", false),
    (7, 10, "FRIDAY", "FISHBOWL", false), (7, 13, "MONDAY", "BEDTIME", false), (7, 14, "TUESDAY", "FLAGPOLE", false), (7, 15, "WEDNESDAY", "QUICKSAND", false),
    (7, 16, "THURSDAY", "KEYBOARD", false), (7, 17, "FRIDAY", "FREEZEPOP", true), (7, 20, "MONDAY", "FUNFAIR", false), (7, 21, "TUESDAY", "WATERCOLOR", true),
    (7, 22, "WEDNESDAY", "CHAMPIONSHIP", true), (7, 24, "FRIDAY", "FRIENDSHIP", false), (7, 27, "MONDAY", "BIRTHDAY", true), (7, 28, "TUESDAY", "CHECKOUT", false),
    (7, 29, "WEDNESDAY", "OVERNIGHT", false), (7, 30, "THURSDAY", "SEARCHLIGHT", false), (7, 31, "FRIDAY", "CANDLESTICK", false), (8, 3, "MONDAY", "WATERCOURSE", false),
    (8, 4, "TUESDAY", "MILKSHAKE", true), (8, 5, "WEDNESDAY", "SNAPSHOT", true),
];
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
    pub dur: f64,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Song { pub path: String, pub dur: f64 }
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Project { pub items: Vec<Item>, pub songs: Vec<Song>, pub volume: f64, pub folder: String, pub name: String }
#[derive(Debug, Default)]
pub struct Info { pub dur: f64, pub video: bool, pub audio: bool }

/// Where ffmpeg, the ready title blocks and the saved title blocks live.
pub struct Engine { pub ffmpeg: PathBuf, pub ready: PathBuf, pub data: PathBuf }

fn err<E: std::fmt::Display>(e: E) -> String { e.to_string() }
fn name_of(p: &Path) -> String { p.file_name().unwrap_or_default().to_string_lossy().into_owned() }
fn is_video(p: &Path) -> bool { p.extension().and_then(OsStr::to_str).is_some_and(|e| VIDEO.contains(&e.to_lowercase().as_str())) }
fn hash(parts: impl Hash) -> String { let mut h = std::collections::hash_map::DefaultHasher::new(); parts.hash(&mut h); format!("{:016x}", h.finish()) }

fn walk(dir: &Path, out: &mut Vec<PathBuf>) {
    let Ok(rd) = fs::read_dir(dir) else { return };
    let mut all: Vec<_> = rd.flatten().collect();
    all.sort_by_key(|e| e.file_name());
    for e in all {
        match e.file_type() { Ok(t) if t.is_dir() => walk(&e.path(), out), Ok(t) if t.is_file() && is_video(&e.path()) => out.push(e.path()), _ => {} }
    }
}

/// "7.21.26" or "7.21.2026" anywhere in the folder part of a path.
fn folder_day(p: &Path) -> Option<(u32, u32)> {
    p.parent()?.components().rev().find_map(|c| {
        let n: Vec<u32> = c.as_os_str().to_str()?.split('.').map(|x| x.parse().ok()).collect::<Option<_>>()?;
        (n.len() == 3 && (n[2] == 26 || n[2] == 2026)).then(|| (n[0], n[1]))
    })
}

#[derive(Debug, PartialEq)]
enum Spot { Start, Day(usize), End, Unknown }

fn spot(p: &Path) -> Spot {
    let flat: String = name_of(p).to_uppercase().chars().filter(|c| c.is_ascii_alphabetic()).collect();
    let hits: Vec<usize> = (0..DAYS.len()).filter(|&i| flat.contains(DAYS[i].3)).collect();
    if hits.len() == 1 { return Spot::Day(hits[0]); }
    if !hits.is_empty() { return Spot::Unknown; }
    if flat.contains("HIGHLIGHT") { return Spot::Start; }
    if flat.contains("FAV") { return Spot::End; }
    folder_day(p).and_then(|d| DAYS.iter().position(|x| (x.0, x.1) == d)).map_or(Spot::Unknown, Spot::Day)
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
        Ok((i.video && i.dur > 0.0).then(|| Item { kind: "video".into(), top: String::new(), main: String::new(), path: p.to_string_lossy().into_owned(), sound: sound && i.audio, dur: i.dur }))
    }

    fn block_path(&self, top: &str, main: &str) -> PathBuf {
        let safe = !format!("{top}{main}").contains(['\\', '/', ':', '*', '?', '"', '<', '>', '|']);
        let ready = self.ready.join(format!("{top}_{main}.mp4"));
        if safe && ready.exists() { ready } else { self.data.join("blocks").join(hash((top, main)) + ".mp4") }
    }

    pub fn ready_block(&self, top: &str, main: &str) -> Option<Item> {
        let p = self.block_path(top, main);
        let dur = self.probe(&p).ok().filter(|i| i.video)?.dur;
        Some(Item { kind: "block".into(), top: top.into(), main: main.into(), path: p.to_string_lossy().into_owned(), sound: false, dur })
    }

    /// The ready-made blocks in camp order.
    pub fn ready_blocks(&self) -> Vec<Item> {
        let mut v: Vec<(String, String)> = (1..=5).map(|w| (String::new(), format!("WEEK {w}"))).collect();
        v.extend(DAYS.iter().map(|d| (d.2.to_string(), d.3.to_string())));
        v.push(("CAMP BOUNCE 2026".into(), "WE MISS YOU!".into()));
        v.iter().filter_map(|(t, m)| self.ready_block(t, m)).collect()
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

    pub fn thumb(&self, p: &Path) -> Res<PathBuf> {
        let m = fs::metadata(p).map_err(err)?;
        let out = self.data.join("thumbs").join(hash((p, m.len(), m.modified().ok())) + ".jpg");
        if out.exists() { return Ok(out); }
        fs::create_dir_all(out.parent().unwrap()).map_err(err)?;
        for at in ["1.6", "0"] {
            let ok = self.cmd().args(["-y", "-v", "error", "-ss", at, "-i"]).arg(p).args(["-frames:v", "1", "-vf", "scale=320:180:force_original_aspect_ratio=increase,crop=320:180", "-q:v", "4"]).arg(&out).status().map_err(err)?.success();
            if ok && out.exists() { return Ok(out); }
        }
        Err("no picture".into())
    }

    /// Finished videos in a folder, in camp order with week and day blocks, plus notes about anything unusual. Phone clips (PXL_...) are skipped.
    pub fn arrange(&self, folder: &Path) -> Res<(Vec<Item>, Vec<String>)> {
        let mut files = vec![];
        walk(folder, &mut files);
        files.retain(|p| { let n = name_of(p).to_uppercase(); !n.starts_with("PXL_") && !n.starts_with("CAMP BOUNCE 2026") && !p.components().any(|c| c.as_os_str() == WORK) });
        let (mut first, mut last, mut other, mut days) = (vec![], vec![], vec![], BTreeMap::<usize, Vec<PathBuf>>::new());
        for p in files { match spot(&p) { Spot::Start => first.push(p), Spot::End => last.push(p), Spot::Day(d) => days.entry(d).or_default().push(p), Spot::Unknown => other.push(p) } }
        let (mut items, mut notes, mut week, mut unread) = (vec![], vec![], 0, vec![]);
        let mut add = |items: &mut Vec<Item>, p: &PathBuf, sound| -> Res<()> { match self.video(p, sound)? { Some(v) => items.push(v), None => unread.push(name_of(p)) } Ok(()) };
        for p in &first { add(&mut items, p, false)?; }
        for (&d, ps) in &days {
            let (m, day, weekday, theme, sound) = DAYS[d];
            let w = (if m == 7 { day - 6 } else { day + 25 }) / 7 + 1;
            if w != week { items.extend(self.ready_block("", &format!("WEEK {w}"))); week = w; }
            items.extend(self.ready_block(weekday, theme));
            for p in ps { add(&mut items, p, sound)?; }
            if ps.len() > 1 { notes.push(format!("{theme} has {} videos. Remove the ones you do not want.", ps.len())); }
        }
        for p in &last { add(&mut items, p, true)?; }
        if !last.is_empty() { items.extend(self.ready_block("CAMP BOUNCE 2026", "WE MISS YOU!")); }
        for p in &other { add(&mut items, p, false)?; }
        if !other.is_empty() { notes.push(format!("{} did not match a camp day and went to the end of the movie: {}", other.len(), other.iter().map(|p| name_of(p)).collect::<Vec<_>>().join(", "))); }
        if !unread.is_empty() { notes.push(format!("These files could not be read: {}", unread.join(", "))); }
        let miss: Vec<_> = (0..DAYS.len()).filter(|d| !days.contains_key(d)).map(|d| DAYS[d].3).collect();
        if !days.is_empty() && !miss.is_empty() { notes.push(format!("No video found for: {}", miss.join(", "))); }
        Ok((items, notes))
    }

    /// One item as 1080p25 picture and a wav of exactly the same length. Both are reused next time if the item did not change.
    fn segment(&self, it: &Item, work: &Path, tick: &mut dyn FnMut(f64), stop: &AtomicBool) -> Res<(PathBuf, PathBuf, f64)> {
        let m = fs::metadata(&it.path).map_err(|_| format!("This file is not there any more: {}", it.path))?;
        let key = hash((&it.path, m.len(), m.modified().ok()));
        let (v, a) = (work.join(format!("{key}.mp4")), work.join(format!("{key}{}.wav", if it.sound { "s" } else { "q" })));
        if !v.exists() {
            let part = v.with_extension("part.mp4");
            let fade = if it.kind == "block" { String::new() } else { format!(",fade=t=in:d=0.3,fade=t=out:st={:.2}:d=0.3", (it.dur - 0.3).max(0.0)) };
            let mut x = args(&["-i", &it.path, "-map", "0:v:0", "-vf", &format!("fps=25,scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:-1:-1,setsar=1{fade}")]);
            x.extend(args(&LOOK)); x.push(s(&part));
            self.run(&x, tick, stop)?; fs::rename(&part, &v).map_err(err)?;
        }
        let n = self.probe(&v)?.dur;
        if !a.exists() {
            let part = a.with_extension("part.wav");
            let real = it.sound && self.probe(Path::new(&it.path))?.audio;
            let mut x = if real { args(&["-i", &it.path]) } else { args(&["-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo"]) };
            let fade = if real { format!(",afade=t=in:d=0.3,afade=t=out:st={:.2}:d=0.3", (n - 0.3).max(0.0)) } else { String::new() };
            x.extend(args(&["-map", "0:a:0", "-af", &format!("aresample=48000:async=1:first_pts=0,aformat=channel_layouts=stereo{fade},apad,atrim=end_sample={}", (n * 48000.0).round() as u64), "-c:a", "pcm_s16le", &s(&part)]));
            self.run(&x, &mut |_| {}, stop)?; fs::rename(&part, &a).map_err(err)?;
        }
        Ok((v, a, n))
    }

    /// Build the movie. The music is also saved apart from the camp sound, so it can be swapped later.
    pub fn make(&self, p: &Project, say: &mut dyn FnMut(&str, f64), stop: &AtomicBool) -> Res<PathBuf> {
        if p.items.is_empty() { return Err("There is nothing in the movie yet.".into()); }
        for f in p.items.iter().map(|i| &i.path).chain(p.songs.iter().map(|x| &x.path)) { if !Path::new(f).exists() { return Err(format!("This file is not there any more: {f}")); } }
        let name: String = p.name.chars().filter(|c| !c.is_control() && !"\\/:*?\"<>|".contains(*c)).collect();
        let name = name.trim().trim_end_matches('.'); let name = if name.is_empty() { "Camp movie" } else { name };
        let out = PathBuf::from(&p.folder); let work = out.join(WORK); fs::create_dir_all(&work).map_err(err)?;
        let total: f64 = p.items.iter().map(|i| i.dur).sum();
        if let Some(free) = free_space(&out) { if free < total * 5e6 { return Err(format!("Not enough space on this drive: about {:.0} GB needed, {:.0} GB free.", total * 5e-3 + 0.5, free / 1e9)); } }
        let (mut segs, mut done) = (vec![], 0.0);
        for (k, it) in p.items.iter().enumerate() {
            let label = format!("{} of {}: {}", k + 1, p.items.len(), if it.kind == "block" { it.main.clone() } else { name_of(Path::new(&it.path)) });
            say(&label, 85.0 * done / total);
            segs.push(self.segment(it, &work, &mut |t| say(&label, 85.0 * (done + t.min(it.dur)) / total), stop)?);
            done += it.dur;
        }
        let n: f64 = segs.iter().map(|x| x.2).sum();
        let list = |f: &str, it: Vec<&PathBuf>| -> Res<Vec<String>> {
            let l = work.join(f); fs::write(&l, it.iter().map(|x| format!("file '{}'\n", s(x).replace('\\', "/").replace('\'', "'\\''"))).collect::<String>()).map_err(err)?;
            Ok(args(&["-f", "concat", "-safe", "0", "-i", &s(&l)]))
        };
        let file = |tail: &str| s(&out.join(format!("{name}{tail}"))); let (plain, music, last) = (file(" (no music).mp4"), file(" (music only).m4a"), file(".mp4"));
        let done_audio = ["-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart"];
        let mut x = list("picture.txt", segs.iter().map(|x| &x.0).collect())?; x.extend(list("sound.txt", segs.iter().map(|x| &x.1).collect())?);
        x.extend(args(&["-map", "0:v", "-map", "1:a"])); x.extend(args(&done_audio)); x.push(plain.clone());
        self.run(&x, &mut |t| say("Putting it all together", 85.0 + 5.0 * (t / n).min(1.0)), stop)?;
        let mut result = plain.clone();
        if !p.songs.is_empty() {
            if let Some(b) = p.songs.iter().find(|x| x.dur < 5.0) { return Err(format!("This song is shorter than 5 seconds: {}", b.path)); }
            let (mut used, mut have) = (vec![], 0.0);
            while have < n + 3.0 { let g = &p.songs[used.len() % p.songs.len()]; have += g.dur - 2.0; used.push(g); }
            let mut f: Vec<String> = (0..used.len()).map(|i| format!("[{i}:a:0]aresample=48000,aformat=channel_layouts=stereo[s{i}]")).collect(); let mut cur = "[s0]".to_string();
            for i in 1..used.len() { f.push(format!("{cur}[s{i}]acrossfade=d=2:c1=tri:c2=tri[m{i}]")); cur = format!("[m{i}]"); }
            f.push(format!("{cur}atrim=0:{n},afade=t=in:d=0.5,afade=t=out:st={}:d=3[bed]", (n - 3.0).max(0.0)));
            let mut x: Vec<String> = used.iter().flat_map(|g| ["-i".to_string(), g.path.clone()]).collect();
            x.extend(args(&["-filter_complex", &f.join(";"), "-map", "[bed]", "-c:a", "aac", "-b:a", "192k", &music]));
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

const LOOK: [&str; 13] = ["-an", "-c:v", "libx264", "-preset", "veryfast", "-crf", "19", "-pix_fmt", "yuv420p", "-r", "25", "-video_track_timescale", "12800"];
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
        let day = |t: &str| Spot::Day(DAYS.iter().position(|d| d.3 == t).unwrap());
        for (p, want) in [
            (r"C:\v\freeze pop.mp4", day("FREEZEPOP")), (r"C:\v\7.6.2026\final.mp4", day("DRAWSTRING")), (r"C:\v\8.5.26\movie.mp4", day("SNAPSHOT")), (r"C:\v\High Chair v2.mp4", day("HIGHCHAIR")),
            (r"C:\v\Highlights.mp4", Spot::Start), (r"C:\v\Favorite part of camp.mp4", Spot::End), (r"C:\v\random.mp4", Spot::Unknown), (r"C:\v\bedtime and keyboard.mp4", Spot::Unknown), (r"C:\v\7.12.26\x.mp4", Spot::Unknown),
        ] { assert_eq!(spot(Path::new(p)), want, "{p}"); }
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
