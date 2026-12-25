//! The saved list, its version history, and the leftover files that can be cleared.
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

pub struct Store { pub data: PathBuf }
#[derive(Serialize, Debug)]
pub struct Version { pub id: u64, pub label: String, pub videos: usize, pub blocks: usize, pub songs: usize, pub length: f64 }
#[derive(Serialize, Debug, Default)]
pub struct Cache { pub bytes: u64, pub places: Vec<PathBuf> }

fn write(p: &Path, v: &Value) -> Res<()> {
    let new = p.with_extension("new");
    fs::write(&new, v.to_string()).and_then(|_| fs::rename(&new, p)).map_err(err)
}
fn read(p: &Path) -> Option<Value> { serde_json::from_slice(&fs::read(p).ok()?).ok() }

/// Files this program puts in a "working files" folder. Anything else in there belongs to someone else.
pub fn is_ours(p: &Path) -> bool {
    let n = p.file_name().unwrap_or_default().to_string_lossy();
    if n == "picture.txt" || n == "sound.txt" { return true; }
    let (hex, tail) = n.split_at_checked(16).unwrap_or(("", ""));
    hex.bytes().all(|b| b.is_ascii_hexdigit()) && ["", "s", "q"].iter().any(|k| tail.strip_prefix(k).is_some_and(|t| [".mp4", ".wav", ".part.mp4", ".part.wav"].contains(&t)))
}

impl Store {
    fn history(&self) -> PathBuf { self.data.join("history") }
    fn ids(&self) -> Vec<u64> {
        let mut v: Vec<u64> = fs::read_dir(self.history()).into_iter().flatten().flatten().filter_map(|e| e.file_name().to_str()?.strip_suffix(".json")?.parse().ok()).collect();
        v.sort_unstable_by(|a, b| b.cmp(a));
        v
    }
    fn file(&self, id: u64) -> PathBuf { self.history().join(format!("{id}.json")) }

    pub fn load(&self) -> Option<Value> { read(&self.data.join("project.json")) }

    /// Save the list. A version is added when the movie itself changed.
    pub fn save(&self, project: &Value, label: &str, now: u64) -> Res<()> {
        write(&self.data.join("project.json"), project)?;
        let ids = self.ids();
        let last = ids.first().and_then(|&id| Some((id, read(&self.file(id))?)));
        let empty = project["items"].as_array().is_none_or(Vec::is_empty);
        if last.as_ref().map_or(empty, |(_, v)| ["items", "songs", "volume"].iter().all(|k| v["project"][k] == project[k])) { return Ok(()); }
        fs::create_dir_all(self.history()).map_err(err)?;
        write(&self.file(now.max(ids.first().map_or(0, |i| i + 1))), &json!({ "label": label, "project": project }))?;
        if let Some((id, v)) = last { if ["Moved", "Sound", "Music volume", "Cut a clip", "Made a clip shorter or longer", "Speed", "Clip volume", "Picture", "Transition"].contains(&label) && v["label"] == label && now.saturating_sub(id) < TOGETHER_MS { let _ = fs::remove_file(self.file(id)); } }
        for id in self.ids().into_iter().skip(KEEP) { let _ = fs::remove_file(self.file(id)); }
        Ok(())
    }

