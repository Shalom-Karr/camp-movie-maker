'use strict';
const T = window.__TAURI__, call = T.core.invoke, $ = id => document.getElementById(id), icon = n => `<svg><use href="#i-${n}"/></svg>`;
const VIDEO = ['mp4', 'mov', 'm4v', 'avi', 'wmv', 'mkv'], SONG = ['mp3', 'm4a', 'wav', 'aac', 'wma', 'flac', 'ogg'];
// S is what gets saved. sel = chosen tile, at = playing tile
let S = { items: [], media: [], songs: [], volume: 0.8, folder: '', name: 'Camp Bounce 2026' }, sel = 0, at = 0, back = [], ahead = [], playing = false, ready = [], movie = '';
const video = $('video'), song = new Audio(), thumbs = new Map();
const clock = s => { s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s % 60).padStart(2, '0'); };
const file = p => p.split(/[\\/]/).pop(), title = i => i.kind === 'block' ? [i.top, i.main].filter(Boolean).join(' ') : file(i.path).replace(/\.\w+$/, '');
const total = () => S.items.reduce((a, i) => a + i.dur, 0), startOf = n => S.items.slice(0, n).reduce((a, i) => a + i.dur, 0);
const el = (tag, cls, html = '') => { const e = document.createElement(tag); e.className = cls; e.innerHTML = html; return e; };

// ---- small helpers for the person using it
function say(head, text, ask) {
  const d = $('msg'); d.querySelector('h1').textContent = head; d.querySelector('div').textContent = text; d.querySelector('.no').hidden = !ask; d.showModal();
  return new Promise(ok => { const end = v => { d.oncancel = null; d.close(); ok(v); }; d.querySelector('.yes').onclick = () => end(true); d.querySelector('.no').onclick = () => end(false); d.oncancel = e => { e.preventDefault(); end(false); }; });
}
async function busy(text, f) { $('busy').textContent = text; $('busy').hidden = false; try { return await f(); } catch (e) { $('busy').hidden = true; await say('That did not work', String(e)); } finally { $('busy').hidden = true; } }
async function picture(e, path) {
  if (!thumbs.has(path)) thumbs.set(path, call('thumb', { path }).then(p => T.core.convertFileSrc(p)).catch(() => ''));
  const u = await thumbs.get(path); if (u) e.style.backgroundImage = `url("${u}")`;
}

// ---- changing the movie
let label = '';
const copy = () => JSON.stringify({ items: S.items, songs: S.songs });
function change(what, f) { const old = copy(); f(); if (copy() !== old) { label = what; back.push(old); if (back.length > 100) back.shift(); ahead = []; } sel = Math.max(0, Math.min(sel, S.items.length - 1)); draw(); }
function step(from, to) { if (!from.length) return; to.push(copy()); label = to === back ? 'Redo' : 'Undo'; Object.assign(S, JSON.parse(from.pop())); sel = Math.max(0, Math.min(sel, S.items.length - 1)); draw(); }
function insert(new_, where = S.items.length ? sel + 1 : 0) { if (!new_.length) return; change(new_.length === 1 ? 'Added ' + title(new_[0]) : `Added ${new_.length} videos`, () => { S.items.splice(where, 0, ...new_.map(i => ({ ...i }))); sel = where + new_.length - 1; }); }
function move(from, to) { if (from === to || to < 0 || to >= S.items.length) return; change('Moved', () => { S.items.splice(to, 0, S.items.splice(from, 1)[0]); sel = to; }); }
function remember(items) { for (const i of items) if (i.kind === 'video' && !S.media.some(m => m.path === i.path)) S.media.push({ ...i }); }
async function loadFolder(folder) {
  const r = await busy('Looking at the videos...', () => call('load_folder', { folder })); if (!r) return;
  const [items, notes] = r;
  if (!items.length) return say('No finished videos there', 'That folder has no finished day videos. Phone clips (names that start with PXL_) are skipped.');
  change('Picked the folder ' + file(folder), () => { S.media = []; remember(items); S.items = items; sel = 0; });
  if (notes.length) await say('Please check', notes.join('\n\n'));
}
async function addVideos(paths) { const v = await busy('Looking at the videos...', () => call('read_videos', { paths })); if (!v) return; remember(v); insert(v); if (v.length < paths.length) await say('Some files were skipped', 'They could not be read as videos.'); }
async function addSongs(paths) { const v = await busy('Listening to the songs...', () => call('read_songs', { paths })); if (!v) return; change(v.length === 1 ? 'Added the song ' + file(v[0].path) : `Added ${v.length} songs`, () => S.songs.push(...v)); if (v.length < paths.length) await say('Some files were skipped', 'They could not be read as songs.'); }
async function makeBlock(top, main) {
  top = top.trim().toUpperCase(); main = main.trim().toUpperCase(); if (!main) return;
  const old = await call('find_block', { top, main }); if (old) return old;
  return busy('Drawing the title block...', async () => {
    const c = document.createElement('canvas'); c.width = 1920; c.height = 1080; const frames = [];
    for (let n = 0; n < 50; n++) { drawBlock(c, top, main, n / 49); frames.push(c.toDataURL('image/jpeg', 0.92).split(',')[1]); if (n % 8 === 0) await new Promise(r => setTimeout(r)); }
    return call('new_block', { top, main, frames });
  });
}

