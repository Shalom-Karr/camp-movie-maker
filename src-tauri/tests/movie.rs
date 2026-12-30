//! Builds a real little movie with ffmpeg and measures it. Needs scripts/get-ffmpeg.ps1 to have run.
use camp_movie_maker::{blends::BLENDS, engine::*};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::AtomicBool;

fn setup(name: &str) -> (Engine, PathBuf) {
    let root = Path::new(env!("CARGO_MANIFEST_DIR"));
    let t = std::env::temp_dir().join(format!("cmm-test-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&t);
    std::fs::create_dir_all(t.join("in/7.6.2026")).unwrap();
    (Engine { ffmpeg: root.join("resources/ffmpeg.exe"), data: t.join("data") }, t)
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

    let setup = Setup::read(&Path::new(env!("CARGO_MANIFEST_DIR")).join("../setups/camp-bounce-2026.json")).unwrap();
    let (mut items, notes) = e.arrange(&v, Some(&setup)).unwrap();
    // the window draws the blocks; plain blue pictures stand in for them here
    let jpg = t.join("blue.jpg"); ff(&e, &["-f", "lavfi", "-i", "color=blue:s=1920x1080", "-frames:v", "1"], &jpg); let frames = vec![std::fs::read(&jpg).unwrap(); 50];
    for i in items.iter_mut().filter(|i| i.kind == "block") { assert!(i.path.is_empty()); *i = e.new_block(&i.top, &i.main, &frames).unwrap(); assert_eq!(i.dur, 2.0); }
    let order: Vec<String> = items.iter().map(|i| if i.kind == "block" { i.main.clone() } else { Path::new(&i.path).file_name().unwrap().to_string_lossy().into_owned() }).collect();
    assert_eq!(order, ["Highlights.mp4", "WEEK 1", "DRAWSTRING", "final.mp4", "HIGHCHAIR", "high chair.mp4", "WEEK 2", "FREEZEPOP", "freeze pop.mp4", "Favorite part.mp4", "WE MISS YOU!", "mom's extra.mp4"]);
    assert_eq!(items.iter().filter(|i| i.sound).count(), 2, "only freeze pop and the favorites keep their sound");
    assert_eq!(notes.len(), 2, "{notes:?}");

    // with no setup file: everything by name, with its own sound, and no blocks
    let (all, notes) = e.arrange(&v, None).unwrap(); assert_eq!((all.len(), notes.len()), (7, 0)); assert!(all.iter().all(|i| i.kind == "video" && i.sound != i.path.contains("high chair")));

    let mut p = Project { items, songs: vec![Song { path: song.to_string_lossy().into(), dur: 9.0, start: 0.0, full: 9.0, gap: 0.0, blend: None }], volume: 0.8, folder: t.join("out").to_string_lossy().into(), name: "My: movie?".into(), levels: vec![] };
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
    std::fs::copy(&f, v.join("Old.mp4")).unwrap(); std::fs::copy(&plain, v.join("Old (no music).mp4")).unwrap();
    assert_eq!(e.arrange(&v, None).unwrap().0.len(), 7, "movies made earlier are not picked up as videos");
    // second time, other order, no music: old pieces are reused and unused ones are cleaned up
    p.items.truncate(3); p.items.swap(0, 2); p.songs.clear();
    let f = e.make(&p, &mut |_, _| {}, &go).unwrap();
    assert!(f.ends_with("My movie (no music).mp4"));
    assert_eq!(std::fs::read_dir(t.join("out/working files")).unwrap().count(), 4, "three pictures and one shared silence");
    std::fs::remove_dir_all(&t).unwrap();
}

/// How loud one tone is, to tell which song is playing.
fn tone(e: &Engine, p: &Path, hz: u32, at: f64) -> f64 {
    let o = Command::new(&e.ffmpeg).args(["-ss", &at.to_string(), "-t", "0.5", "-i"]).arg(p).args(["-map", "0:a", "-af", &format!("bandpass=f={hz}:w=40:t=h,bandpass=f={hz}:w=40:t=h,volumedetect"), "-f", "null", "-"]).output().unwrap();
    String::from_utf8_lossy(&o.stderr).split("mean_volume: ").nth(1).unwrap().split(' ').next().unwrap().parse().unwrap()
}

#[test]
fn parts_of_songs() {
    let k = Kit::new("parts_of_songs"); let song = k.t.join("song.wav"); // 10 seconds each of a low, a middle and a high tone
    ff(&k.e, &["-f", "lavfi", "-i", "sine=f=300:d=10", "-f", "lavfi", "-i", "sine=f=1000:d=10", "-f", "lavfi", "-i", "sine=f=3000:d=10", "-filter_complex", "[0][1][2]concat=n=3:v=0:a=1"], &song);
    let red = k.t.join("red.mp4"); ff(&k.e, &["-f", "lavfi", "-i", "color=red:s=320x180:r=25:d=40", "-pix_fmt", "yuv420p"], &red);
    let part = |start: f64, dur: f64| Song { path: song.to_string_lossy().into(), dur, start, full: 30.0, gap: 0.0, blend: None };
    let make = |name: &str, dur: f64, songs: Vec<Song>| { let i = Item { dur, ..k.e.video(&red, false).unwrap().unwrap() }; k.e.make(&Project { items: vec![i], songs, volume: 1.0, folder: k.t.join(name).to_string_lossy().into(), name: name.into(), levels: vec![] }, &mut |_, _| {}, &AtomicBool::new(false)).unwrap() };
    let hears = |f: &Path, at: f64, hz: u32| for x in [300, 1000, 3000] { let l = tone(&k.e, f, x, at); assert!(if x == hz { l > -35.0 } else { l < -45.0 }, "{x} Hz at {at}: {l}, expected {hz}"); };
    // only the middle, over and over
    let f = make("middle", 25.0, vec![part(11.0, 8.0)]); for at in [1.0, 5.0, 11.0, 17.0, 21.0] { hears(&f, at, 1000); }
    // the high part, then the low one: a 2 second blend, and the list starts over after 8 + 8 seconds
    let f = make("two", 22.0, vec![part(20.0, 10.0), part(0.0, 10.0)]); hears(&f, 5.0, 3000); hears(&f, 12.0, 300); hears(&f, 18.5, 3000);
    // a song cut in two and left that way sounds like before the cut: no blend, nothing lost
    let f = make("cut", 28.0, vec![part(0.0, 10.0), part(10.0, 20.0)]); hears(&f, 9.4, 300); hears(&f, 10.1, 1000); hears(&f, 19.4, 1000); hears(&f, 20.1, 3000);
    // spaces without music: at the start, between two pieces, and not again at the start when the list starts over
    let wait = |s: Song, gap: f64| Song { gap, ..s };
    let f = make("space", 38.0, vec![wait(part(0.0, 10.0), 3.0), wait(part(10.0, 10.0), 5.0)]); hears(&f, 1.0, 0); hears(&f, 4.0, 300); hears(&f, 12.0, 300); hears(&f, 15.0, 0); hears(&f, 17.0, 0); hears(&f, 19.0, 1000); hears(&f, 25.0, 1000); hears(&f, 30.0, 300);
    let f = make("end", 20.0, vec![part(0.0, 10.0), wait(part(0.0, 10.0), 36000.0)]); hears(&f, 5.0, 300); hears(&f, 12.0, 0); hears(&f, 18.0, 0);
    // short pieces at places the window worked out: 2 seconds, a space, 3 seconds, then straight on
    let set = |s: Song, gap: f64, blend: f64| Song { gap, blend: Some(blend), ..s };
    let f = make("places", 14.0, vec![set(part(11.0, 2.0), 1.0, 0.0), set(part(21.0, 3.0), 2.0, 0.0), set(part(24.0, 3.0), 0.0, 0.0), set(part(1.0, 8.0), 0.0, 1.0), wait(part(0.0, 10.0), 36000.0)]); hears(&f, 0.4, 0); hears(&f, 1.6, 1000); hears(&f, 4.0, 0); hears(&f, 6.0, 3000); hears(&f, 8.4, 3000); hears(&f, 11.5, 300);
    // quieter from second 3 to second 6
    let i = Item { dur: 12.0, ..k.e.video(&red, false).unwrap().unwrap() }; let f = k.e.make(&Project { items: vec![i], songs: vec![Song { full: 30.0, ..part(0.0, 10.0) }], volume: 1.0, folder: k.t.join("levels").to_string_lossy().into(), name: "levels".into(), levels: vec![(3.0, -0.9), (6.0, 0.9)] }, &mut |_, _| {}, &AtomicBool::new(false)).unwrap();
    let (a, b, c) = (tone(&k.e, &f, 300, 2.0), tone(&k.e, &f, 300, 4.5), tone(&k.e, &f, 300, 7.0)); assert!((a - b - 20.0).abs() < 2.0 && (a - c).abs() < 3.0, "{a} {b} {c}");
    assert!(k.e.wave(&song).unwrap().exists());
    assert!(k.e.title_image(b"x").unwrap().parent().unwrap().ends_with("titles")); // Free up space clears this folder, so no title block may be in it
}

#[test]
fn a_busy_picture_stays_small() {
    let k = Kit::new("small"); let busy = k.t.join("busy.mp4"); ff(&k.e, &["-f", "lavfi", "-i", "testsrc2=s=2560x1440:r=30:d=12,noise=alls=60:allf=t", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p"], &busy);
    let f = k.e.make(&Project { items: vec![k.e.video(&busy, false).unwrap().unwrap()], songs: vec![], volume: 1.0, folder: k.t.join("out").to_string_lossy().into(), name: "small".into(), levels: vec![] }, &mut |_, _| {}, &AtomicBool::new(false)).unwrap();
    let mbit = |f: &Path| std::fs::metadata(f).unwrap().len() as f64 * 8.0 / 12.0 / 1e6; assert!(mbit(&busy) > 30.0 && mbit(&f) < 11.0, "{} became {}", mbit(&busy), mbit(&f));
}

#[test]
fn stops_and_says_what_is_wrong() {
    let (e, t) = setup("wrong");
    clip(&e, t.join("in/bedtime.mp4"), "1280x720", "25", true);
    let (items, _) = e.arrange(&t.join("in"), None).unwrap();
    let mut p = Project { items, songs: vec![], volume: 1.0, folder: t.join("out").to_string_lossy().into(), name: String::new(), levels: vec![] };
    assert_eq!(e.make(&p, &mut |_, _| {}, &AtomicBool::new(true)).unwrap_err(), STOPPED);
    p.items[0].path = "C:/gone.mp4".into();
    assert!(e.make(&p, &mut |_, _| {}, &AtomicBool::new(false)).unwrap_err().contains("not there any more"));
    std::fs::write(t.join("in/junk.mp4"), "not a video").unwrap();
    assert!(e.video(&t.join("in/junk.mp4"), true).unwrap().is_none());
    std::fs::remove_dir_all(&t).unwrap();
}

/// Average red, green and blue of one moment, optionally of only part of the picture.
fn color(e: &Engine, p: &Path, at: f64, crop: &str) -> [u8; 3] {
    let o = Command::new(&e.ffmpeg).args(["-v", "error", "-ss", &at.to_string(), "-i"]).arg(p).args(["-frames:v", "1", "-vf", &format!("{crop}scale=1:1:flags=area,format=rgb24"), "-f", "rawvideo", "-"]).output().unwrap();
    o.stdout[..3].try_into().unwrap()
}

/// A folder with ffmpeg for one test; gone when the test is over.
struct Kit { e: Engine, t: PathBuf }
impl Drop for Kit { fn drop(&mut self) { let _ = std::fs::remove_dir_all(&self.t); } }
impl Kit {
    fn new(name: &str) -> Kit { let (e, t) = setup(name); Kit { e, t } }
    fn build(&self, name: &str, items: Vec<Item>) -> PathBuf {
        let p = Project { items, songs: vec![], volume: 1.0, folder: self.t.join("out").join(name).to_string_lossy().into(), name: name.into(), levels: vec![] };
        self.e.make(&p, &mut |_, _| {}, &AtomicBool::new(false)).unwrap()
    }
    /// red, then green, then blue, two seconds each; a beep only while it is green
    fn rgb(&self) -> Rgb {
        let a = self.t.join("rgb.mp4");
        ff(&self.e, &["-f", "lavfi", "-i", "color=red:s=640x360:r=30:d=2", "-f", "lavfi", "-i", "color=lime:s=640x360:r=30:d=2", "-f", "lavfi", "-i", "color=blue:s=640x360:r=30:d=2", "-f", "lavfi", "-i", "sine=f=500:r=44100:d=6", "-filter_complex", "[0][1][2]concat=n=3[v];[3]volume='between(t,2,4)':eval=frame[a]", "-map", "[v]", "-map", "[a]", "-pix_fmt", "yuv420p"], &a);
        Rgb(self.e.video(&a, true).unwrap().unwrap())
    }
    /// a see-through picture with a white bottom right corner
    fn corner(&self) -> String { let k = self; let words = k.t.join("words.png"); ff(&k.e, &["-f", "lavfi", "-i", "color=white@0:s=1920x1080,format=rgba,drawbox=x=960:y=540:w=960:h=540:c=white@1:t=fill:replace=1", "-frames:v", "1"], &words); words.to_string_lossy().into() }
}
struct Rgb(Item);
impl Rgb { fn cut(&self, start: f64, dur: f64, ed: Edit) -> Item { Item { dur, edit: Edit { start, full: 6.0, ..ed }, ..self.0.clone() } } }
fn with(join: &str) -> Edit { Edit { join: join.into(), ..Edit::default() } }
fn near(got: [u8; 3], want: [u8; 3], what: &str) { assert!(got.iter().zip(want).all(|(g, w)| g.abs_diff(w) < 40), "{what}: {got:?}, expected {want:?}"); }
const RED: [u8; 3] = [255, 0, 0]; const GREEN: [u8; 3] = [0, 255, 0]; const BLUE: [u8; 3] = [0, 0, 255];

#[test]
fn cuts_and_speed() {
    let k = Kit::new("cuts_and_speed"); let r = k.rgb();
    // the green part twice as fast, straight into the blue part, then the red part at half speed and half brightness
    let f = k.build("cuts", vec![r.cut(2.0, 1.0, Edit { speed: 2.0, ..with("") }), r.cut(4.0, 2.0, with("cut")), r.cut(0.0, 4.0, Edit { speed: 0.5, bright: 0.5, ..with("cut") })]);
    assert!((k.e.probe(&f).unwrap().dur - 7.0).abs() < 0.06);
    for (at, want) in [(0.5, GREEN), (0.92, GREEN), (1.04, BLUE), (2.92, BLUE), (3.04, [128, 0, 0]), (6.5, [128, 0, 0])] { near(color(&k.e, &f, at, ""), want, &format!("at {at}")); }
    assert!(loud(&k.e, &f, 0.35, 0.3) > -40.0 && loud(&k.e, &f, 1.2, 5.0) < -60.0, "the beep stays with the green part");
}

#[test]
fn blends() {
    let k = Kit::new("blends"); let r = k.rgb(); let k2 = &k;
    // blends: the movie gets shorter by each one, and the middle of a blend shows both clips
    let f = k.build("blend", vec![r.cut(0.0, 2.0, with("")), r.cut(4.0, 2.0, with("fade")), r.cut(2.0, 2.0, with("wipeleft"))]);
    assert!((k.e.probe(&f).unwrap().dur - 4.0).abs() < 0.06);
    near(color(&k.e, &f, 0.8, ""), RED, "before the blend"); near(color(&k.e, &f, 1.5, ""), [128, 0, 128], "half RED, half blue"); near(color(&k.e, &f, 2.0, ""), BLUE, "blend is over");
    near(color(&k.e, &f, 2.5, "crop=600:1080:0:0,"), BLUE, "wipe, left side"); near(color(&k.e, &f, 2.5, "crop=600:1080:1320:0,"), GREEN, "wipe, right side");
    // every other one at least gives a movie of the right length
    std::thread::scope(|s| for k in 0..4 { let (s2, r) = (k2, &r); s.spawn(move || for b in BLENDS.iter().skip(k).step_by(4) { let f = s2.build(b, vec![r.cut(0.0, 1.0, with("")), r.cut(4.0, 1.0, with(b))]); assert!((s2.e.probe(&f).unwrap().dur - 1.52).abs() < 0.06, "{b}"); }); });
}

#[test]
fn words() {
    let k = Kit::new("words"); let (r, words) = (k.rgb(), k.corner());
    // words over the picture: white in the bottom right corner, here for one second of a red clip that starts with a blend
    let say = |secs: f64, join: &str| Edit { layers: vec![Layer { img: words.clone(), secs, ..Layer::default() }], ..with(join) };
    let f = k.build("words", vec![r.cut(4.0, 2.0, with("")), r.cut(0.0, 2.0, say(1.2, "fade")), r.cut(2.0, 2.0, say(0.0, "cut"))]);
    assert!((k.e.probe(&f).unwrap().dur - 5.0).abs() < 0.06); let (corner, rest) = ("crop=800:400:1040:600,", "crop=800:400:80:80,");
    near(color(&k.e, &f, 0.9, corner), BLUE, "before the words"); near(color(&k.e, &f, 1.5, corner), [128, 128, 255], "the words blend in with their clip"); near(color(&k.e, &f, 1.5, rest), [128, 0, 128], "beside them");
    near(color(&k.e, &f, 2.04, corner), [255, 128, 128], "fading out"); near(color(&k.e, &f, 2.5, corner), RED, "gone"); near(color(&k.e, &f, 3.1, corner), [255; 3], "all of the next clip"); near(color(&k.e, &f, 4.5, corner), [255; 3], "to its end"); near(color(&k.e, &f, 4.5, rest), GREEN, "and beside them");
}

#[test]
fn motion() {
    let k = Kit::new("motion"); let words = k.corner();
    // zooming in pushes the border out of the picture; moving right ends at the right side; a bouncing layer still ends up in place
    let ring = k.t.join("ring.mp4"); ff(&k.e, &["-f", "lavfi", "-i", "color=red:s=1920x1080:r=25:d=3", "-vf", "drawbox=x=0:y=0:w=150:h=1080:c=blue:t=fill,drawbox=x=1770:y=0:w=150:h=1080:c=lime:t=fill", "-pix_fmt", "yuv420p"], &ring);
    let i = k.e.video(&ring, false).unwrap().unwrap(); let go = |m: &str, join: &str| Item { edit: Edit { motion: m.into(), ..with(join) }, ..i.clone() };
    let f = k.build("motion", vec![go("in", ""), go("right", "cut"), Item { edit: Edit { layers: vec![Layer { img: words.clone(), r#move: "bounce".into(), ..Layer::default() }, Layer { img: words.clone(), secs: 1.0, r#move: "sway".into() }], ..with("cut") }, ..i.clone() }]);
    let (l, r) = ("crop=60:600:10:200,", "crop=60:600:1850:200,"); assert!((k.e.probe(&f).unwrap().dur - 9.0).abs() < 0.06);
    near(color(&k.e, &f, 0.4, l), BLUE, "zoom begins with the whole picture"); near(color(&k.e, &f, 2.6, l), RED, "and ends closer"); near(color(&k.e, &f, 3.04, l), BLUE, "move right begins at the left"); near(color(&k.e, &f, 5.9, l), RED, "leaves it"); near(color(&k.e, &f, 3.04, r), RED, "with the right side hidden"); near(color(&k.e, &f, 5.9, r), GREEN, "and ends there"); near(color(&k.e, &f, 8.0, "crop=600:300:1200:640,"), [255; 3], "two layers");
}

#[test]
fn turn_and_fill() {
    let k = Kit::new("turn_and_fill");
    let tall = k.t.join("tall.mp4"); // top half white, bottom half black
    ff(&k.e, &["-f", "lavfi", "-i", "color=white:s=360x640:r=25:d=4", "-vf", "drawbox=y=320:h=320:c=black:t=fill", "-pix_fmt", "yuv420p"], &tall);
    // turned a quarter clockwise the white top is on the right; "fill" leaves no black sides
    let i = k.e.video(&tall, false).unwrap().unwrap();
    let f = k.build("turn", vec![Item { dur: 1.0, edit: Edit { turn: 90, ..Edit::default() }, ..i.clone() }, Item { dur: 1.0, edit: Edit { fill: true, ..with("cut") }, ..i }]);
    near(color(&k.e, &f, 0.6, "crop=600:900:1100:90,"), [255; 3], "right"); near(color(&k.e, &f, 0.6, "crop=600:900:200:90,"), [0; 3], "left"); near(color(&k.e, &f, 1.5, "crop=200:400:0:0,"), [255; 3], "filled to the edge");
}
