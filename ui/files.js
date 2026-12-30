'use strict';
// .skvid files: save, open, closing the program, and finding videos that moved. The list itself also saves by itself after every change.
const two = n => String(n).padStart(2, '0'), stamp = (d = new Date()) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}.${two(d.getMinutes())}.${two(d.getSeconds())}.${String(d.getMilliseconds()).padStart(3, '0')}`;
const keep = () => call('save_project', { project: S, label, stamp: stamp() }).then(() => { keep.failed = false; fileLine(); }, () => { keep.failed = true; fileLine(); });
const sorted = (_, v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a < b ? -1 : 1)) : v; // the saved list comes back with its keys in another order
function print() { let h = 5381; for (const c of JSON.stringify([S.items, S.songs, S.volume, S.name, S.setup], sorted)) h = (h * 33 + c.charCodeAt(0)) % 9007199254740881; return h; } // a fingerprint, to see if the file is up to date
const unsaved = () => S.items.length > 0 && S.savedAs !== print();
function fileLine() {
  $('saved').textContent = keep.failed ? 'The automatic save does not work' : !S.items.length ? '' : !S.file ? 'Not saved as a file yet' : unsaved() ? `Changes not in ${file(S.file)} yet` : `Saved in ${file(S.file)}`; $('saved').title = S.file || '';
  const t = `${S.file ? file(S.file) + ' - ' : ''}Camp Movie Maker`; if (t !== fileLine.was) { fileLine.was = t; T.window.getCurrentWindow().setTitle(t); }
}
async function saveTo(path) { const p = await busy('Saving...', () => call('save_file', { path, project: S })); if (!p) return false; S.file = p; S.savedAs = print(); draw(); return true; }
async function saveAs() { const name = S.name.replace(/[\\/:*?"<>|]/g, ''), p = await T.dialog.save({ title: 'Save this movie to open it again later', defaultPath: S.file || `${name || 'My movie'}.skvid`, filters: [{ name: 'Camp Movie Maker movie', extensions: ['skvid'] }] }); return p ? saveTo(p) : false; }
const save = () => S.file ? saveTo(S.file) : saveAs();
let asking = null;
function safe(text) { // true when it is fine to leave this movie: saved, or the person does not want to
  if (!unsaved()) return Promise.resolve(true); if (asking) return asking; stopPlay(); const d = $('keepBox'); $('keepText').textContent = text; d.showModal();
  return asking = new Promise(ok => { const end = v => { asking = null; d.oncancel = null; if (d.open) d.close(); ok(v); }; $('keepSave').onclick = async () => { d.close(); end(await save()); }; $('keepNot').onclick = () => end(true); $('keepStay').onclick = () => end(false); d.oncancel = e => { e.preventDefault(); end(false); }; });
}
async function openFile(path) {
  if (!await safe('Save this movie before opening the other one?')) return; const r = await busy('Opening...', () => call('open_file', { path })); if (!r) return; const [p, auto] = r; stopPlay();
  Object.assign(S, { media: [], setup: null, from: '', look: undefined }, p, { mode: S.mode, folder: p.folder || S.folder }); S.file = auto ? '' : path; back = []; ahead = []; sel = 0; picked = new Set([0]); label = 'Opened ' + file(path); measure(); await redraw(S.items); S.savedAs = auto ? 0 : print(); show(0); draw(); await missing();
}
const pickFile = async () => { const f = await dlg({ title: 'Open a movie', filters: [{ name: 'Camp Movie Maker movie', extensions: ['skvid'] }] }); if (f) openFile(f); };
async function newMovie() { if (!await safe('Save this movie before starting a new one?')) return; stopPlay(); label = 'Started a new movie'; Object.assign(S, { items: [], media: [], songs: [], file: '', savedAs: 0, from: '', name: S.setup?.name || 'My movie' }); back = []; ahead = []; sel = 0; picked = new Set([0]); measure(); show(0); draw(); }
$('file').onclick = () => { const r = $('file').getBoundingClientRect(), none = !S.items.length; menu(r.left, r.bottom + 4, [['folder', 'Open a movie (.skvid)', pickFile, false, 'Ctrl+O'], ['disk', 'Save', save, none, 'Ctrl+S'], ['disk', 'Save as another file', saveAs, none], ['plus', 'Start a new movie', newMovie, none], ['list', 'Use a setup file (.json)', () => $('setup').click()], ['talk', 'Change it with an AI', openAI, none], null, ['clock', 'Version history', () => $('history').click()], ['folder', 'Show the automatic saves', () => call('show_autosaves')], ['trash', 'Free up space', () => $('space').click()], null, ['small', 'Make everything smaller', () => resize(-0.1), false, 'Ctrl -'], ['full', 'Make everything bigger', () => resize(0.1), false, 'Ctrl +'], null, ['down', 'Check for updates', () => lookForUpdate(true)]]); };
addEventListener('keydown', e => { const k = e.key.toLowerCase(); if (!e.ctrlKey || !['s', 'o'].includes(k)) return; e.preventDefault(); e.stopImmediatePropagation(); if (document.querySelector('dialog[open]')) return; if (k === 'o') pickFile(); else if (S.items.length) save(); }, true);
T.window.getCurrentWindow().onCloseRequested(async e => { e.preventDefault(); const work = $('exportBox').open && !$('working').hidden; if (document.querySelector('dialog[open]') && !work) document.querySelectorAll('dialog[open]:not(#keepBox)').forEach(d => d.close()); if (work && !await say('The movie is still being made', 'Closing the program stops it.', true)) return; if (await safe('Save this movie as a .skvid file before closing? You can open it again later.')) { clearTimeout(draw.t); await keep(); T.window.getCurrentWindow().destroy(); } });
// ---- a small screen gets everything a bit smaller, so it all fits; the person can change the size too
let taste = Math.max(-0.4, Math.min(0.6, +localStorage.taste || 0)), scale = 1;
async function fit() {
  const w = T.window.getCurrentWindow(), [s, dots] = await Promise.all([w.innerSize(), w.scaleFactor()]); if (!s.width || !s.height) return; // minimized
  const z = Math.max(0.4, Math.min(1, s.width / dots / 1100, s.height / dots / 680) + taste); if (Math.abs(z - scale) > 0.005) { scale = z; await T.webview.getCurrentWebview().setZoom(z); }
}
function resize(by) { taste = by ? Math.round(10 * Math.max(-0.4, Math.min(0.6, taste + by))) / 10 : 0; localStorage.taste = taste; return fit(); }
addEventListener('resize', () => { clearTimeout(fit.t); fit.t = setTimeout(fit, 100); }); addEventListener('keydown', e => { const by = { '-': -0.1, '=': 0.1, '+': 0.1, 0: 0 }[e.key]; if (e.ctrlKey && by !== undefined) { e.preventDefault(); resize(by); } });

// files dragged in from a folder of Windows
async function dropFiles(paths, x, y) {
  if (document.querySelector('dialog[open]') || !$('busy').hidden || big) return; const are = l => paths.filter(p => l.includes(p.split('.').pop().toLowerCase())), v = are(VIDEO), s = are(SONG), movie_ = paths.find(p => /\.skvid$/i.test(p)), t = $('track').getBoundingClientRect(), at_ = s.length && S.items.length && y > t.top ? dropTime(x) : null;
  if (movie_) return openFile(movie_); if (v.length) await addVideos(v); if (s.length) { const n = S.songs.length; await addSongs(s); if (at_ !== null && s.length === 1 && S.songs.length > n) placeSong(S.songs.at(-1), at_); }
  if (!v.length && !s.length) say('That cannot be used here', 'Drag in videos or songs.');
}
T.webview.getCurrentWebview().onDragDropEvent(({ payload: p }) => { if (p.type === 'drop' && p.paths.length) dropFiles(p.paths, p.position.x / devicePixelRatio, p.position.y / devicePixelRatio); });

T.event.listen('open-file', ({ payload }) => openFile(payload));

// ---- updates: signed releases on GitHub, checked and installed by Tauri's updater
let later = '';
async function lookForUpdate(asked) {
  let u; const look = () => T.updater.check(); try { u = asked ? await busy('Looking for a new version...', () => look().catch(() => 'no')) : await look(); } catch { return; }
  if (u === 'no') return say('Could not look for a new version', 'Check the internet connection and try again later.'); const have = await T.app.getVersion();
  if (!u) return asked && say('You have the newest version', `This is version ${have}.`);
  if (!asked && u.version === later) return; if (document.querySelector('dialog[open]') || !$('busy').hidden || big) return setTimeout(() => lookForUpdate(asked), 60000); offer(u, have);
}
function offer(u, have) {
  const d = $('newBox'), dirty = unsaved(); stopPlay(); $('newAsk').hidden = false; $('newWork').hidden = true; $('newText').textContent = `Version ${u.version} is ready. You have ${have}.${dirty ? ' Save your movie first, then the update starts.' : ''}`; $('newNotes').textContent = u.body || '';
  $('newNow').hidden = !dirty; $('newSave').querySelector('span').textContent = dirty ? 'Save and update' : 'Update now'; d.showModal();
  const go = async () => {
    $('newAsk').hidden = true; $('newWork').hidden = false; $('newBar').value = 0; if (!d.open) d.showModal(); clearTimeout(draw.t); await keep(); let all = 0, got = 0;
    try { await u.downloadAndInstall(e => { if (e.event === 'Started') all = e.data.contentLength || 0; if (e.event === 'Progress') { got += e.data.chunkLength; if (all) $('newBar').value = 100 * got / all; } }); }
    catch (e) { d.close(); say('The update did not work', `You still have version ${have}, and your movie is safe. Try again later.\n\n${e}`); }
  };
  $('newLater').onclick = () => { later = u.version; d.close(); }; $('newNow').onclick = go; $('newSave').onclick = async () => { if (unsaved()) { d.close(); if (!await save()) { d.showModal(); return; } } go(); }; d.oncancel = e => { e.preventDefault(); if ($('newWork').hidden) $('newLater').click(); };
}

// ---- videos, songs and pictures that are not where they were, for example on another computer
async function missing() {
  const all = () => [...S.items, ...S.songs].map(i => i.path).concat(S.items.flatMap(i => edit(i).bits.map(b => b.what).filter(w => w.includes(':')))), files = [...new Set(all())], ok = await call('exists', { paths: files }), gone = files.filter((_, n) => !ok[n]); if (!gone.length) return;
  if (!await say('Some files are missing', `They were moved, deleted, or are on another computer. Click OK to pick the folder they are in now.\n\n${gone.map(file).join('\n')}`, true)) return;
  const folder = await dlg({ directory: true, title: 'Pick the folder the files are in now' }); if (folder) await findIn(folder, gone);
}
async function findIn(folder, gone) {
  const found = await busy('Looking for them...', () => call('find_files', { folder, names: gone.map(g => file(g).toLowerCase()) })); if (!found) return; const now = p => gone.includes(p) && found[file(p).toLowerCase()] || p, n = gone.filter(g => now(g) !== g).length;
  if (n) change('Found the moved files', () => { for (const i of S.items) { i.path = now(i.path); if (i.edit?.bits?.length) setEdit(i, { bits: i.edit.bits.map(b => ({ ...b, what: now(b.what) })) }); } for (const s of S.songs) s.path = now(s.path); for (const m of S.media) m.path = now(m.path); }, () => { stopPlay(); show(sel); });
  await say(n === gone.length ? 'All of them were found' : `${n} of ${gone.length} were found`, n === gone.length ? '' : `Still missing:\n\n${gone.filter(g => now(g) === g).map(file).join('\n')}`);
}

(async () => {
  await fit().catch(() => {}); tab('videos'); view(); const old = await call('load_project'); if (old) Object.assign(S, old); if (!S.folder) S.folder = await call('default_folder'); setMode(); draw();
  if (S.items.length) { await redraw(S.items); draw(); }
  const first = await call('started_with'); document.body.dataset.ready = 1; if (first && first !== S.file) await openFile(first); else await missing();
  if (await call('looks_for_updates')) { lookForUpdate(); setInterval(lookForUpdate, 6 * 3600e3); }
})();
