'use strict';
// Music on the timeline. A song has start and dur (the part that plays), full (the whole file) and gap (seconds without music before it). engine.rs (turns) counts the same way.
const LEAST = 5, opens = s => s.start || 0, ends = s => opens(s) + s.dur, whole = s => s.full || s.dur, isPart = s => s.dur < whole(s) - 0.05;
const overlap = (a, b) => a.path === b.path && Math.abs(ends(a) - opens(b)) < 0.05 ? 0 : 2; // songs blend for 2 seconds; two parts that belong together just go on
let music = []; // every piece in the order it plays, the list starting over until the movie ends: n = which song, at = when it begins
function lay() {
  const out = [], l = S.songs, all = total(); let t = 0; // t = where the piece before it ends
  for (let k = 0; l.length && (k < l.length || t < all) && k < 5000; k++) { const n = k % l.length, s = l[n], gap = k && !n ? 0 : s.gap || 0, at = t + (gap || (k ? -overlap(l[(k - 1) % l.length], s) : 0)); out.push({ n, at, gap, dur: s.dur }); t = at + s.dur; } // the first song's gap is only for the start of the movie
  return out;
}
const spread = () => S.songs = lay().map(m => ({ ...S.songs[m.n], gap: m.gap })); // each time a song plays gets its own place in the list, so the timeline can change just that one
function hold(k, at) { const p = lay()[k - 1], g = at - (p ? p.at + p.dur : 0); S.songs[k].gap = g > 0.2 ? g : 0; } // piece k begins at this moment, or right after the one before it
const NEVER = 36000; // a song that waits this long keeps the music from starting over
function quietEnd() { const m = lay()[S.songs.length - 1]; if (m && m.at + m.dur < total() - 0.2) S.songs.push({ ...S.songs[0], gap: NEVER }); }
function put(what, k, at, part = {}) { // move piece k or change its ends; the others stay where they are if there is room
  change(what + ' ' + file(S.songs[music[k].n].path), () => {
    spread(); const next = lay()[k + 1]?.at, [s] = S.songs.splice(k, 1); if (S.songs[k]) hold(k, next); Object.assign(s, { full: whole(s) }, part);
    const rest = lay().slice(0, S.songs.length), n = 'dur' in part ? k : rest.filter(r => r.at + r.dur / 2 < at + s.dur / 2).length; S.songs.splice(n, 0, s); hold(n, at); if (rest[n]) hold(n + 1, rest[n].at); if (!next) quietEnd();
  });
}
function silence(k) { change('Made a space without music', () => { spread(); const next = lay()[k + 1]?.at; S.songs.splice(k, 1); if (next) hold(k, next); else quietEnd(); }); }
function dragSong(b, k) { // the middle moves it, the ends make it shorter or longer
  b.onpointerdown = d => {
    if (d.button) return; d.preventDefault(); const m = music[k], s = S.songs[m.n], side = d.target.closest('.end') ? 'end' : d.target.closest('.start') ? 'start' : '', t = $('track'), box = b.parentElement, sec = e => (e.clientX - box.getBoundingClientRect().left) / zoom, x = sec(d); let by = 0, on = false; b.setPointerCapture(d.pointerId);
    b.onpointermove = e => {
      if (!on && Math.abs(e.clientX - d.clientX) < 5) return; if (!on) { on = true; stopPlay(); b.classList.add('drag'); } const r = t.getBoundingClientRect(); if (e.clientX < r.left + 40) t.scrollLeft -= 12; else if (e.clientX > r.right - 40) t.scrollLeft += 12; by = sec(e) - x;
      if (side === 'end') by = Math.max(LEAST - s.dur, Math.min(whole(s) - ends(s), by)); else if (side) by = Math.max(-opens(s), -m.at, Math.min(s.dur - LEAST, by)); else by = Math.max(-m.at, Math.min(total() - 1 - m.at, by));
      b.style.left = (m.at + (side === 'end' ? 0 : by)) * zoom + 'px'; b.style.width = (s.dur + (side === 'end' ? by : side ? -by : 0)) * zoom - 2 + 'px'; if (side) b.querySelector('span').textContent = clock(s.dur + (side === 'end' ? by : -by));
    };
    b.onpointerup = b.onpointercancel = e => {
      b.onpointermove = b.onpointerup = b.onpointercancel = null; if (!on) return; justDropped = true; setTimeout(() => justDropped = false); if (e.type === 'pointercancel') return draw();
      if (!side) put('Moved the song', k, m.at + by); else put('Changed the length of', k, m.at + (side === 'end' ? 0 : by), side === 'end' ? { dur: s.dur + by } : { start: opens(s) + by, dur: s.dur - by });
    };
  };
}
const songTime = s => isPart(s) ? `${clock(opens(s))} to ${clock(ends(s))}, ${clock(s.dur)} long` : clock(s.dur);
const tooShort = () => say('That part is too short', `A piece of music has to be at least ${LEAST} seconds long.`);