    /// Newest first.
    pub fn versions(&self) -> Vec<Version> {
        self.ids().into_iter().filter_map(|id| {
            let v = read(&self.file(id))?; let items = v["project"]["items"].as_array()?; let blocks = items.iter().filter(|i| i["kind"] == "block").count();
            Some(Version { id, label: v["label"].as_str().unwrap_or_default().into(), videos: items.len() - blocks, blocks, songs: v["project"]["songs"].as_array().map_or(0, Vec::len), length: items.iter().filter_map(|i| i["dur"].as_f64()).sum() })
        }).collect()
    }
    pub fn version(&self, id: u64) -> Res<Value> { read(&self.file(id)).map(|mut v| v["project"].take()).ok_or_else(|| "That version could not be read.".into()) }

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
        let t = self.data.join("thumbs"); let f = list(&t, |_| true); v.push((t, f));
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
    fn store(n: &str) -> Store { let d = std::env::temp_dir().join(format!("cmm-store-{n}-{}", std::process::id())); let _ = fs::remove_dir_all(&d); fs::create_dir_all(&d).unwrap(); Store { data: d } }
    fn list(names: &[&str]) -> Value { json!({ "items": names.iter().map(|n| json!({ "kind": "video", "path": n, "dur": 2.0 })).collect::<Vec<_>>(), "songs": [], "volume": 0.8 }) }

    #[test]
    fn versions_come_back_as_they_were() {
        let s = store("versions"); let min = 60_000;
        s.save(&list(&[]), "", 1).unwrap(); assert!(s.versions().is_empty(), "an empty start is not a version");
        s.save(&list(&["a", "b"]), "Picked a folder", 10 * min).unwrap();
        s.save(&list(&["a", "b"]), "Moved", 11 * min).unwrap(); assert_eq!(s.versions().len(), 1, "nothing changed");
        s.save(&list(&["b", "a"]), "Moved", 12 * min).unwrap(); s.save(&list(&["a", "b", "c"]), "Moved", 13 * min).unwrap(); assert_eq!(s.versions().len(), 2, "quick moves share one version");
        s.save(&list(&["a"]), "Removed c", 13 * min).unwrap(); s.save(&list(&[]), "Removed a", 13 * min).unwrap();
        let v = s.versions(); assert_eq!(v.iter().map(|x| (x.label.as_str(), x.videos, x.length)).collect::<Vec<_>>(), [("Removed a", 0, 0.0), ("Removed c", 1, 2.0), ("Moved", 3, 6.0), ("Picked a folder", 2, 4.0)]);
        assert_eq!(s.version(10 * min).unwrap(), list(&["a", "b"])); assert!(s.version(5).is_err()); assert_eq!(s.load().unwrap(), list(&[]));
        for n in 0..KEEP as u64 + 5 { s.save(&list(&[&n.to_string()]), "Added", 100 * min + n).unwrap(); }
        assert_eq!(s.ids().len(), KEEP);
        fs::remove_dir_all(&s.data).unwrap();
    }
    #[test]
    fn clearing_only_takes_our_own_leftovers() {
        let s = store("cache"); let (a, b) = (s.data.join("Movies A"), s.data.join("Movies B"));
        for d in [&a, &b] { fs::create_dir_all(d.join(WORK)).unwrap(); fs::write(d.join("Camp.mp4"), "movie").unwrap(); for f in ["0123456789abcdef.mp4", "0123456789abcdefs.wav", "0123456789abcdefq.part.wav", "picture.txt"] { fs::write(d.join(WORK).join(f), "12345").unwrap(); } }
        for f in ["mine.mp4", "holiday photos 2.mp4", "0123456789abcdef-notes.txt"] { fs::write(b.join(WORK).join(f), "keep").unwrap(); }
        fs::create_dir_all(s.data.join("thumbs")).unwrap(); fs::write(s.data.join("thumbs/x.jpg"), "12345").unwrap(); s.save(&list(&["a"]), "Added", 9).unwrap();
        s.made_in(&a); s.made_in(&a); let c = s.cache(&b); assert_eq!((c.bytes, c.places.len()), (45, 3));
        assert_eq!(s.clear(&b).unwrap(), 45); assert_eq!(s.cache(&b).bytes, 0);
        assert!(a.join("Camp.mp4").exists() && b.join("Camp.mp4").exists() && !a.join(WORK).exists()); assert_eq!(fs::read_dir(b.join(WORK)).unwrap().count(), 3); assert_eq!(s.versions().len(), 1);
        fs::remove_dir_all(&s.data).unwrap();
    }
}
