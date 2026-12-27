//! The saved list, its version history, and the leftover files that can be cleared.
use crate::engine::{Project, Setup};
use serde::Serialize;
use serde_json::{json, Value};
use std::fs;
use std::path::{Path, PathBuf};

pub const WORK: &str = "working files";
const KEEP: usize = 400;
/// Small repeated steps of the same kind this close together share one version.
const TOGETHER_MS: u64 = 120_000;
type Res<T> = Result<T, String>;
fn err<E: std::fmt::Display>(e: E) -> String { e.to_string() }

/// data = the program's own files, autosaves = the folder with a .skvid file for every change
pub struct Store { pub data: PathBuf, pub autosaves: PathBuf }
#[derive(Serialize, Debug)]
pub struct Version { pub id: String, pub saved: u64, pub label: String, pub videos: usize, pub blocks: usize, pub songs: usize, pub length: f64 }
#[derive(Serialize, Debug, Default)]
pub struct Cache { pub bytes: u64, pub places: Vec<PathBuf> }

fn write(p: &Path, v: &Value) -> Res<()> {
    let new = p.with_extension("new");
    fs::write(&new, v.to_string()).and_then(|_| fs::rename(&new, p)).map_err(err)
}

/// A .skvid file: one whole movie list. The videos and songs stay where they are; the file only says where that is.
pub fn write_skvid(p: &Path, project: &Value, label: &str, saved: u64) -> Res<()> { write(p, &json!({ "skvid": 1, "saved": saved, "label": label, "project": project })) }
pub fn read_skvid(p: &Path) -> Res<Value> {
    let v = read(p).filter(|v| v["project"].is_object()).ok_or("This is not a .skvid file from this program, or it is damaged.")?;
    if v["skvid"].as_u64().unwrap_or(1) > 1 { return Err("This file was made by a newer version of the program. Please update the program first.".into()); }
    let bad = |e: serde_json::Error| format!("This .skvid file is damaged: {e}");
    serde_json::from_value::<Project>(v["project"].clone()).map_err(bad)?;
    serde_json::from_value::<Option<Setup>>(v["project"]["setup"].clone()).map_err(bad)?;
    Ok(v)
}
fn read(p: &Path) -> Option<Value> { serde_json::from_slice(&fs::read(p).ok()?).ok() }

/// Files this program puts in a "working files" folder. Anything else in there belongs to someone else.
pub fn is_ours(p: &Path) -> bool {
    let n = p.file_name().unwrap_or_default().to_string_lossy();
    if ["picture.txt", "sound.txt", "music.txt"].contains(&n.as_ref()) { return true; }
    let (hex, tail) = n.split_at_checked(16).unwrap_or(("", ""));
    hex.bytes().all(|b| b.is_ascii_hexdigit()) && ["", "s", "q"].iter().any(|k| tail.strip_prefix(k).is_some_and(|t| [".mp4", ".wav", ".part.mp4", ".part.wav"].contains(&t)))
}

impl Store {
    /// Every version, newest first, as its file name. Versions from before 1.3 are numbers in the program's own folder; those sort last.
    fn ids(&self) -> Vec<String> {
        let list = |d: &Path, end: &str| -> Vec<String> { fs::read_dir(d).into_iter().flatten().flatten().filter_map(|e| Some(e.file_name().to_str()?.strip_suffix(end)?.to_string())).collect() };
        let mut v = list(&self.autosaves, ".skvid"); v.retain(|n| n.starts_with('2') && n.contains('-')); v.extend(list(&self.data.join("history"), ".json").into_iter().filter(|n| n.parse::<u64>().is_ok()));
        v.sort_unstable_by(|a, b| b.cmp(a));
        v
    }
    fn file(&self, id: &str) -> PathBuf { if id.parse::<u64>().is_ok() { self.data.join("history").join(format!("{id}.json")) } else { self.autosaves.join(format!("{id}.skvid")) } }
    fn saved(id: &str, v: &Value) -> u64 { v["saved"].as_u64().or_else(|| id.parse().ok()).unwrap_or(0) }

    pub fn load(&self) -> Option<Value> { read(&self.data.join("project.json")) }

