//! Builds a real little movie with ffmpeg and measures it. Needs scripts/get-ffmpeg.ps1 to have run.
use camp_movie_maker::engine::*;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::AtomicBool;

fn setup(name: &str) -> (Engine, PathBuf) {
    let root = Path::new(env!("CARGO_MANIFEST_DIR"));
    let t = std::env::temp_dir().join(format!("cmm-test-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&t);
    std::fs::create_dir_all(t.join("in/7.6.2026")).unwrap();
    (Engine { ffmpeg: root.join("resources/ffmpeg.exe"), ready: root.join("resources/blocks"), data: t.join("data") }, t)
}
fn ff(e: &Engine, a: &[&str], out: &Path) {
    assert!(Command::new(&e.ffmpeg).args(["-y", "-v", "error"]).args(a).arg(out).status().unwrap().success());
}
fn clip(e: &Engine, out: PathBuf, size: &str, rate: &str, sound: bool) {
    let v = format!("testsrc2=s={size}:r={rate}:d=2");
    let mut a = vec!["-f", "lavfi", "-i", &v];
    if sound { a.extend(["-f", "lavfi", "-i", "sine=f=500:r=44100:d=2"]); }
    a.extend(["-c:v", "libx264", "-preset", "ultrafast"]);
    ff(e, &a, &out);
}
fn loud(e: &Engine, p: &Path, at: f64, len: f64) -> f64 {
    let o = Command::new(&e.ffmpeg).args(["-ss", &at.to_string(), "-t", &len.to_string(), "-i"]).arg(p).args(["-map", "0:a", "-af", "volumedetect", "-f", "null", "-"]).output().unwrap();
    String::from_utf8_lossy(&o.stderr).split("mean_volume: ").nth(1).unwrap().split(' ').next().unwrap().parse().unwrap()
}

#[test]
fn makes_the_whole_movie() {
    let (e, t) = setup("whole");
    let v = t.join("in");
    clip(&e, v.join("7.6.2026/final.mp4"), "1920x1080", "30000/1001", true);
    clip(&e, v.join("7.6.2026/PXL_1.mp4"), "320x240", "25", true);
    clip(&e, v.join("freeze pop.mp4"), "1280x720", "30", true);
    clip(&e, v.join("high chair.mp4"), "640x480", "30", false);
    clip(&e, v.join("Highlights.mp4"), "1920x1080", "25", true);
    clip(&e, v.join("Favorite part.mp4"), "1920x1080", "25", true);
    clip(&e, v.join("mom's extra.mp4"), "1920x1080", "25", true);
    let song = t.join("song.wav");
    ff(&e, &["-f", "lavfi", "-i", "sine=f=200:d=9"], &song);

    let (items, notes) = e.arrange(&v).unwrap();
    let order: Vec<String> = items.iter().map(|i| if i.kind == "block" { i.main.clone() } else { Path::new(&i.path).file_name().unwrap().to_string_lossy().into_owned() }).collect();
    assert_eq!(order, ["Highlights.mp4", "WEEK 1", "DRAWSTRING", "final.mp4", "HIGHCHAIR", "high chair.mp4", "WEEK 2", "FREEZEPOP", "freeze pop.mp4", "Favorite part.mp4", "WE MISS YOU!", "mom's extra.mp4"]);
    assert_eq!(items.iter().filter(|i| i.sound).count(), 2, "only freeze pop and the favorites keep their sound");
    assert_eq!(notes.len(), 2, "{notes:?}");

    let mut p = Project { items, songs: vec![Song { path: song.to_string_lossy().into(), dur: 9.0 }], volume: 0.8, folder: t.join("out").to_string_lossy().into(), name: "My: movie?".into() };
    let (mut last, go) = (0.0, AtomicBool::new(false));
    let f = e.make(&p, &mut |_, pct| { assert!(pct >= last - 0.01, "{pct} after {last}"); last = pct; }, &go).unwrap();
    assert_eq!((f.file_name().unwrap().to_str().unwrap(), last), ("My movie.mp4", 100.0));
    let plain = t.join("out/My movie (no music).mp4");
    let want: f64 = p.items.iter().map(|i| i.dur).sum();
    for x in [&f, &plain] { let i = e.probe(x).unwrap(); assert!((i.dur - want).abs() < 0.5 && i.video && i.audio, "{x:?} {i:?} want {want}"); }
    // sound only where it belongs, and music under it everywhere
    let mut at = 0.0;
    for i in &p.items {
        let (own, all) = (loud(&e, &plain, at + 0.5, i.dur - 1.0), loud(&e, &f, at + 0.5, i.dur - 1.0));
        assert!(if i.sound { own > -40.0 } else { own < -80.0 }, "{} own sound {own}", i.path);
        assert!(all > -45.0, "{} is silent in the movie: {all}", i.path);
        at += i.dur;
    }
    // second time, other order, no music: old pieces are reused and unused ones are cleaned up
    p.items.truncate(3); p.items.swap(0, 2); p.songs.clear();
    let f = e.make(&p, &mut |_, _| {}, &go).unwrap();
    assert!(f.ends_with("My movie (no music).mp4"));
    assert_eq!(std::fs::read_dir(t.join("out/working files")).unwrap().count(), 6);
    std::fs::remove_dir_all(&t).unwrap();
}

#[test]
fn stops_and_says_what_is_wrong() {
    let (e, t) = setup("wrong");
    clip(&e, t.join("in/bedtime.mp4"), "1280x720", "25", true);
    let (items, _) = e.arrange(&t.join("in")).unwrap();
    let mut p = Project { items, songs: vec![], volume: 1.0, folder: t.join("out").to_string_lossy().into(), name: String::new() };
    assert_eq!(e.make(&p, &mut |_, _| {}, &AtomicBool::new(true)).unwrap_err(), STOPPED);
    p.items[0].path = "C:/gone.mp4".into();
    assert!(e.make(&p, &mut |_, _| {}, &AtomicBool::new(false)).unwrap_err().contains("not there any more"));
    std::fs::write(t.join("in/junk.mp4"), "not a video").unwrap();
    assert!(e.video(&t.join("in/junk.mp4"), true).unwrap().is_none());
    std::fs::remove_dir_all(&t).unwrap();
}
