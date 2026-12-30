'use strict';
// Where every clip sits in the movie, and watching it before it is made. engine.rs (pieces) counts the same way.
const PLAIN = { start: 0, full: 0, speed: 1, vol: 1, music: 1, turn: 0, fill: false, bright: 1, color: 1, join: '', join_len: 1, caption: null, motion: '', bits: [], bitsSecs: 0, bitsMove: '' };
const edit = i => ({ ...PLAIN, ...i.edit }), setEdit = (i, e) => i.edit = { ...edit(i), full: edit(i).full || i.dur, ...e };
const blends = i => i && !['', 'cut'].includes(edit(i).join), frames = i => Math.max(1, Math.round(i.dur * 25));
let plan = [], length = 0;
function measure() {
  let t = 0; plan = S.items.map((i, n) => {
    let d = n && blends(i) ? Math.min(Math.round(Math.min(3, Math.max(0.2, edit(i).join_len)) * 25), Math.floor(frames(i) / 2), Math.floor(frames(S.items[n - 1]) / 2)) : 0; if (d < 2) d = 0;
    const p = { at: (t - d) / 25, len: frames(i) / 25, mix: d / 25 }; t += frames(i) - d; return p;
  }); length = t / 25; music = playAll();
}
const total = () => length, startOf = n => plan[n]?.at ?? 0;

