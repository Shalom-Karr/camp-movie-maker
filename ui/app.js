'use strict';
const T = window.__TAURI__, call = T.core.invoke, $ = id => document.getElementById(id), icon = n => `<svg><use href="#i-${n}"/></svg>`;
const VIDEO = ['mp4', 'mov', 'm4v', 'avi', 'wmv', 'mkv'], SONG = ['mp3', 'm4a', 'wav', 'aac', 'wma', 'flac', 'ogg'];
// S is what gets saved. sel = the chosen clip (picked = all of them), at = the clip on the screen
let S = { items: [], media: [], songs: [], volume: 0.8, folder: '', name: 'My movie', mode: 'simple', setup: null, from: '' }, sel = 0, picked = new Set([0]), at = 0, back = [], ahead = [], playing = false, movie = '';
const song = new Audio(), thumbs = new Map(), detailed = () => S.mode === 'detailed';
const clock = s => { s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s % 60).padStart(2, '0'); };
const file = p => p.split(/[\\/]/).pop(), title = i => i.kind === 'block' ? [i.top, i.main].filter(Boolean).join(' ') : file(i.path).replace(/\.\w+$/, '');
const el = (tag, cls, html = '') => { const e = document.createElement(tag); e.className = cls; e.innerHTML = html; return e; };

// ---- small helpers for the person using it
function say(head, text, ask) {
  const d = $('msg'); d.querySelector('h1').textContent = head; d.querySelector('div').textContent = text; d.querySelector('.no').hidden = !ask; d.showModal();
  return new Promise(ok => { const end = v => { d.oncancel = null; d.close(); ok(v); }; d.querySelector('.yes').onclick = () => end(true); d.querySelector('.no').onclick = () => end(false); d.oncancel = e => { e.preventDefault(); end(false); }; });
}
async function busy(text, f) { $('busy').textContent = text; $('busy').hidden = false; try { return await f(); } catch (e) { $('busy').hidden = true; await say('That did not work', String(e)); } finally { $('busy').hidden = true; } }
async function picture(e, i) {
  const at = Math.round((edit(i).start + Math.min(1.6, i.dur * edit(i).speed / 2)) * 10) / 10, key = i.kind === 'block' ? 'block ' + i.top + '/' + i.main : at + i.path;
  if (!thumbs.has(key)) thumbs.set(key, i.kind === 'block' ? still(i.top, i.main) : call('thumb', { path: i.path, at }).then(p => T.core.convertFileSrc(p)).catch(() => ''));
  const u = await thumbs.get(key); if (u) e.style.backgroundImage = `url("${u}")`;
}
function still(top, main, w = 320) { const c = document.createElement('canvas'); c.width = w; c.height = w * 9 / 16; drawBlock(c, top, main, 1); return c.toDataURL('image/jpeg', 0.9); }

