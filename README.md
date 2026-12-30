# Camp Movie Maker

A small Windows program that joins finished day videos into one long movie: put them in order, add title blocks and music, click **Make the movie**.

**Download:** the `Camp Movie Maker_x.y.z_x64-setup.exe` file on the [latest release](../../releases/latest). It installs for the current user, no admin needed. It is not code-signed, so Windows may show "protected your PC": click **More info**, then **Run anyway**.

## Using it

1. **Use a setup file** if you have one for your camp (see below). Without one, videos go in order by file name and keep their own sound.
2. **Pick the videos folder.**
3. Drag the pictures at the bottom to change the order. Press **Play** to watch the whole thing first, music included, and **Full screen** (F) to see it on the whole screen; Esc goes back.
4. **Title blocks** lets you type your own and offers the ones from the setup file. **Music** holds the songs. **Use a part** next to a song plays only the piece you choose, or cuts the song in two pieces. **Plays from** and **through the end of** keep a song on one day or a few days, from one title to another, so the music does not change in the middle of a day.
5. **Make the movie.** It saves `Name.mp4`, `Name (no music).mp4` and `Name (music only).m4a`. Changing only the music or the order later is quick, because finished parts are kept in `working files`.

### Simple and Detailed

The switch is at the top. **Simple** has the steps above. **Detailed** adds a timeline drawn to scale:

- **Cut at the line** (S), **Remove before**, **Remove after**, or drag the green edges of a clip. Arrow keys move the line one picture, with Shift one second. The video files are never changed.
- Choose many clips with their little boxes, Ctrl or Shift and click, or **Choose all**, then turn their sound off, remove, drag or change them together.
- Volume, speed, brightness, color, turn sideways, fill the screen.
- **Words on video**: type a title or header on one clip or on all chosen clips. Font, size, place, color and how long it shows change for the chosen clips or for all words in the movie at once.
- **Elements**: stickers or your own picture (a logo), dragged to their place on the screen.
- **Motion**: a slow zoom or move over the clip. Words and elements can bounce or sway.
- **Right click** a clip to cut it at that spot, copy, paste and everything else. Simple mode has a short right-click menu too.
- **Drag a song under the videos**, from the Music list or along the timeline, in Simple and in Detailed. Drag its ends to make it shorter or longer. It catches the beginnings and ends of the clips, moves along with the clip it begins at, and leaves the other songs where they are.
- **Double-click** a song on the timeline to edit it with its videos above it: choose where it begins and ends, which part of the song you hear, and make a few seconds louder or quieter. **Fit to the videos** makes it end with the clips it is under.
- **Right click** a clip and choose **Put music under it** to play a song during just that clip, or all the chosen clips. **Music during it** on the right makes the music louder or quieter for a clip.
- **Right click** a song in the timeline to cut it there, pause the music there, or remove what is before or after that spot. A piece is at least 1 second long.
- **Transitions**: 59 of them, such as fold, flip, star, heart, window shades, curtain, blinds, slides and wipes. A transition overlaps two clips, so the movie gets that much shorter.

Going back to Simple keeps everything done in Detailed.

### Setup files

A setup file is JSON that describes one camp: the order, title blocks and which days keep their sound. No camp is built into the program. [setups/camp-bounce-2026.json](setups/camp-bounce-2026.json) is a complete one to copy for the next year.

```json
{
  "name": "Camp Bounce 2027",
  "skip": ["PXL_"],
  "first": { "match": ["highlight"] },
  "weeks": [
    { "title": "WEEK 1", "days": [
      { "date": "2027-07-05", "top": "MONDAY", "title": "POOL DAY", "sound": true },
      { "title": "HIKE", "match": ["hike", "mountain"] }
    ] }
  ],
  "last": { "match": ["fav"], "sound": true },
  "closing": { "top": "CAMP BOUNCE 2027", "title": "WE MISS YOU!" }
}
```