const layer = v => v.closest('.layer'), pictures = new Map();
let video = $('video'), spare = $('video2'), clockwork = 0, shown = 0;
const local = () => { const i = S.items[at]; return i ? Math.max(0, Math.min((video.currentTime - edit(i).start) / edit(i).speed, plan[at].len)) : 0; }, here = () => startOf(at) + local();
function dress(v, i, now = {}) { // sound, speed and looks of a clip; now = a slider being moved
  const e = { ...edit(i), ...now }; v.muted = !i.sound; v.volume = Math.min(1, e.vol); v.playbackRate = e.speed;
  v.style.filter = e.bright !== 1 || e.color !== 1 ? `saturate(${e.color}) brightness(${e.bright})` : ''; v.style.objectFit = e.fill ? 'cover' : 'contain'; v.style.setProperty('--turn', e.turn + 'deg'); v.classList.toggle('side', e.turn % 180 === 90);
  const c = layer(v).querySelector('.ink'), key = JSON.stringify(e.caption); if (c.dataset.now !== key) { c.dataset.now = key; e.caption ? drawWords(c, e.caption) : c.getContext('2d').clearRect(0, 0, c.width, c.height); }
  const b = layer(v).querySelector('.bits'), all = JSON.stringify(e.bits); if (b.dataset.now !== all) { b.dataset.now = all; drawBits(b, e.bits, pictures); getPictures(e.bits).then(is => is && b.dataset.now === all && drawBits(b, e.bits, pictures)); }
}
const drawn = new Map(), words = i => { const k = i.top + '/' + i.main; if (!drawn.has(k)) drawn.set(k, still(i.top, i.main, 1280)); return drawn.get(k); };
async function getPictures(bits) { // elements that are picture files; says whether something new arrived
  let news = false; for (const { what } of bits) if (what.includes(':') && !pictures.has(what)) { const p = new Image(); p.crossOrigin = 'anonymous'; p.src = T.core.convertFileSrc(what); try { await p.decode(); pictures.set(what, p); news = true; } catch { /* missing file: nothing to draw */ } } return news;
}
// the slow zoom or move, p from 0 to 1; Part::motion in engine.rs is the same thing
function pose(kind, p) { const z = kind === 'in' ? 1 + 0.25 * p : kind === 'out' ? 1.25 - 0.25 * p : kind ? 1.2 : 1, x = kind === 'left' ? 1 - p : kind === 'right' ? p : 0.5, y = kind === 'up' ? 1 - p : kind === 'down' ? p : 0.5; return kind ? `scale(${z}) translate(${-100 * (1 - 1 / z) * x}%, ${-100 * (1 - 1 / z) * y}%)` : ''; }
const sways = (kind, t) => kind === 'bounce' ? `translateY(${-20 / 10.8 * Math.abs(Math.sin(t * 3.8))}%)` : kind === 'sway' ? `translateX(${26 / 19.2 * Math.sin(t * 2.5)}%)` : '';
function dressUp(v, i, t) { // words, elements and motion at one moment of the clip; standing still, timed ones are simply there or not
  const e = edit(i), fade = s => !s || s >= i.dur ? 1 : t >= s ? 0 : playing ? Math.max(0, Math.min(1, t / 0.3, (s - t) / 0.3)) : 1, set = (c, s, move) => { c = layer(v).querySelector(c).style; c.opacity = fade(s); c.transform = playing ? sways(move, t) : ''; };
  set('.ink', e.caption?.secs || 0, e.caption?.move); set('.bits', e.bitsSecs, e.bitsMove); const box = layer(v).querySelector('.mover').style; box.transform = pose(e.motion, t * 25 / Math.max(1, frames(i) - 1));
  const early = !playing && i.kind === 'block' && e.start + t * e.speed < 1.52; v.style.opacity = early ? 0 : 1; box.background = early ? `center / contain no-repeat url("${words(i)}")` : ''; // standing still, a title block shows its words, which only drop in after a moment
}
function load(v, i, from = 0) {
  const u = T.core.convertFileSrc(i.path), t = edit(i).start + from * edit(i).speed; if (v.getAttribute('src') !== u) v.src = u;
  if (Math.abs(v.currentTime - t) > 0.02) v.currentTime = t; dress(v, i);
}
const alone = () => { Object.assign(layer(video).style, WHOLE, { zIndex: 1 }); layer(spare).style.visibility = 'hidden'; $('frame').style.background = '#000'; };
const left = () => plan[at].len - local(), follows = () => { const i = S.items[at], n = S.items[at + 1]; return n && !plan[at + 1].mix && n.path === i.path && edit(n).speed === edit(i).speed && Math.abs(edit(i).start + i.dur * edit(i).speed - edit(n).start) < 0.05; };
function cue() { const n = S.items[at + 1]; if (n && !follows()) { spare.pause(); load(spare, n, Math.max(0, plan[at + 1].mix - left())); } }
function paint() { // show the blend if the line is inside one
  const n = S.items[at + 1], d = n ? plan[at + 1].mix : 0, l = left(); dressUp(video, S.items[at], local()); if (d && l < d) dressUp(spare, n, d - l); if (!d || l >= d) return alone();
  const p = 1 - l / d; if (!playing) load(spare, n, d - l); else if (spare.paused) spare.play().catch(() => {});
  mix(layer(video), layer(spare), edit(n).join, p); video.volume = Math.min(1, edit(S.items[at]).vol) * (1 - p); spare.volume = Math.min(1, edit(n).vol) * p;
}
function show(n, from = 0) {
  at = n; const i = S.items[n], note = $('stageNote'); shown = i;
  if (!i) {
    for (const v of [video, spare]) if (v.getAttribute('src')) { v.removeAttribute('src'); v.load(); } alone(); note.innerHTML = `Start with the folder that has the videos.<button class="green">${icon('folder')}Pick the videos folder</button>${S.setup ? '' : `<button>${icon('list')}Use a setup file first</button>`}`;
    const b = note.querySelectorAll('button'); b[0].onclick = () => $('folder').click(); if (b[1]) b[1].onclick = () => $('setup').click(); $('now').textContent = $('clock').textContent = ''; $('seek').value = 0; return;
  }
  note.textContent = ''; load(video, i, from); $('now').textContent = `${n + 1}. ${title(i)}`; if (playing) cue(); paint(); tick();
}
function seekTo(t) { if (!S.items.length) return; t = Math.max(0, Math.min(t, total() - 0.04)); let n = plan.findIndex(p => t < p.at + p.len); if (n < 0) n = plan.length - 1; const moved = n !== at; show(n, t - plan[n].at); if (playing) startPlay(); if (moved && !detailed()) { sel = n; picked = new Set([n]); drawTrack(); buttons(); } }
function tick() {
  if (!S.items[at]) return; const t = here(), all = total(); if (document.activeElement !== $('seek') || playing) $('seek').value = 1000 * t / all; $('clock').textContent = `${clock(t)} / ${clock(all)}`;
  if (tuning) tuneLine(); if (detailed()) line(t); else document.querySelectorAll('.tile i').forEach((e, k) => e.style.width = k === at ? 100 * local() / plan[at].len + '%' : 0);
}
function tune() { // the music, at the same place as in the finished movie
  if (!playing || !S.songs.length) return song.pause();
  const h = here(), k = music.findLastIndex(m => m.at <= h), m = music[k], s = m && S.songs[m.n], stop = music[k + 1]?.gap, left = m ? m.at + m.dur - h : 0; if (left <= 0) return song.pause(); // a space without music
  const u = T.core.convertFileSrc(s.path), t = inFile(m) + h - m.at; if (song.getAttribute('src') !== u) { song.src = u; song.currentTime = t; } else if (Math.abs(song.currentTime - t) > (song.paused ? 0.1 : 1.5)) song.currentTime = t;
  song.volume = Math.min(1, S.volume * (S.items[at].sound ? 0.25 : 1) * (stop ? Math.min(1, left) : 1) * (levelAt(h) ?? 1)); song.play().catch(() => {});
}
function face() { $('play').innerHTML = icon(playing ? 'pause' : 'play') + `<span>${playing ? 'Pause' : 'Play'}</span>`; if (!playing) document.body.classList.remove('idle'); if (tuning) tuneLine(); }
function startPlay() { if (!S.items.length) return; if (at === S.items.length - 1 && left() < 0.06) show(0); playing = true; face(); cue(); video.play().catch(() => {}); clearInterval(clockwork); clockwork = setInterval(pulse, 33); if (video.error) trouble(); }
function stopPlay() { playing = false; clearInterval(clockwork); video.pause(); spare.pause(); song.pause(); face(); }
function pulse() { if (!playing) return; if (video.ended || left() <= 0.02) return next(); paint(); tick(); tune(); }
function next() {
  if (at >= S.items.length - 1) { stopPlay(); return tick(); }
  const on = follows(); at++; if (!on) { [video, spare] = [spare, video]; spare.pause(); }
  shown = S.items[at]; dress(video, shown); alone(); $('now').textContent = `${at + 1}. ${title(shown)}`; $('stageNote').textContent = ''; video.play().catch(() => {}); cue(); if (video.error) trouble();
  if (!detailed()) { sel = at; picked = new Set([at]); drawTrack(); buttons(); } tick();
}
function trouble() { const i = S.items[at]; if (!i) return; $('stageNote').textContent = 'This video cannot be shown here, but it will be in the finished movie.'; if (playing) setTimeout(() => playing && S.items[at] === i && next(), 1500); }
for (const v of [video, spare]) v.onerror = () => { if (v === video && v.getAttribute('src')) trouble(); };
function go(n) { if (n < 0 || n >= S.items.length) return; if (!detailed()) { sel = n; picked = new Set([n]); drawTrack(); buttons(); } show(n); if (playing) startPlay(); }
$('play').onclick = () => playing ? stopPlay() : startPlay(); $('prev').onclick = () => go(Math.max(0, at - (local() > 1 ? 0 : 1))); $('next').onclick = () => go(at + 1);
$('seek').oninput = () => seekTo($('seek').value / 1000 * total());