// ---- changing the movie
let label = '';
const copy = () => JSON.stringify({ items: S.items, songs: S.songs, volume: S.volume });
// f changes the list; then (if given) puts the player where it should be, otherwise it stays on the same clip
function change(what, f, then) {
  const old = copy(), was = spots(), clip = S.items[at], src = video.currentTime, had = chosen(); f(); if (copy() === old) return draw();
  label = what; back.push(old); if (back.length > 100) back.shift(); ahead = [];
  sel = Math.max(0, Math.min(sel, S.items.length - 1)); picked = new Set(had.map(i => S.items.indexOf(i)).filter(n => n >= 0)); if (!picked.has(sel)) picked = new Set([sel]);
  measure(); if (keepPlaces(was)) measure(); const n = detailed() ? S.items.indexOf(clip) : sel;
  if (then) then(); else if (clip && S.items[n] === clip) { at = n; const e = edit(clip); show(n, Math.max(0, Math.min((src - e.start) / e.speed, plan[n].len - 0.04))); } else { stopPlay(); show(n < 0 ? Math.max(0, Math.min(at, S.items.length - 1)) : n); }
  draw();
}
function step(from, to) {
  if (!from.length) return; const t = here(); stopPlay(); to.push(copy()); label = to === back ? 'Redo' : 'Undo'; Object.assign(S, JSON.parse(from.pop())); sel = Math.max(0, Math.min(sel, S.items.length - 1)); picked = new Set([sel]); measure();
  if (!S.items.length) show(0); else if (detailed()) seekTo(t); else show(sel); draw();
}
function insert(new_, where = S.items.length ? sel + 1 : 0) { if (!new_.length) return; change(new_.length === 1 ? 'Added ' + title(new_[0]) : `Added ${new_.length} videos`, () => { S.items.splice(where, 0, ...new_.map(i => ({ ...i, id: undefined }))); sel = where + new_.length - 1; }, () => { stopPlay(); show(sel); }); }
// move some clips so they sit before clip number "to"
function move(which, to) { const l = which.map(n => S.items[n]); change('Moved', () => { const rest = S.items.filter(i => !l.includes(i)), n = S.items.slice(0, to).filter(i => !l.includes(i)).length, lead = S.items[sel]; rest.splice(n, 0, ...l); S.items = rest; sel = rest.indexOf(l.includes(lead) ? lead : l[0]); }); }
function remember(items) { for (const i of items) if (i.kind === 'video' && !S.media.some(m => m.path === i.path)) S.media.push({ ...i }); }
async function redraw(items) { // title blocks that are not drawn on this computer yet, or were drawn by 1.6.1 without their words
  const ok = await call('exists', { paths: items.map(i => i.path) }), l = items.filter((i, n) => i.kind === 'block' && (!ok[n] || /[\\/]blocks[\\/][^\\/]+$/.test(i.path)));
  for (const [n, i] of l.entries()) { const b = await makeBlock(i.top, i.main, `Drawing title block ${n + 1} of ${l.length}...`); if (!b) return; i.path = b.path; if (!i.edit) i.dur = b.dur; }
}
async function loadFolder(folder) {
  const r = await busy('Looking at the videos...', () => call('load_folder', { folder, setup: S.setup })); if (!r) return;
  const [items, notes] = r;
  if (!items.length) return say('No videos there', 'That folder has no videos this program can use.');
  await redraw(items); S.from = folder;
  change('Picked the folder ' + file(folder), () => { S.media = []; remember(items); S.items = items; sel = 0; }, () => { stopPlay(); show(0); });
  if (notes.length) await say('Please check', notes.join('\n\n'));
}
async function useSetup(path) {
  const s = await busy('Reading the setup file...', () => call('read_setup', { path })); if (!s) return; S.setup = s; S.name = s.name; draw(); if (!S.items.length) show(0);
  const days = `${s.name} is set up, with ${s.weeks.reduce((a, w) => a + w.days.length, 0)} days.`;
  if (S.from && S.items.length) { if (await say(days, 'Put the videos in its order now? This replaces the movie list. You can undo it.', true)) loadFolder(S.from); } else await say(days, 'Now pick the folder with the videos.');
}
async function addVideos(paths) { const v = await busy('Looking at the videos...', () => call('read_videos', { paths, sound: !S.setup })); if (!v) return; remember(v); insert(v); if (v.length < paths.length) await say('Some files were skipped', 'They could not be read as videos.'); }
async function addSongs(paths) { const v = await busy('Listening to the songs...', () => call('read_songs', { paths })); if (!v) return; change(v.length === 1 ? 'Added the song ' + file(v[0].path) : `Added ${v.length} songs`, () => S.songs = [...S.songs.filter(s => s.gap !== NEVER), ...v]); if (v.length < paths.length) await say('Some files were skipped', 'They could not be read as songs.'); }
async function makeBlock(top, main, words = 'Drawing the title block...') {
  top = top.trim().toUpperCase(); main = main.trim().toUpperCase(); if (!main) return;
  const old = await call('find_block', { top, main }); if (old) return old;
  return busy(words, async () => {
    const c = document.createElement('canvas'); c.width = 1920; c.height = 1080; const frames = [];
    for (let n = 0; n < 50; n++) { if (n > 38) { frames.push(frames[38]); continue; } drawBlock(c, top, main, n / 49); frames.push(c.toDataURL('image/jpeg', 0.92).split(',')[1]); if (n % 8 === 0) await new Promise(r => setTimeout(r)); } // nothing moves after picture 38
    return call('new_block', { top, main, frames });
  });
}