    /// Save the list. A version is added when the movie itself changed. stamp = the local time, like "2026-12-25 14.05.09.120".
    pub fn save(&self, project: &Value, label: &str, now: u64, stamp: &str) -> Res<()> {
        write(&self.data.join("project.json"), project)?;
        let ids = self.ids();
        let last = ids.first().and_then(|id| Some((id, read(&self.file(id))?)));
        let empty = project["items"].as_array().is_none_or(Vec::is_empty);
        if last.as_ref().map_or(empty, |(_, v)| ["items", "songs", "volume"].iter().all(|k| v["project"][k] == project[k])) { return Ok(()); }
        if !stamp.starts_with('2') || !stamp.contains('-') || !stamp.bytes().all(|b| b.is_ascii_digit() || b" -.".contains(&b)) { return Err("wrong time".into()); }
        fs::create_dir_all(&self.autosaves).map_err(err)?;
        let mut id = stamp.to_string(); while self.file(&id).exists() { id.push('0'); }
        write_skvid(&self.file(&id), project, label, now)?;
        if let Some((id, v)) = last { if ["Moved", "Sound", "Music volume", "Cut a clip", "Made a clip shorter or longer", "Speed", "Clip volume", "Picture", "Transition", "Words", "Look of the words", "Elements", "Motion"].contains(&label) && v["label"] == label && now.saturating_sub(Self::saved(id, &v)) < TOGETHER_MS { let _ = fs::remove_file(self.file(id)); } }
        for id in self.ids().into_iter().skip(KEEP) { let _ = fs::remove_file(self.file(&id)); }
        Ok(())
    }

    /// Newest first.
    pub fn versions(&self) -> Vec<Version> {
        self.ids().into_iter().filter_map(|id| {
            let v = read(&self.file(&id))?; let items = v["project"]["items"].as_array()?; let blocks = items.iter().filter(|i| i["kind"] == "block").count();
            Some(Version { saved: Self::saved(&id, &v), id, label: v["label"].as_str().unwrap_or_default().into(), videos: items.len() - blocks, blocks, songs: v["project"]["songs"].as_array().map_or(0, Vec::len), length: items.iter().filter_map(|i| i["dur"].as_f64()).sum() })
        }).collect()
    }
    pub fn version(&self, id: &str) -> Res<Value> { if !self.ids().iter().any(|x| x == id) { return Err("That version is not there any more.".into()); } read_skvid(&self.file(id)).map(|mut v| v["project"].take()) }

    /// Remember where movies were made, so their leftovers can be found later.
    pub fn made_in(&self, folder: &Path) {
        let mut f = self.folders(); let folder = folder.to_path_buf();
        if !f.contains(&folder) { f.push(folder); let _ = write(&self.data.join("folders.json"), &json!(f)); }
    }
    fn folders(&self) -> Vec<PathBuf> { read(&self.data.join("folders.json")).and_then(|v| serde_json::from_value(v).ok()).unwrap_or_default() }