// ---- drawing the window
function draw() {
  drawTrack(); drawLibrary(); drawSongs(); buttons();
  if (at !== sel || !same()) { stopPlay(); show(sel); }
  clearTimeout(draw.t); draw.t = setTimeout(() => call('save_project', { project: S, label }).then(() => $('saved').textContent = 'Everything saves by itself', () => $('saved').textContent = 'Could not save the list'), 300);
}
function buttons() {
  const i = S.items[sel], n = S.items.length;
  $('undo').disabled = !back.length; $('redo').disabled = !ahead.length; $('export').disabled = $('play').disabled = $('prev').disabled = $('next').disabled = $('seek').disabled = !n;
  $('left').disabled = !i || sel === 0; $('right').disabled = !i || sel === n - 1; $('remove').disabled = !i; $('edit').disabled = i?.kind !== 'block'; $('sound').disabled = i?.kind !== 'video';
  $('sound').innerHTML = i?.sound ? icon('quiet') + '<span>Turn sound off</span>' : icon('sound') + '<span>Turn sound on</span>';
  const v = S.items.filter(x => x.kind === 'video').length; $('total').textContent = n ? `${v} video${v === 1 ? '' : 's'}, movie length ${clock(total())}` : '';
  $('folder').classList.toggle('green', !n);
}
function drawTrack() {
  const t = $('track'), x = t.scrollLeft; t.replaceChildren();
  if (!S.items.length) t.append(el('div', 'empty', 'Your movie shows up here, in order from left to right.'));
  S.items.forEach((i, n) => {
    const b = el('button', `tile ${i.kind}${n === sel ? ' sel' : ''}`, `<span class="tag"></span><span class="pic"><time>${clock(i.dur)}</time></span><span class="name"></span><i></i>`);
    b.querySelector('.tag').innerHTML = i.kind === 'block' ? icon('text') + (n + 1) : icon(i.sound ? 'sound' : 'quiet') + (n + 1); b.querySelector('.name').textContent = b.title = title(i);
    grab(b, { from: n }); picture(b.querySelector('.pic'), i.path);
    b.onclick = () => { stopPlay(); sel = n; show(n); t.querySelectorAll('.tile').forEach((e, k) => e.classList.toggle('sel', k === n)); buttons(); };
    b.ondblclick = () => i.kind === 'block' && editBlock();
    t.append(b);
  });
  t.scrollLeft = x; t.children[sel]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
// dragging: press on a picture, move, let go over the movie row
let press = null, held = null, ghost, mouse, crawl, justDropped = false;
function grab(e, what) { e.onpointerdown = d => { if (!d.button) press = { x: d.clientX, y: d.clientY, e, what }; }; }
const place = x => { const k = [...$('track').querySelectorAll('.tile')].findIndex(e => { const r = e.getBoundingClientRect(); return x < r.left + r.width / 2; }); return k < 0 ? S.items.length : k; };
const over = () => mouse.y > $('track').getBoundingClientRect().top - 40;
function mark(n) { $('track').querySelectorAll('.tile').forEach((e, k) => e.classList.toggle('before', k === n)); $('track').classList.toggle('after', n === S.items.length && n > 0); }
function letGo(drop) {
  press = null; if (!held) return; const d = held, n = drop && over() ? place(mouse.x) : -1;
  held = null; clearInterval(crawl); ghost.remove(); mark(-1); document.querySelectorAll('.drag').forEach(e => e.classList.remove('drag')); justDropped = true; setTimeout(() => justDropped = false);
  if (n >= 0) d.item ? insert([d.item], n) : move(d.from, n > d.from ? n - 1 : n);
}
addEventListener('pointermove', e => {
  if (!press) return; if (!e.buttons) return letGo(false); mouse = { x: e.clientX, y: e.clientY };
  if (!held) {
    if (Math.hypot(mouse.x - press.x, mouse.y - press.y) < 7) return;
    held = press.what; ghost = press.e.cloneNode(true); ghost.classList.add('ghost'); document.body.append(ghost); press.e.classList.add('drag');
    crawl = setInterval(() => { const t = $('track'), r = t.getBoundingClientRect(); if (!over()) return; if (mouse.x < r.left + 70) t.scrollLeft -= 16; if (mouse.x > r.right - 70) t.scrollLeft += 16; mark(place(mouse.x)); }, 30);
  }
  ghost.style.transform = `translate(${mouse.x + 10}px, ${mouse.y + 10}px)`; mark(over() ? place(mouse.x) : -1);
});
addEventListener('pointerup', () => letGo(true)); addEventListener('pointercancel', () => letGo(false));
addEventListener('click', e => { if (justDropped) { e.stopPropagation(); e.preventDefault(); } }, true);
$('track').onwheel = e => { if (!e.deltaX) { $('track').scrollLeft += e.deltaY; e.preventDefault(); } };
function card(i) {
  const used = i.kind === 'video' && S.items.some(x => x.path === i.path), c = el('button', 'card' + (used ? ' in' : ''), `<span class="add">${used ? '✓ In the movie' : '+ Add'}</span><span class="pic"><time>${clock(i.dur)}</time></span><span class="name"></span>`);
  c.querySelector('.name').textContent = c.title = title(i); grab(c, { item: i }); picture(c.querySelector('.pic'), i.path);
  c.onclick = () => used ? pick(S.items.findIndex(x => x.path === i.path)) : insert([i]);
  return c;
}
function drawLibrary() { $('videoGrid').replaceChildren(...S.media.map(card)); $('blockGrid').replaceChildren(...ready.map(card)); }
function drawSongs() {
  $('volume').value = S.volume * 100;
  $('songList').replaceChildren(...S.songs.map((s, n) => {
    const r = el('div', 'song', `<span></span><small class="dim">${clock(s.dur)}</small><button>${icon('up')}Up</button><button>${icon('down')}Down</button><button>${icon('trash')}Remove</button>`), [u, d, x] = r.querySelectorAll('button');
    r.querySelector('span').textContent = r.title = file(s.path); u.disabled = !n; d.disabled = n === S.songs.length - 1;
    const to = k => () => change('Moved', () => S.songs.splice(k, 0, S.songs.splice(n, 1)[0])); u.onclick = to(n - 1); d.onclick = to(n + 1); x.onclick = () => change('Removed the song ' + file(s.path), () => S.songs.splice(n, 1)); return r;
  }));
  $('musicRow').replaceChildren(...(S.songs.length ? S.songs : [null]).map(s => { const b = el('button', '', icon('music') + '<span></span>'); b.querySelector('span').textContent = s ? file(s.path) : 'No music yet. Add songs'; b.onclick = () => tab('music'); return b; }));
}
function tab(n) { document.querySelectorAll('nav button').forEach(b => b.setAttribute('aria-selected', b.dataset.tab === n)); document.querySelectorAll('.pane').forEach(p => p.classList.toggle('on', p.id === n)); }
function pick(n) { stopPlay(); sel = Math.max(0, Math.min(n, S.items.length - 1)); draw(); }

// ---- watching it before it is made
let shown = null;
const same = () => shown === (S.items[at] ? S.items[at].path + S.items[at].sound : '');
function show(n, from = 0) {
  at = n; const i = S.items[n]; shown = i ? i.path + i.sound : ''; const note = $('stageNote');
  if (!i) { video.removeAttribute('src'); video.load(); note.innerHTML = 'Start with the folder that has the finished day videos.<button class="green">' + icon('folder') + 'Pick the videos folder</button>'; note.querySelector('button').onclick = () => $('folder').click(); $('now').textContent = $('clock').textContent = ''; $('seek').value = 0; return; }
  note.textContent = ''; const u = T.core.convertFileSrc(i.path); if (video.getAttribute('src') !== u) video.src = u;
  video.muted = !i.sound; video.currentTime = from; $('now').textContent = `${n + 1}. ${title(i)}`; tick();
}
function tick() {
  if (!S.items[at]) return; const t = startOf(at) + Math.min(video.currentTime, S.items[at].dur), all = total(); if (document.activeElement !== $('seek') || playing) $('seek').value = 1000 * t / all; $('clock').textContent = `${clock(t)} / ${clock(all)}`;
  document.querySelectorAll('.tile i').forEach((e, k) => e.style.width = k === at ? 100 * video.currentTime / S.items[at].dur + '%' : 0);
}
function tune() { // the music, at the same place as in the finished movie
  if (!playing || !S.songs.length) return song.pause();
  const lens = S.songs.map(s => s.dur - 2), all = lens.reduce((a, b) => a + b); let t = (startOf(at) + video.currentTime) % all, k = 0; while (t >= lens[k]) t -= lens[k++];
  const u = T.core.convertFileSrc(S.songs[k].path); if (song.getAttribute('src') !== u) { song.src = u; song.currentTime = t; } else if (Math.abs(song.currentTime - t) > 1.5) song.currentTime = t;
  song.volume = S.volume * (S.items[at].sound ? 0.25 : 1); song.play().catch(() => {});
}
function face() { $('play').innerHTML = icon(playing ? 'pause' : 'play') + `<span>${playing ? 'Pause' : 'Play'}</span>`; }
function startPlay() { if (!S.items.length) return; playing = true; face(); video.play().catch(() => {}); tune(); }
function stopPlay() { playing = false; video.pause(); song.pause(); face(); }
function go(n) { if (n < 0 || n >= S.items.length) return stopPlay(); sel = n; show(n); drawTrack(); buttons(); if (playing) startPlay(); }
video.ontimeupdate = () => { tick(); if (playing) tune(); }; video.onended = () => { if (playing) go(at + 1); };
video.onerror = () => { if (S.items[at] && video.getAttribute('src')) { $('stageNote').textContent = 'This video cannot be shown here, but it will be in the finished movie.'; if (playing) setTimeout(() => playing && go(at + 1), 1500); } };
$('play').onclick = () => playing ? stopPlay() : startPlay(); $('prev').onclick = () => go(Math.max(0, at - 1)); $('next').onclick = () => go(Math.min(S.items.length - 1, at + 1));
$('seek').oninput = () => { let t = $('seek').value / 1000 * total(), n = 0; while (n < S.items.length - 1 && t >= S.items[n].dur) t -= S.items[n++].dur; if (n !== at) { sel = n; show(n, t); drawTrack(); buttons(); if (playing) video.play().catch(() => {}); } else video.currentTime = t; };

// ---- buttons
const dlg = T.dialog.open, list = r => r ? [].concat(r) : [];
document.querySelectorAll('nav button').forEach(b => b.onclick = () => tab(b.dataset.tab));
$('folder').onclick = async () => { const f = await dlg({ directory: true, title: 'Pick the folder with the finished day videos' }); if (f && (!S.items.length || await say('Start the list over?', 'This replaces the movie list with the videos in that folder, in camp order. You can undo it.', true))) loadFolder(f); };
$('addVideos').onclick = async () => { const p = list(await dlg({ multiple: true, title: 'Pick videos', filters: [{ name: 'Videos', extensions: VIDEO }] })); if (p.length) addVideos(p); };
$('addSongs').onclick = async () => { const p = list(await dlg({ multiple: true, title: 'Pick songs', filters: [{ name: 'Songs', extensions: SONG }] })); if (p.length) addSongs(p); };
$('volume').oninput = () => { S.volume = $('volume').value / 100; tune(); }; $('volume').onchange = () => { label = 'Music volume'; draw(); };
$('undo').onclick = () => step(back, ahead); $('redo').onclick = () => step(ahead, back);
$('left').onclick = () => move(sel, sel - 1); $('right').onclick = () => move(sel, sel + 1); $('remove').onclick = () => change('Removed ' + title(S.items[sel]), () => S.items.splice(sel, 1)); $('sound').onclick = () => change('Sound', () => S.items[sel].sound = !S.items[sel].sound); $('edit').onclick = editBlock;
let editing = -1;
function view() { drawBlock($('blockView'), $('top').value.trim().toUpperCase(), $('big').value.trim().toUpperCase() || 'YOUR WORDS', 1); }
function editBlock() { const i = S.items[sel]; if (i?.kind !== 'block') return; editing = sel; $('top').value = i.top; $('big').value = i.main; $('blockForm').querySelector('button').innerHTML = icon('pencil') + 'Save the change'; tab('blocks'); view(); $('big').focus(); }
$('top').oninput = $('big').oninput = view;
$('blockForm').onsubmit = async e => {
  e.preventDefault(); const n = editing, was = S.items[n], b = await makeBlock($('top').value, $('big').value); if (!b) return;
  if (n >= 0 && was && S.items[n] === was) change('Changed words to ' + title(b), () => { S.items[n] = b; sel = n; }); else insert([b]);
  editing = -1; $('top').value = $('big').value = ''; $('blockForm').querySelector('button').innerHTML = icon('plus') + 'Add to the movie'; view();
};
onkeydown = e => {
  if (e.target.matches('input:not([type=range])') || document.querySelector('dialog[open]')) return; const k = e.key.toLowerCase();
  if (e.ctrlKey && k === 'z') $('undo').click(); else if (e.ctrlKey && k === 'y') $('redo').click(); else if (k === 'delete') $('remove').click(); else if (k === ' ') $('play').click(); else return; e.preventDefault();
};

// ---- making the movie
const part = n => ['ask', 'working', 'done'].forEach(x => $(x).hidden = x !== n);
$('export').onclick = () => {
  stopPlay(); part('ask'); $('movieName').value = S.name; $('saveIn').textContent = $('saveIn').title = S.folder;
  $('exportNote').textContent = `Length ${clock(total())}. ` + (S.songs.length ? 'It also saves a copy with no music, and the music by itself, so the music can be changed later.' : 'There is no music yet. You can make it now and add music later.'); $('exportBox').showModal();
};
$('where').onclick = async () => { const f = await dlg({ directory: true, title: 'Where should the movie be saved?' }); if (f) { S.folder = f; $('saveIn').textContent = f; draw(); } };
document.querySelectorAll('.close').forEach(b => b.onclick = () => $('exportBox').close()); $('exportBox').oncancel = e => { if (!$('working').hidden) e.preventDefault(); };
let began = 0;
$('go').onclick = async () => {
  S.name = $('movieName').value.trim() || S.name; draw(); part('working'); $('bar').value = 0; $('step').textContent = 'Starting'; $('left_').textContent = ''; $('stop').disabled = false; began = Date.now();
  try { movie = await call('make_movie', { project: { items: S.items, songs: S.songs, volume: S.volume, folder: S.folder, name: S.name } }); $('doneWhere').textContent = movie; part('done'); }
  catch (e) { $('exportBox').close(); if (e !== 'stopped') await say('The movie was not made', String(e)); else await say('Stopped', 'The parts that were done are kept, so it goes faster next time.'); }
};
T.event.listen('progress', ({ payload: [text, pct] }) => { $('step').textContent = text; $('bar').value = pct; const s = (Date.now() - began) / 1000; if (pct > 4 && s > 8) $('left_').textContent = `${Math.round(pct)}% done, about ${Math.max(1, Math.round(s * (100 - pct) / pct / 60))} min left`; });
$('stop').onclick = () => { $('stop').disabled = true; $('step').textContent = 'Stopping...'; call('stop_movie'); };
$('watch').onclick = () => call('open_movie', { path: movie, folder: false }); $('show').onclick = () => call('open_movie', { path: movie, folder: true });

// ---- version history and free space
async function missing() {
  const files = [...S.items, ...S.songs].map(i => i.path), ok = await call('exists', { paths: files }), gone = files.filter((_, n) => !ok[n]);
  if (gone.length) await say('Some files are missing', 'They were moved or deleted since then:\n\n' + [...new Set(gone)].join('\n'));
}
const hour = t => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const dayName = t => { const d = new Date(t).toDateString(); return d === new Date().toDateString() ? 'Today' : d === new Date(Date.now() - 864e5).toDateString() ? 'Yesterday' : new Date(t).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' }); };
$('history').onclick = async () => {
  stopPlay(); const box = $('versions'), all = await call('versions'); let day = ''; box.replaceChildren();
  if (!all.length) box.append(el('p', 'dim', 'No versions yet. One is saved each time you change the movie.'));
  all.forEach((v, n) => {
    if (dayName(v.id) !== day) { day = dayName(v.id); const h = el('h2', ''); h.textContent = day; box.append(h); }
    const r = el('div', 'version', `<time>${hour(v.id)}</time><span><b></b><span class="dim">${v.videos} video${v.videos === 1 ? '' : 's'}, ${v.blocks} title block${v.blocks === 1 ? '' : 's'}, ${v.songs} song${v.songs === 1 ? '' : 's'}, ${clock(v.length)} long</span></span>`);
    r.querySelector('b').textContent = r.querySelector('b').title = v.label || 'Changed'; const b = el('button', '', n ? icon('undo') + 'Go back to this' : 'This is now'); b.disabled = !n; r.append(b); box.append(r);
    b.onclick = async () => { const p = await busy('Going back...', () => call('version', { id: v.id })); if (!p) return; $('historyBox').close(); change(`Went back to ${day === 'Today' ? '' : day + ', '}${hour(v.id)}`, () => { S.items = p.items; S.songs = p.songs; S.volume = p.volume; remember(p.items); sel = 0; }); missing(); };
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
document.querySelectorAll('.shut').forEach(b => b.onclick = () => b.closest('dialog').close());

(async () => {
  tab('videos'); view(); const old = await call('load_project'); if (old) Object.assign(S, old); if (!S.folder) S.folder = await call('default_folder'); draw();
  ready = await call('ready_blocks'); drawLibrary();
  missing();
})();