// k = which piece on the timeline, t = seconds in the file, gap = seconds without music between the two halves, every = each time the song plays
function cutSong(k, t, gap = 0, a, b, every) {
  const s = S.songs[music[k].n]; a ??= opens(s); b ??= ends(s); if (t - a < LEAST || b - t < LEAST) return tooShort();
  change((gap ? 'Paused the song ' : 'Cut the song ') + file(s.path), () => { if (!every) spread(); const s = S.songs[k]; S.songs.splice(k, 1, { ...s, full: whole(s), start: a, dur: t - a }, { ...s, full: whole(s), start: t, dur: b - t, gap }); });
}
function useSong(k, from, to, every) { if (to - from < LEAST - 0.001) return tooShort(); change('Used a part of ' + file(S.songs[music[k].n].path), () => { if (!every) spread(); const s = S.songs[k]; Object.assign(s, { full: whole(s), start: from, dur: to - from }); }); }
function songMenu(e, b) {
  const k = +b.dataset.n, m = music[k], s = S.songs[m.n], t = opens(s) + Math.max(0, Math.min(s.dur, (e.clientX - b.getBoundingClientRect().left) / zoom));
  menu(e.clientX, e.clientY, [['cut', 'Cut the song here', () => cutSong(k, t)], ['pause', 'Pause the music here', () => cutSong(k, t, 5)], ['before', 'Remove before here', () => useSong(k, t, ends(s))], ['after', 'Remove after here', () => useSong(k, opens(s), t)], ['music', 'Choose the part to use', () => songPart(k)], null,
    ...(m.gap ? [['left', 'Close the space before it', () => change('Closed the space before ' + file(s.path), () => { spread(); S.songs[k].gap = 0; })]] : []), ['quiet', 'No music here (leave a space)', () => silence(k)], ['trash', 'Remove the song', () => change('Removed the song ' + file(s.path), () => { spread(); S.songs.splice(k, 1); })]]);
}

