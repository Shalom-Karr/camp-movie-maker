# Camp Movie Maker

A small Windows program that joins finished day videos into one long movie: put them in order, add title blocks and music, click **Make the movie**.

**Download:** the `Camp Movie Maker_x.y.z_x64-setup.exe` file on the [latest release](../../releases/latest). It installs for the current user, no admin needed. It is not code-signed, so Windows may show "protected your PC": click **More info**, then **Run anyway**.

## Using it

1. **Pick the videos folder.** Days go in camp order with week and day blocks between them. A video is matched by the day's theme word in its file name, or by a `7.21.26` style folder. A file with "highlights" in its name goes first and one with "favorite" goes last. Phone clips (`PXL_...`) are skipped.
2. Drag the pictures at the bottom to change the order. Press **Play** to watch the whole thing first, music included.
3. **Title blocks** has ready-made blocks and lets you type your own. **Music** holds the songs.
4. **Make the movie.** It saves `Name.mp4`, `Name (no music).mp4` and `Name (music only).m4a`. Changing only the music or the order later is quick, because finished parts are kept in `working files`.

**Version history** lists every change with its time. **Go back to this** brings the list back to that moment, and Undo reverses it. The newest 400 versions are kept.

**Free up space** shows how much the leftover parts take and deletes them after you type CLEAR. It never touches videos, songs, finished movies or the version history.

Days that keep their own sound: Freezepop, Watercolor, Championship, Birthday, Milkshake, Snapshot, and the favorites. All others start silent; **Turn sound on** changes that.

## Building

Rust, [Tauri 2](https://tauri.app), plain HTML/CSS/JS, and ffmpeg for the video work.

```powershell
./scripts/get-ffmpeg.ps1                 # ffmpeg.exe is too big for git
cd src-tauri; cargo test                 # builds a real small movie and measures picture and sound
npx @tauri-apps/cli@2 build              # installer in target/release/bundle/nsis
python ../scripts/test-window.py         # clicks through the real window (needs: pip install playwright)
```

- `src-tauri/src/engine.rs`: camp order, title blocks, ffmpeg steps. The camp's days are the `DAYS` table at the top.
- `src-tauri/src/store.rs`: the saved list, version history and clearing leftovers.
- `src-tauri/src/lib.rs`: the commands the window calls.
- `ui/`: the window. `ui/block.js` draws title blocks.

Pushing a `v*` tag tests, builds and publishes a release.

The installer includes [ffmpeg](https://ffmpeg.org) (GPL v3, [gyan.dev build](https://github.com/GyanD/codexffmpeg/releases/tag/9.1), where its source is linked). It runs as a separate program.
