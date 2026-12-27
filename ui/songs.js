'use strict';
// Using only a part of a song. A song has start and dur (the part that plays) and full (the whole file). engine.rs (overlap, make) counts the same way.
const LEAST = 5, opens = s => s.start || 0, ends = s => opens(s) + s.dur, whole = s => s.full || s.dur, isPart = s => s.dur < whole(s) - 0.05;
const overlap = (a, b) => a.path === b.path && Math.abs(ends(a) - opens(b)) < 0.05 ? 0 : 2; // songs blend for 2 seconds; two parts that belong together just go on
const slot = n => S.songs[n].dur - overlap(S.songs[n], S.songs[(n + 1) % S.songs.length]); // how long until the next song begins
const songTime = s => isPart(s) ? `${clock(opens(s))} to ${clock(ends(s))}, ${clock(s.dur)} long` : clock(s.dur);
const tooShort = () => say('That part is too short', `A piece of music has to be at least ${LEAST} seconds long.`);

function cutSong(n, t) { // t = seconds in the file
  const s = S.songs[n]; if (t - opens(s) < LEAST || ends(s) - t < LEAST) return tooShort();
  change('Cut the song ' + file(s.path), () => S.songs.splice(n, 1, { ...s, full: whole(s), dur: t - opens(s) }, { ...s, full: whole(s), start: t, dur: ends(s) - t }));
}
function useSong(n, from, to) { const s = S.songs[n]; if (to - from < LEAST - 0.001) return tooShort(); change('Used a part of ' + file(s.path), () => Object.assign(s, { full: whole(s), start: from, dur: to - from })); }
const removeSong = n => change('Removed the song ' + file(S.songs[n].path), () => S.songs.splice(n, 1));
function songMenu(e, b) {
  const n = +b.dataset.n, s = S.songs[n], t = opens(s) + Math.max(0, Math.min(s.dur, (e.clientX - b.getBoundingClientRect().left) / zoom));
  menu(e.clientX, e.clientY, [['cut', 'Cut the song here', () => cutSong(n, t)], ['before', 'Remove before here', () => useSong(n, t, ends(s))], ['after', 'Remove after here', () => useSong(n, opens(s), t)], ['music', 'Choose the part to use', () => songPart(n)], null, ['trash', 'Remove the song', () => removeSong(n)]]);
}

// ---- the window for choosing the part
const tryout = new Audio(), tenth = t => Math.round(t * 10) / 10, exact = t => { t = tenth(t); return `${Math.floor(t / 60)}:${(t % 60).toFixed(1).replace(/\.0$/, '').replace(/^(\d)(?!\d)/, '0$1')}`; };
const seconds = v => { const p = v.trim().split(':').map(Number); return v.trim() && p.length < 4 && p.every(x => x >= 0) ? p.reduce((a, x) => a * 60 + x, 0) : NaN; };
let piece = null, pieceClock = 0;
function songPart(n) {
  const s = S.songs[n]; if (!s) return; stopPlay(); piece = { n, a: opens(s), b: ends(s), all: whole(s) }; $('partName').textContent = $('partName').title = file(s.path);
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
$('partCut').onclick = () => { const { n, a, b } = piece, t = tenth(tryout.currentTime); if (t - a < LEAST || b - t < LEAST) return say('Move the line first', `Click in the song where you want to cut it. Both pieces have to be at least ${LEAST} seconds long.`); $('partBox').close(); const s = S.songs[n], half = { ...s, full: whole(s) }; change('Cut the song ' + file(s.path), () => S.songs.splice(n, 1, { ...half, start: a, dur: t - a }, { ...half, start: t, dur: b - t })); };
$('partForm').onsubmit = e => { e.preventDefault(); const { n, a, b } = piece; $('partBox').close(); useSong(n, a, b); };
$('partBox').onclose = () => { hush(); piece = null; tryout.removeAttribute('src'); };