// ---- the window for choosing the part
const tryout = new Audio(), tenth = t => Math.round(t * 10) / 10, exact = t => { t = tenth(t); return `${Math.floor(t / 60)}:${(t % 60).toFixed(1).replace(/\.0$/, '').replace(/^(\d)(?!\d)/, '0$1')}`; };
const seconds = v => { const p = v.trim().split(':').map(Number); return v.trim() && p.length < 4 && p.every(x => x >= 0) ? p.reduce((a, x) => a * 60 + x, 0) : NaN; };
let piece = null, pieceClock = 0;
function songPart(n, every) {
  const s = S.songs[music[n]?.n]; if (!s) return; stopPlay(); piece = { n, every, a: opens(s), b: ends(s), all: whole(s) }; $('partName').textContent = $('partName').title = file(s.path);
  $('partWave').style.backgroundImage = ''; const mine = piece; call('wave', { path: s.path }).then(p => { if (piece === mine) $('partWave').style.backgroundImage = `url("${T.core.convertFileSrc(p)}")`; }, () => {});
  tryout.src = T.core.convertFileSrc(s.path); tryout.volume = S.volume; tryout.currentTime = piece.a; $('partBox').showModal(); drawPart();
}
function drawPart() {
  if (!piece) return; const { a, b, all } = piece, at = t => 100 * t / all + '%';
  $('partOff1').style.width = $('partA').style.left = at(a); $('partOff2').style.left = $('partB').style.left = at(b); if (document.activeElement !== $('partFrom')) $('partFrom').value = exact(a); if (document.activeElement !== $('partTo')) $('partTo').value = exact(b);
  $('partLong').textContent = `${clock(b - a)} of ${clock(all)}`; $('partLine').style.left = at(Math.min(all, tryout.currentTime)); $('partPlay').innerHTML = icon(tryout.paused ? 'play' : 'pause') + (tryout.paused ? 'Listen' : 'Pause'); $('partAll').disabled = b - a > all - 0.05;
}
function setPart(e) { // the part stays inside the song and long enough
  if ('a' in e) piece.a = Math.max(0, Math.min(tenth(e.a), piece.b - LEAST)); if ('b' in e) piece.b = Math.min(piece.all, Math.max(e.b > piece.all - 0.1 ? piece.all : tenth(e.b), piece.a + LEAST)); drawPart();
}
function hush() { clearInterval(pieceClock); tryout.pause(); drawPart(); }
function listen(t) { tryout.currentTime = t; tryout.play().catch(() => {}); clearInterval(pieceClock); pieceClock = setInterval(() => { if (tryout.ended || tryout.currentTime >= piece.b) { hush(); tryout.currentTime = piece.a; } drawPart(); }, 50); drawPart(); }
$('partWave').onpointerdown = d => {
  if (d.button) return; d.preventDefault(); const w = $('partWave'), r = w.getBoundingClientRect(), t = m => Math.max(0, Math.min(1, (m.clientX - r.left) / r.width)) * piece.all, side = d.target.closest('#partA') ? 'a' : d.target.closest('#partB') ? 'b' : ''; w.setPointerCapture(d.pointerId); document.activeElement.blur();
  const to = m => { if (side) setPart({ [side]: t(m) }); else { tryout.currentTime = t(m); drawPart(); } }; if (side) hush(); else to(d); w.onpointermove = to; w.onpointerup = w.onpointercancel = () => { w.onpointermove = w.onpointerup = w.onpointercancel = null; if (side) { tryout.currentTime = side === 'a' ? piece.a : Math.max(piece.a, piece.b - 3); drawPart(); } };
};
tryout.onseeked = drawPart;
$('partPlay').onclick = () => tryout.paused ? listen(tryout.currentTime >= piece.a && tryout.currentTime < piece.b - 0.1 ? tryout.currentTime : piece.a) : hush();
$('partStart').onclick = () => setPart({ a: tryout.currentTime }); $('partEnd').onclick = () => setPart({ b: tryout.currentTime }); $('partAll').onclick = () => { piece.a = 0; piece.b = piece.all; drawPart(); };
for (const [id, k] of [['partFrom', 'a'], ['partTo', 'b']]) $(id).onchange = () => { const t = seconds($(id).value); $(id).blur(); if (t >= 0) setPart({ [k]: t }); else drawPart(); };
$('partCut').onclick = () => { const { n, a, b, every } = piece, t = tenth(tryout.currentTime); if (t - a < LEAST || b - t < LEAST) return say('Move the line first', `Click in the song where you want to cut it. Both pieces have to be at least ${LEAST} seconds long.`); $('partBox').close(); cutSong(n, t, 0, a, b, every); };
$('partForm').onsubmit = e => { e.preventDefault(); const { n, a, b, every } = piece; $('partBox').close(); useSong(n, a, b, every); };
$('partBox').onclose = () => { hush(); piece = null; tryout.removeAttribute('src'); };