    fn leftovers(&self, now_in: &Path) -> Vec<(PathBuf, Vec<PathBuf>)> {
        let mut dirs: Vec<PathBuf> = self.folders(); if !dirs.iter().any(|d| d == now_in) { dirs.push(now_in.into()); }
        let list = |d: &Path, ok: fn(&Path) -> bool| -> Vec<PathBuf> { fs::read_dir(d).into_iter().flatten().flatten().filter(|e| e.file_type().is_ok_and(|t| t.is_file())).map(|e| e.path()).filter(|p| ok(p)).collect() };
        let mut v: Vec<_> = dirs.iter().map(|d| d.join(WORK)).map(|d| { let f = list(&d, is_ours); (d, f) }).collect();
        for n in ["thumbs", "titles"] { let t = self.data.join(n); let f = list(&t, |_| true); v.push((t, f)); }
        v.retain(|x| !x.1.is_empty()); v
    }
    pub fn cache(&self, now_in: &Path) -> Cache {
        let all = self.leftovers(now_in);
        Cache { bytes: all.iter().flat_map(|x| &x.1).filter_map(|p| p.metadata().ok()).map(|m| m.len()).sum(), places: all.into_iter().map(|x| x.0).collect() }
    }
    /// Delete the leftovers and say how much was freed. Movies, videos, songs, title blocks and versions stay.
    pub fn clear(&self, now_in: &Path) -> Res<u64> {
        let (before, mut stuck) = (self.cache(now_in).bytes, 0);
        for (dir, files) in self.leftovers(now_in) {
            for f in files { if fs::remove_file(f).is_err() { stuck += 1; } }
            let _ = fs::remove_dir(dir); // only goes if it is empty
        }
        if stuck > 0 { return Err(format!("{stuck} files are in use and were not deleted. Close other programs and try again.")); }
        Ok(before - self.cache(now_in).bytes)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn store(n: &str) -> Store { let d = std::env::temp_dir().join(format!("cmm-store-{n}-{}", std::process::id())); let _ = fs::remove_dir_all(&d); fs::create_dir_all(&d).unwrap(); Store { autosaves: d.join("Auto saves"), data: d } }
    fn list(names: &[&str]) -> Value { json!({ "items": names.iter().map(|n| json!({ "kind": "video", "path": n, "dur": 2.0 })).collect::<Vec<_>>(), "songs": [], "volume": 0.8, "folder": "", "name": "x" }) }
    impl Store { fn put(&self, p: &Value, label: &str, now: u64) -> Res<()> { self.save(p, label, now, &format!("2026-01-01 {now:012}")) } }

    #[test]
    fn versions_come_back_as_they_were() {
        let s = store("versions"); let min = 60_000;
        s.put(&list(&[]), "", 1).unwrap(); assert!(s.versions().is_empty(), "an empty start is not a version");
        s.put(&list(&["a", "b"]), "Picked a folder", 10 * min).unwrap();
        s.put(&list(&["a", "b"]), "Moved", 11 * min).unwrap(); assert_eq!(s.versions().len(), 1, "nothing changed");
        s.put(&list(&["b", "a"]), "Moved", 12 * min).unwrap(); s.put(&list(&["a", "b", "c"]), "Moved", 13 * min).unwrap(); assert_eq!(s.versions().len(), 2, "quick moves share one version");
        s.put(&list(&["a"]), "Removed c", 13 * min).unwrap(); s.put(&list(&[]), "Removed a", 13 * min).unwrap();
        let v = s.versions(); assert_eq!(v.iter().map(|x| (x.label.as_str(), x.videos, x.length)).collect::<Vec<_>>(), [("Removed a", 0, 0.0), ("Removed c", 1, 2.0), ("Moved", 3, 6.0), ("Picked a folder", 2, 4.0)]);
        let id = &v[3].id; assert_eq!((id.as_str(), v[3].saved), ("2026-01-01 000000600000", 10 * min)); assert_eq!(s.version(id).unwrap(), list(&["a", "b"])); assert!(s.version("5").is_err() && s.version("../project").is_err());
        fs::create_dir_all(s.data.join("history")).unwrap(); fs::write(s.data.join("history/1700000000000.json"), json!({ "label": "Old", "project": list(&["z"]) }).to_string()).unwrap();
        let v = s.versions(); assert_eq!((v.len(), v[4].label.as_str(), v[4].saved), (5, "Old", 1_700_000_000_000), "versions from before .skvid files are still there"); assert_eq!(s.version(&v[4].id).unwrap(), list(&["z"])); assert_eq!(s.load().unwrap(), list(&[]));
        for n in 0..KEEP as u64 + 5 { s.put(&list(&[&n.to_string()]), "Added", 100 * min + n).unwrap(); }
        assert_eq!(s.ids().len(), KEEP);
        fs::remove_dir_all(&s.data).unwrap();
    }
    #[test]
    fn skvid_files_open_or_say_why_not() {
        let s = store("skvid"); let f = s.data.join("My movie.skvid");
        write_skvid(&f, &list(&["a"]), "", 5).unwrap(); assert_eq!(read_skvid(&f).unwrap()["project"], list(&["a"]));
        for (text, want) in [("hello", "not a .skvid"), ("{}", "not a .skvid"), (r#"{"skvid":2,"project":{}}"#, "newer version"), (r#"{"skvid":1,"project":{"items":[{"kind":"video","path":"a","dur":"<b>"}],"songs":[],"volume":1,"folder":"","name":""}}"#, "damaged")] {
            fs::write(&f, text).unwrap(); let e = read_skvid(&f).unwrap_err(); assert!(e.contains(want), "{text}: {e}");
        }
        fs::remove_dir_all(&s.data).unwrap();
    }
    #[test]
    fn clearing_only_takes_our_own_leftovers() {
        let s = store("cache"); let (a, b) = (s.data.join("Movies A"), s.data.join("Movies B"));
        for d in [&a, &b] { fs::create_dir_all(d.join(WORK)).unwrap(); fs::write(d.join("Camp.mp4"), "movie").unwrap(); for f in ["0123456789abcdef.mp4", "0123456789abcdefs.wav", "0123456789abcdefq.part.wav", "picture.txt"] { fs::write(d.join(WORK).join(f), "12345").unwrap(); } }
        for f in ["mine.mp4", "holiday photos 2.mp4", "0123456789abcdef-notes.txt"] { fs::write(b.join(WORK).join(f), "keep").unwrap(); }
        fs::create_dir_all(s.data.join("thumbs")).unwrap(); fs::write(s.data.join("thumbs/x.jpg"), "12345").unwrap(); s.put(&list(&["a"]), "Added", 9).unwrap();
        s.made_in(&a); s.made_in(&a); let c = s.cache(&b); assert_eq!((c.bytes, c.places.len()), (45, 3));
        assert_eq!(s.clear(&b).unwrap(), 45); assert_eq!(s.cache(&b).bytes, 0);
        assert!(a.join("Camp.mp4").exists() && b.join("Camp.mp4").exists() && !a.join(WORK).exists()); assert_eq!(fs::read_dir(b.join(WORK)).unwrap().count(), 3); assert_eq!(s.versions().len(), 1);
        fs::remove_dir_all(&s.data).unwrap();
    }
}