Only `name`, `weeks`, `days` and each day's `title` are needed. A video belongs to a day when its file name has one of the `match` words (the title if there are none; spaces and capitals do not matter), or when it is in a folder named by date, like `7.5.27`. `first` and `last` go to the start and end. `skip` leaves out files whose names begin that way. Videos that match nothing go to the end, with a note. Weeks and days without a video get no title block.

**File > Save** (Ctrl+S) writes a `.skvid` file with the whole movie list: order, cuts, words, music and all. Double-click it to open it again, or keep several for different versions. It does not contain the videos; if they moved or it is opened on another computer, the program asks for the folder they are in now. Closing the program with unsaved changes asks first.

**File > Change it with an AI** gives the movie to an AI as JSON text, with the instructions inside, and takes the changed text back. The AI gets names, words and times, never videos or folder names (a folder's name only when two files are called the same). The answer is checked before anything changes, and Undo takes it back. The format is explained at [video-tool.shalomkarr.com/ai](https://video-tool.shalomkarr.com/ai) ([plain text](https://video-tool.shalomkarr.com/ai.txt)).

**Small screens**: everything gets smaller by itself so it fits. **File > Make everything smaller** or **bigger** (Ctrl - and Ctrl +) changes the size, and Ctrl 0 puts it back.

**Version history** lists every change with its time. Each one is also a `.skvid` file, named by date and time, in `Documents\Camp Movie Maker\Auto saves`. **Go back to this** brings the list back to that moment, and Undo reverses it. The newest 400 versions are kept.

**Updates**: the program looks for a new version when it starts and every 6 hours, and asks before it updates. **File > Check for updates** looks right away. Versions before 1.5.0 have to be updated by hand once.

**Feedback** sends a message through [video-tool.shalomkarr.com](https://video-tool.shalomkarr.com): only what is typed and the version number.

**Free up space** shows how much the leftover parts take and deletes them after you type CLEAR. It never touches videos, songs, finished movies or the version history.

## Building

Rust, [Tauri 2](https://tauri.app), plain HTML/CSS/JS, and ffmpeg for the video work.

```powershell
./scripts/get-ffmpeg.ps1                 # ffmpeg.exe is too big for git
cd src-tauri; cargo test                 # builds a real small movie and measures picture and sound
npx @tauri-apps/cli@2 build              # installer in target/release/bundle/nsis
python ../scripts/test-window.py         # clicks through the real window (needs: pip install playwright)
```

- `src-tauri/src/engine.rs`: setup files, order, cuts and transitions, ffmpeg steps.
- `src-tauri/src/store.rs`: the saved list, .skvid files, version history and clearing leftovers.
- `src-tauri/src/blends.rs`: the transitions for ffmpeg; `ui/blends.js` is the same list for the preview.
- `site/`: video-tool.shalomkarr.com, with the download link and the feedback inbox (Cloudflare Worker and D1).
- `src-tauri/src/lib.rs`: the commands the window calls.
- `ui/`: the window. `block.js` draws title blocks, `player.js` plays the list, `detail.js` is detailed mode, `files.js` saves and opens, `ai.js` makes and reads the text for an AI (`site/public/ai.txt` explains that format; change both together). `measure` in `player.js` and `pieces` in `engine.rs` must count time the same way.

## Releasing

1. Raise the version in `src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml`, and say what is new in `CHANGELOG.md`.
2. Push a `v*` tag. GitHub tests, builds and signs it, and makes a **draft** release.
3. Test the files from the draft, also as an update from the version before.
4. `gh release edit v1.2.3 --draft=false --latest`. Programs see it within 6 hours, or at their next start.

The program only installs an update that was signed with our key (`plugins.updater.pubkey` in `tauri.conf.json`). The secret half is the GitHub secret `TAURI_SIGNING_PRIVATE_KEY`; without it, installed programs can never be updated again, so keep a copy offline.

The installer includes [ffmpeg](https://ffmpeg.org) (GPL v3, [gyan.dev build](https://github.com/GyanD/codexffmpeg/releases/tag/9.1), where its source is linked). It runs as a separate program.