// ---- the preview on the whole screen; the buttons hide while it plays and nobody moves the mouse
let big = false, still_ = 0;
function fillScreen(on) { return T.window.getCurrentWindow().setFullscreen(on); }
async function full(on) {
  if (on === big || (on && !S.items.length)) return; big = on; document.body.classList.toggle('big', on); $('full').innerHTML = icon(on ? 'small' : 'full') + (on ? 'Leave full screen' : 'Full screen'); $('menu').hidden = true;
  if (on && !playing) startPlay(); awake(); try { await fillScreen(on); } catch { /* it still fills the program's window */ }
}
function awake() { document.body.classList.remove('idle'); clearTimeout(still_); if (big) still_ = setTimeout(() => big && playing && document.body.classList.add('idle'), 2500); }
$('full').onclick = () => full(!big); $('stage').ondblclick = e => { if (!e.target.closest('button')) full(!big); }; $('stage').addEventListener('click', () => big && $('play').click()); addEventListener('pointermove', () => big && awake());
function bigKeys(e, k) { // only watching; nothing here changes the movie
  awake(); if (k === 'escape' || k === 'f' || k === 'f11') full(false); else if (k === ' ') $('play').click(); else if (k === 'arrowleft' || k === 'arrowright') seekTo(here() + (k === 'arrowleft' ? -5 : 5)); else if (k === 'tab' || k === 'enter') return; e.preventDefault();
}