// ---- drawing the window
function draw() {
  measure(); if (S.items[at] !== shown) show(Math.max(0, Math.min(at, S.items.length - 1))); drawTrack(); drawLibrary(); drawSongs(); buttons(); tick();
  clearTimeout(draw.t); draw.t = setTimeout(() => keep(), 300); fileLine();
}
function buttons() {
  const i = S.items[sel], n = S.items.length, l = chosen(), v = l.filter(x => x.kind === 'video'), on = v.some(x => x.sound), more = l.length > 1 ? ` (${l.length})` : '';
  $('undo').disabled = !back.length; $('redo').disabled = !ahead.length; for (const b of ['export', 'full', 'play', 'prev', 'next', 'seek', 'cut', 'before', 'after', 'all', 'zoom']) $(b).disabled = !n;
  $('left').disabled = !i || sel === 0; $('right').disabled = !i || sel === n - 1; $('remove').disabled = !i; $('edit').disabled = l.length !== 1 || i?.kind !== 'block'; $('sound').disabled = !v.length;
  $('sound').innerHTML = on ? icon('quiet') + `<span>Turn sound off${more}</span>` : icon('sound') + `<span>Turn sound on${more}</span>`; $('remove').lastChild.textContent = 'Remove' + more;
  const c = S.items.filter(x => x.kind === 'video').length; $('total').textContent = n ? `${detailed() ? '' : `${c} video${c === 1 ? '' : 's'}, `}movie length ${clock(total())}` : '';
  $('folder').classList.toggle('green', !n); if (detailed()) { drawProps(); drawJoins(); drawPane(); drawBitPane(); drawMotions(); }
}
function drawTrack() {
  if (detailed()) return drawScale();
  const t = $('track'), x = t.scrollLeft; t.replaceChildren();
  if (!S.items.length) t.append(el('div', 'empty', 'Your movie shows up here, in order from left to right.'));
  S.items.forEach((i, n) => {
    const b = el('button', `tile ${i.kind}${n === sel ? ' sel' : ''}`, `<span class="tag"></span><span class="pic"><time>${clock(i.dur)}</time></span><span class="name"></span><i></i>`);
    b.querySelector('.tag').innerHTML = i.kind === 'block' ? icon('text') + (n + 1) : icon(i.sound ? 'sound' : 'quiet') + (n + 1); b.querySelector('.name').textContent = b.title = title(i);
    grab(b, { from: n }); picture(b.querySelector('.pic'), i);
    b.onclick = () => { choose(); stopPlay(); picked = new Set([sel = n]); show(n); t.querySelectorAll('.tile').forEach((e, k) => e.classList.toggle('sel', k === n)); buttons(); };
    b.ondblclick = () => i.kind === 'block' && editBlock();
    t.append(b);
  });
  if (S.items.length) t.append(songLane()); t.scrollLeft = x; t.children[sel]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
// dragging: press on a picture, move, let go over the movie row
let press = null, held = null, ghost, mouse, crawl, justDropped = false;
function grab(e, what) { e.onpointerdown = d => { if (!d.button && !(what.song && d.target.closest('button, select'))) press = { x: d.clientX, y: d.clientY, e, what }; }; }
const place = x => { const k = [...$('track').querySelectorAll('.tile')].findIndex(e => { const r = e.getBoundingClientRect(); return x < r.left + r.width / 2; }); return k < 0 ? S.items.length : k; };
const over = () => mouse.y > $('track').getBoundingClientRect().top - 40;
function mark(n) { $('track').querySelectorAll('.tile').forEach((e, k) => e.classList.toggle('before', k === n)); [...$('track').querySelectorAll('.tile')].pop()?.classList.toggle('after', n === S.items.length); }
function letGo(drop) {
  press = null; if (!held) return; const d = held; showSnap(null); if (d.song) return letSongGo(d.song, drop); const n = drop && over() ? place(mouse.x) : -1;
  dropped();
  if (n >= 0) d.item ? insert([d.item], n) : move(detailed() && picked.has(d.from) ? [...picked].sort((a, b) => a - b) : [d.from], n);
}
function dropped() { held = null; clearInterval(crawl); ghost.remove(); mark(-1); document.querySelectorAll('.drag').forEach(e => e.classList.remove('drag')); justDropped = true; setTimeout(() => justDropped = false); }
// a song from the list goes under the videos, or to another place in the list
const dropTime = x => { const b = document.querySelector('#track .songs'); if (!b) return 0; const t = Math.max(0, Math.min(total(), tOf(x - b.getBoundingClientRect().left))); return snapTo(t) ?? t; };
const rowAt = () => { const r = $('songList').getBoundingClientRect(); if (mouse.x < r.left || mouse.x > r.right || over()) return -1; const l = [...$('songList').children], k = l.findIndex(e => { const b = e.getBoundingClientRect(); return b.height && mouse.y < b.top + b.height / 2; }); return k < 0 ? l.length : k; };
function letSongGo(s, drop) {
  const to = rowAt(), there = drop && over(); dropped(); if (!drop) return; if (there) return placeSong(s, S.items.length ? dropTime(mouse.x) : 0);
  const n = S.songs.indexOf(s); if (to >= 0 && to !== n && to !== n + 1) change('Moved', () => { S.songs.splice(n, 1); S.songs.splice(to > n ? to - 1 : to, 0, s); });
}
const aim = () => { if (!held.song) return mark(over() ? place(mouse.x) : -1); showSnap(over() && S.items.length ? dropTime(mouse.x) : null); const k = rowAt(); [...$('songList').children].forEach((e, n, l) => { e.classList.toggle('before', n === k); e.classList.toggle('after', n === l.length - 1 && k === l.length); }); };
addEventListener('pointermove', e => {
  if (!press) return; if (!e.buttons) return letGo(false); mouse = { x: e.clientX, y: e.clientY };
  if (!held) {
    if (Math.hypot(mouse.x - press.x, mouse.y - press.y) < 7) return;
    held = press.what; ghost = held.song ? el('div', 'song', '<span></span>') : press.e.cloneNode(true); if (held.song) ghost.firstChild.textContent = file(held.song.path); ghost.classList.add('ghost'); document.body.append(ghost); press.e.classList.add('drag');
    crawl = setInterval(() => { const t = $('track'), r = t.getBoundingClientRect(); if (!over()) return; if (mouse.x < r.left + 70) t.scrollLeft -= 16; if (mouse.x > r.right - 70) t.scrollLeft += 16; aim(); }, 30);
  }
  ghost.style.transform = `translate(${mouse.x + 10}px, ${mouse.y + 10}px)`; aim();
});
addEventListener('pointerup', () => letGo(true)); addEventListener('pointercancel', () => letGo(false));
addEventListener('click', e => { if (justDropped) { e.stopPropagation(); e.preventDefault(); } }, true);
$('track').onwheel = e => { if (!e.deltaX) { $('track').scrollLeft += e.deltaY; e.preventDefault(); } };
function card(i) {
  const used = i.kind === 'video' && S.items.some(x => x.path === i.path), c = el('button', 'card' + (used ? ' in' : ''), `<span class="add">${used ? '✓ In the movie' : '+ Add'}</span><span class="pic"><time>${clock(i.dur)}</time></span><span class="name"></span>`);
  c.querySelector('.name').textContent = c.title = title(i); grab(c, { item: i }); picture(c.querySelector('.pic'), i);
  c.onclick = () => used ? pick(S.items.findIndex(x => x.path === i.path)) : insert([i]);
  return c;
}
function wordCard({ top = '', title: main }) { // a title block from the setup file, drawn when it is first used
  const i = { kind: 'block', top, main, dur: 2 }, used = S.items.findIndex(x => x.kind === 'block' && x.top === top && x.main === main), c = el('button', 'card' + (used < 0 ? '' : ' in'), `<span class="add">${used < 0 ? '+ Add' : '✓ In the movie'}</span><span class="pic"></span><span class="name"></span>`);
  c.querySelector('.name').textContent = c.title = title(i); picture(c.querySelector('.pic'), i); c.onclick = async () => { if (used >= 0) return pick(used); const b = await makeBlock(top, main); if (b) insert([b]); }; return c;
}
function drawLibrary() {
  $('videoGrid').replaceChildren(...S.media.map(card)); const s = S.setup, words = s ? [...s.weeks.flatMap(w => [...(w.title ? [{ title: w.title }] : []), ...w.days]), ...(s.closing ? [s.closing] : [])] : [];
  $('blockHead').hidden = !words.length; $('blockGrid').replaceChildren(...words.map(wordCard)); $('noSetup').hidden = !s; $('blockSetup').hidden = !!s;
  $('setupLine').textContent = s ? `Set up for ${s.name}. Picking a folder puts the days in order, with title blocks between them.` : 'Videos go in order by name. A setup file can also add the order, title blocks and sound of a whole camp.';
}
function drawSongs() {
  $('volume').value = S.volume * 100;
  $('songList').replaceChildren(...S.songs.map((s, n) => {
    const r = el('div', 'song', `<span></span><small class="dim">${s.gap && s.gap !== NEVER ? clock(s.gap) + ' without music, then ' : ''}${songTime(s)}${whenPlays(s, n)}</small><button>${icon('pencil')}${placed(s) ? 'Edit' : 'Use a part'}</button><button>${icon('up')}Up</button><button>${icon('down')}Down</button><button>${icon('trash')}Remove</button>`), [p, u, d, x] = r.querySelectorAll('button');
    r.querySelector('span').textContent = file(s.path); u.disabled = !n; d.disabled = n === S.songs.length - 1;
    const to = k => () => change('Moved', () => S.songs.splice(k, 0, S.songs.splice(n, 1)[0])); u.onclick = to(n - 1); d.onclick = to(n + 1); x.onclick = () => change('Removed the song ' + file(s.path), () => S.songs.splice(n, 1)); p.onclick = () => { if (!placed(s)) return songPart(n); const k = music.findIndex(m => m.n === n && m.at < total()); if (k < 0) say('This song does not play now', 'Another song lies over it, or the movie ends before it. Drag it to another place first.'); else editSong(k); };
    r.hidden = s.gap === NEVER; r.append(dayPicker(s, n)); grab(r, { song: s }); r.title = 'Drag it under the videos, to the place where it should begin'; return r;
  }));
}
function tab(n) { document.querySelectorAll('nav button').forEach(b => b.setAttribute('aria-selected', b.dataset.tab === n)); document.querySelectorAll('.pane').forEach(p => p.classList.toggle('on', p.id === n)); }
function pick(n) { stopPlay(); sel = Math.max(0, Math.min(n, S.items.length - 1)); picked = new Set([sel]); show(sel); draw(); $('track').querySelectorAll('.tile')[sel]?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }

// ---- buttons
const dlg = T.dialog.open, list = r => r ? [].concat(r) : [];
document.querySelectorAll('nav button').forEach(b => b.onclick = () => tab(b.dataset.tab));
$('folder').onclick = async () => { const f = await dlg({ directory: true, title: 'Pick the folder with the videos' }); if (f && (!S.items.length || await say('Start the list over?', 'This replaces the movie list with the videos in that folder. You can undo it.', true))) loadFolder(f); };
$('setup').onclick = async () => { const f = await dlg({ title: 'Pick the setup file', filters: [{ name: 'Setup file', extensions: ['json'] }] }); if (f) useSetup(f); };
$('setup2').onclick = () => $('setup').click(); $('noSetup').onclick = () => { S.setup = null; draw(); if (!S.items.length) show(0); };
$('addVideos').onclick = async () => { const p = list(await dlg({ multiple: true, title: 'Pick videos', filters: [{ name: 'Videos', extensions: VIDEO }] })); if (p.length) addVideos(p); };
$('addSongs').onclick = async () => { const p = list(await dlg({ multiple: true, title: 'Pick songs', filters: [{ name: 'Songs', extensions: SONG }] })); if (p.length) addSongs(p); };
let loud = null; $('volume').oninput = () => { loud ??= copy(); S.volume = $('volume').value / 100; tune(); }; $('volume').onchange = () => { if (loud) { back.push(loud); ahead = []; loud = null; } label = 'Music volume'; draw(); };
$('undo').onclick = () => step(back, ahead); $('redo').onclick = () => step(ahead, back);
$('left').onclick = () => move([sel], sel - 1); $('right').onclick = () => move([sel], sel + 2); $('remove').onclick = () => { const l = chosen(); if (l.length) change('Removed ' + many(l.length, title(l[0])), () => { sel = Math.min(...picked); S.items = S.items.filter(i => !l.includes(i)); }); }; $('sound').onclick = () => { const v = videos(), on = !v.some(i => i.sound); change('Sound', () => v.forEach(i => i.sound = on)); }; $('edit').onclick = editBlock;
let editing = -1;
function view() { drawBlock($('blockView'), $('top').value.trim().toUpperCase(), $('big').value.trim().toUpperCase() || 'YOUR WORDS', 1); }
function editBlock() { const i = S.items[sel]; if (i?.kind !== 'block') return; editing = sel; $('top').value = i.top; $('big').value = i.main; $('blockForm').querySelector('button').innerHTML = icon('pencil') + 'Save the change'; tab('blocks'); view(); $('big').focus(); }
$('top').oninput = $('big').oninput = view;
$('blockForm').onsubmit = async e => {
  e.preventDefault(); const n = editing, was = S.items[n], b = await makeBlock($('top').value, $('big').value); if (!b) return;
  if (n >= 0 && was && S.items[n] === was) change('Changed words to ' + title(b), () => { if (was.edit) setEdit(b, { join: edit(was).join, join_len: edit(was).join_len }); if (was.id) b.id = was.id; S.items[n] = b; sel = n; }); else insert([b]);
  editing = -1; $('top').value = $('big').value = ''; $('blockForm').querySelector('button').innerHTML = icon('plus') + 'Add to the movie'; view();
};
onkeydown = e => {
  if (e.target.matches('input:not([type=range]), select, textarea') || document.querySelector('dialog[open]')) return; const k = e.key.toLowerCase(); if (big) return bigKeys(e, k);
  if (e.ctrlKey && k === 'z') $('undo').click(); else if (e.ctrlKey && k === 'y') $('redo').click(); else if (k === 'delete') { const m = songNow(); if (m >= 0) takeOff(m); else $('remove').click(); } else if (k === ' ') $('play').click(); else if (k === 'f11' || (k === 'f' && !e.ctrlKey)) full(true); else if (!detailed()) return; else if (e.ctrlKey && k === 'a') $('all').click(); else if (e.ctrlKey && k === 'c') copyClips(); else if (e.ctrlKey && k === 'v') pasteClips(); else if (!e.ctrlKey && k === 's') $('cut').click();
  else if ((k === 'arrowleft' || k === 'arrowright') && !e.target.matches('input')) { stopPlay(); seekTo(here() + (k === 'arrowleft' ? -1 : 1) * (e.shiftKey ? 1 : STEP)); } else return; e.preventDefault();
};

// ---- making the movie
const part = n => ['ask', 'working', 'done'].forEach(x => $(x).hidden = x !== n);
$('export').onclick = () => {
  stopPlay(); part('ask'); $('movieName').value = S.name; $('saveIn').textContent = $('saveIn').title = S.folder;
  $('exportNote').textContent = `Length ${clock(total())}, at most about ${size(total() * 1.2e6)}. ` + (S.songs.length ? 'It also saves a copy with no music, and the music by itself, so the music can be changed later.' : 'There is no music yet. You can make it now and add music later.'); $('exportBox').showModal();
};
$('where').onclick = async () => { const f = await dlg({ directory: true, title: 'Where should the movie be saved?' }); if (f) { S.folder = f; $('saveIn').textContent = f; draw(); } };
document.querySelectorAll('.close').forEach(b => b.onclick = () => $('exportBox').close()); $('exportBox').oncancel = e => { if (!$('working').hidden) e.preventDefault(); };
let began = 0;
$('go').onclick = async () => {
  S.name = $('movieName').value.trim() || S.name; draw(); part('working'); $('bar').value = 0; $('step').textContent = 'Starting'; $('left_').textContent = ''; $('stop').disabled = false; began = Date.now();
  try { movie = await call('make_movie', { project: { items: await withWords(S.items), songs: forMovie(), levels: levels(), volume: S.volume, folder: S.folder, name: S.name } }); $('doneWhere').textContent = movie; part('done'); }
  catch (e) { $('exportBox').close(); if (e !== 'stopped') await say('The movie was not made', String(e)); else await say('Stopped', 'The parts that were done are kept, so it goes faster next time.'); }
};
T.event.listen('progress', ({ payload: [text, pct] }) => { $('step').textContent = text; $('bar').value = pct; const s = (Date.now() - began) / 1000; if (pct > 4 && s > 8) $('left_').textContent = `${Math.round(pct)}% done, about ${Math.max(1, Math.round(s * (100 - pct) / pct / 60))} min left`; });
$('stop').onclick = () => { $('stop').disabled = true; $('step').textContent = 'Stopping...'; call('stop_movie'); };
$('watch').onclick = () => call('open_movie', { path: movie, folder: false }); $('show').onclick = () => call('open_movie', { path: movie, folder: true });

// ---- version history and free space
const hour = t => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const dayName = t => { const d = new Date(t).toDateString(); return d === new Date().toDateString() ? 'Today' : d === new Date(Date.now() - 864e5).toDateString() ? 'Yesterday' : new Date(t).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' }); };
$('history').onclick = async () => {
  stopPlay(); const box = $('versions'), all = await call('versions'); let day = ''; box.replaceChildren();
  if (!all.length) box.append(el('p', 'dim', 'No versions yet. One is saved each time you change the movie.'));
  all.forEach((v, n) => {
    if (dayName(v.saved) !== day) { day = dayName(v.saved); const h = el('h2', ''); h.textContent = day; box.append(h); }
    const r = el('div', 'version', `<time>${hour(v.saved)}</time><span><b></b><span class="dim">${v.videos} video${v.videos === 1 ? '' : 's'}, ${v.blocks} title block${v.blocks === 1 ? '' : 's'}, ${v.songs} song${v.songs === 1 ? '' : 's'}, ${clock(v.length)} long</span></span>`);
    r.querySelector('b').textContent = r.querySelector('b').title = v.label || 'Changed'; const b = el('button', '', n ? icon('undo') + 'Go back to this' : 'This is now'); b.disabled = !n; r.append(b); box.append(r);
    b.onclick = async () => { const p = await busy('Going back...', () => call('version', { id: v.id })); if (!p) return; $('historyBox').close(); await redraw(p.items); change(`Went back to ${day === 'Today' ? '' : day + ', '}${hour(v.saved)}`, () => { S.items = p.items; S.songs = p.songs; S.volume = p.volume; remember(p.items); sel = 0; }, () => { stopPlay(); show(0); }); missing(); };
  });
  $('historyBox').showModal(); box.scrollTop = 0;
};
const size = b => b >= 1e9 ? (b / 1e9).toFixed(1) + ' GB' : b >= 1e6 ? Math.round(b / 1e6) + ' MB' : Math.ceil(b / 1e3) + ' KB';
$('space').onclick = async () => {
  stopPlay(); const c = await call('cache_size', { folder: S.folder }); $('spaceWord').value = ''; $('spaceGo').disabled = true; $('spaceAsk').hidden = !c.bytes;
  $('spaceUsed').textContent = c.bytes ? `${size(c.bytes)} can be cleared.` : 'There is nothing to clear.'; if (c.bytes) { const s = el('small', 'dim'); s.textContent = c.places.join('\n'); s.style.whiteSpace = 'pre-line'; $('spaceUsed').append(s); }
  $('spaceBox').showModal();
};
$('spaceWord').oninput = () => $('spaceGo').disabled = $('spaceWord').value.trim().toUpperCase() !== 'CLEAR';
$('spaceForm').onsubmit = async e => { e.preventDefault(); if ($('spaceGo').disabled) return; $('spaceBox').close(); const n = await busy('Clearing...', () => call('clear_cache', { folder: S.folder })); thumbs.clear(); draw(); if (n !== undefined) say('Space cleared', `${size(n)} is free again.`); };
// ---- feedback
$('tell').onclick = () => { stopPlay(); $('tellSaid').textContent = ''; $('tellBox').showModal(); $('tellText').focus(); };
$('tellForm').onsubmit = async e => {
  e.preventDefault(); $('tellGo').disabled = true; $('tellSaid').textContent = 'Sending...';
  try {
    const version = await T.app.getVersion(), r = await fetch('https://video-tool.shalomkarr.com/api/feedback', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: $('tellKind').value, text: $('tellText').value, contact: $('tellWho').value, version }) }), b = await r.json().catch(() => ({}));
    if (!r.ok) throw b.error || 'It could not be sent. Please try again later.'; $('tellText').value = ''; $('tellBox').close(); say('Thank you!', 'Your message was sent.');
  } catch (x) { $('tellSaid').textContent = typeof x === 'string' ? x : 'It could not be sent. Check the internet connection and try again. Your message is still here.'; } finally { $('tellGo').disabled = false; }
};
document.querySelectorAll('.shut').forEach(b => b.onclick = () => b.closest('dialog').close());
