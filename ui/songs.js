'use strict';
// Music on the timeline. A song has start and dur (the part that plays), full (the whole file) and gap (seconds without music before it). engine.rs (turns) counts the same way.
const LEAST = 5, opens = s => s.start || 0, ends = s => opens(s) + s.dur, whole = s => s.full || s.dur, isPart = s => s.dur < whole(s) - 0.05;
const overlap = (a, b) => a.path === b.path && Math.abs(ends(a) - opens(b)) < 0.05 ? 0 : 2; // songs blend for 2 seconds; two parts that belong together just go on
let music = []; // every piece in the order it plays: n = which song, at = when it begins, k = which piece of the songs that play in order (none for a song with its own days)

// ---- songs with their own days: from and to are the ids of the first and the last title (or 'start' and 'end'). They follow the titles when clips change.
const EDGE = 0.05; // the tiny space between two songs that do not blend
const titles = () => { const b = S.items.filter(i => i.kind === 'block'); return b.length ? b : S.items; }; // without title blocks, every clip counts
function days(s) { // [begins, ends] in the movie, or nothing when the song plays in order (also when its title was removed)
  if (!s.from) return; const l = titles(), find = id => S.items.findIndex(i => i.id === id), a = s.from === 'start' ? 0 : find(s.from), b = s.to === 'end' ? S.items.length : find(s.to); if (a < 0 || b < 0 || !S.items.length) return;
  const next = S.items.findIndex((i, n) => n > Math.max(a, b) && l.includes(i)); return [s.from === 'start' ? 0 : startOf(a), next < 0 ? total() : startOf(next)];
}
const inOrder = () => S.songs.map((s, n) => n).filter(n => !days(S.songs[n]));
function ranges() { // the days that have their own songs; songs with the same days play one after the other, and a song that begins later takes over
  const by = new Map(), out = []; S.songs.forEach((s, n) => { const d = days(s); if (d) by.set(d.join(), { a: d[0], b: d[1], songs: [...(by.get(d.join())?.songs || []), n] }); });
  for (const r of [...by.values()].sort((x, y) => x.a - y.a || x.b - y.b)) { const p = out.at(-1); r.from = r.a; if (p?.from === r.a) r.a = p.b; else for (const q of out) q.b = Math.min(q.b, r.a); out.push(r); }
  return out.filter(r => r.b - r.a >= LEAST + EDGE);
}
function fill({ a, b, songs }) { // the songs of some days start over until those days end
  const out = []; for (let k = 0, t = a; k < 5000; k++) { const n = songs[k % songs.length], s = S.songs[n], at = k ? t - overlap(S.songs[songs[(k - 1) % songs.length]], s) : a, dur = Math.min(s.dur, b - EDGE - at); if (dur < LEAST) break; out.push({ n, at, dur }); t = at + dur; } return out;
}
function lay(taken = ranges()) { // the songs that play in order, around the days that have their own; the list starts over until the movie ends
  const out = [], l = inOrder(), all = total(), until = t => taken.find(r => r.a > t - 0.001)?.a ?? Infinity, past = t => { for (const r of taken) if (t > r.a - 0.001 && t < r.b) t = r.b; return t; };
  let t = 0, stopped = true; // t = where the piece before it ends, stopped = nothing to blend with
  for (let k = 0; l.length && (k < l.length || t < all) && k < 5000; k++) {
    const n = l[k % l.length], s = S.songs[n], gap = k && !(k % l.length) ? 0 : s.gap || 0; let at = t - (gap || stopped ? 0 : overlap(S.songs[l[(k - 1) % l.length]], s)); // the first song's gap is only for the start of the movie
    at = past(at); for (let g = gap; g > 0;) { const e = until(at), go = Math.min(g, e - at); at = past(at + go); g -= go; if (go <= 0) break; } while (until(at) - at < LEAST + EDGE) at = past(until(at));
    const e = until(at), dur = Math.min(s.dur, e - EDGE - at); stopped = at + s.dur > e - EDGE - 0.001; out.push({ n, k, at, gap, dur }); t = stopped ? e : at + dur;
  }
  return out;
}
function playAll() {
  const own = ranges(); if (!own.length) return lay(own); let end = 0;
  return [...lay(own).map(m => ({ ...m, own: m.gap })), ...own.flatMap(fill)].sort((a, b) => a.at - b.at).map(m => { const gap = m.at - end; end = m.at + m.dur; return { ...m, gap: gap > 0.01 ? gap : 0 }; });
}
const forMovie = () => { if (!S.songs.some(days)) return S.songs; const l = music.filter(m => m.at < total()).map(m => { const s = S.songs[m.n]; return { path: s.path, start: opens(s), dur: m.dur, full: whole(s), gap: m.gap }; }); return l.length ? [...l, { ...l[0], gap: NEVER }] : l; }; // engine.rs only knows songs in a row
function setDays(n, from, to) { // from and to are clips, 'start' or 'end'; no from = in order again
  const id = i => typeof i === 'string' ? i : i.id ??= crypto.randomUUID().slice(0, 8); change((from ? 'Chose the days for ' : 'Back in order: ') + file(S.songs[n].path), () => { const { from: a, to: b, ...s } = S.songs[n]; S.songs[n] = from ? { ...s, from: id(from), to: id(to) } : s; });
}
function dayPicker(s, n) { // two lists in the row of a song
  const l = titles(), d = days(s), r = el('div', 'days', '<label>Plays from<select class="from"></select></label><label>through the end of<select class="to"></select></label>'), [f, t] = r.querySelectorAll('select'), spot = v => v === 'start' ? -1 : l.findIndex(i => i.id === v), a = d ? spot(s.from) : -2;
  const add = (box, v, words) => { const o = document.createElement('option'); o.value = v; o.textContent = words; box.append(o); }; add(f, '', 'In order, after the song before it'); add(f, 'start', 'The start of the movie'); l.forEach((i, k) => { add(f, k, title(i)); if (k >= a) add(t, k, title(i)); }); add(t, 'end', 'The movie');
  f.value = !d ? '' : s.from === 'start' ? 'start' : a; t.value = !d ? '' : s.to === 'end' ? 'end' : Math.max(a, spot(s.to)); t.parentElement.hidden = !d; f.disabled = !l.length;
  f.onchange = () => { const v = f.value; if (!v) return setDays(n); const from = v === 'start' ? v : l[v], k = v === 'start' ? 0 : +v; setDays(n, from, d && s.to === 'end' ? 'end' : l[Math.max(k, d ? spot(s.to) : k)]); };
  t.onchange = () => setDays(n, s.from, t.value === 'end' ? 'end' : l[t.value]); return r;
}
function whenPlays(s, n) { // what the row of a song says about it
  const d = days(s), l = music.filter(m => m.n === n && m.at < total()); if (!S.items.length) return ''; if (s.from && !d) return '. Its title is not in the movie any more, so it plays in order'; if (!l.length) return d ? '. Not used: another song plays on those days, or they are too short' : '. Not used: ' + (music.some(m => m.k === undefined) ? 'there is no time left for it' : 'the movie ends before it');
  return d ? `. Plays at ${clock(l[0].at)} to ${clock(l.at(-1).at + l.at(-1).dur)}${l.length > 1 ? `, ${l.length} times` : ''}` : '';
}

// ---- changing the songs on the timeline
const spread = () => S.songs = [...lay().map(m => ({ ...S.songs[m.n], full: whole(S.songs[m.n]), dur: m.dur, gap: m.gap })), ...S.songs.filter(days)]; // each time a song plays gets its own place in the list, so the timeline can change just that one; songs with their own days come last
function hold(k, at) { const p = lay()[k - 1], a = p ? p.at + p.dur : 0, g = at - a - ranges().reduce((x, r) => x + Math.max(0, Math.min(at, r.b) - Math.max(a, r.a)), 0); S.songs[k].gap = g > 0.2 ? g : 0; } // piece k begins at this moment, or right after the one before it
const NEVER = 36000; // a song that waits this long keeps the music from starting over
function quietEnd() { const l = inOrder(), m = lay()[l.length - 1]; if (m && m.at + m.dur < total() - 0.2) S.songs.push({ ...S.songs[l[0]], gap: NEVER }); }
function put(what, k, at, part = {}) { // move piece k or change its ends; the others stay where they are if there is room
  change(what + ' ' + file(S.songs[music[k].n].path), () => {
    k = music[k].k; spread(); const next = lay()[k + 1]?.at, [s] = S.songs.splice(k, 1); if (S.songs[k]) hold(k, next); Object.assign(s, { full: whole(s) }, part);
    const rest = lay().slice(0, inOrder().length), n = 'dur' in part ? k : rest.filter(r => r.at + r.dur / 2 < at + s.dur / 2).length; S.songs.splice(n, 0, s); hold(n, at); if (rest[n]) hold(n + 1, rest[n].at); if (!next) quietEnd();
  });
}
function silence(k) { change('Made a space without music', () => { k = music[k].k; spread(); const next = lay()[k + 1]?.at; S.songs.splice(k, 1); if (next) hold(k, next); else quietEnd(); }); }
function dragSong(b, k) { // the middle moves it, the ends make it shorter or longer
  b.onpointerdown = d => {
    if (d.button) return; d.preventDefault(); const m = music[k], s = { ...S.songs[m.n], full: whole(S.songs[m.n]), dur: m.dur }, side = d.target.closest('.end') ? 'end' : d.target.closest('.start') ? 'start' : '', t = $('track'), box = b.parentElement, sec = e => (e.clientX - box.getBoundingClientRect().left) / zoom, x = sec(d); let by = 0, on = false; b.setPointerCapture(d.pointerId);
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

// k = which piece on the timeline, t = seconds in the file, gap = seconds without music between the two halves, every = each time the song plays, and then k = which song in the list
const which = (k, every) => every || music[k].k === undefined ? [every ? k : music[k].n, true] : [music[k].k, false]; // a song with its own days always changes as a whole
function cutSong(k, t, gap = 0, a, b, every) {
  const s = S.songs[every ? k : music[k].n]; [k, every] = which(k, every); a ??= opens(s); b ??= ends(s); if (t - a < LEAST || b - t < LEAST) return tooShort();
  change((gap ? 'Paused the song ' : 'Cut the song ') + file(s.path), () => { if (!every) spread(); const s = S.songs[k]; S.songs.splice(k, 1, { ...s, full: whole(s), start: a, dur: t - a }, { ...s, full: whole(s), start: t, dur: b - t, gap }); });
}
function useSong(k, from, to, every) { if (to - from < LEAST - 0.001) return tooShort(); const p = S.songs[every ? k : music[k].n].path; [k, every] = which(k, every); change('Used a part of ' + file(p), () => { if (!every) spread(); const s = S.songs[k]; Object.assign(s, { full: whole(s), start: from, dur: to - from }); }); }
function songMenu(e, b) {
  const k = +b.dataset.n, m = music[k], s = S.songs[m.n], t = opens(s) + Math.max(0, Math.min(s.dur, (e.clientX - b.getBoundingClientRect().left) / zoom));
  if (m.k === undefined) return menu(e.clientX, e.clientY, [['music', 'Choose its days', () => { tab('music'); $('songList').children[m.n].querySelector('.from').focus(); }], ['cut', 'Choose the part to use', () => songPart(k)], ['list', 'Play it in order again', () => setDays(m.n)], null, ['trash', 'Remove the song', () => change('Removed the song ' + file(s.path), () => S.songs.splice(m.n, 1))]]);
  menu(e.clientX, e.clientY, [['cut', 'Cut the song here', () => cutSong(k, t)], ['pause', 'Pause the music here', () => cutSong(k, t, 5)], ['before', 'Remove before here', () => useSong(k, t, ends(s))], ['after', 'Remove after here', () => useSong(k, opens(s), t)], ['music', 'Choose the part to use', () => songPart(k)], null,
    ...((m.own ?? m.gap) ? [['left', 'Close the space before it', () => change('Closed the space before ' + file(s.path), () => { spread(); S.songs[m.k].gap = 0; })]] : []), ['quiet', 'No music here (leave a space)', () => silence(k)], ['trash', 'Remove the song', () => change('Removed the song ' + file(s.path), () => { spread(); S.songs.splice(m.k, 1); })]]);
}

// ---- the window for choosing the part
const tryout = new Audio(), tenth = t => Math.round(t * 10) / 10, exact = t => { t = tenth(t); return `${Math.floor(t / 60)}:${(t % 60).toFixed(1).replace(/\.0$/, '').replace(/^(\d)(?!\d)/, '0$1')}`; };
const seconds = v => { const p = v.trim().split(':').map(Number); return v.trim() && p.length < 4 && p.every(x => x >= 0) ? p.reduce((a, x) => a * 60 + x, 0) : NaN; };
let piece = null, pieceClock = 0;
function songPart(n, every) {
  const s = S.songs[every ? n : music[n]?.n]; if (!s) return; stopPlay(); piece = { n, every, a: opens(s), b: ends(s), all: whole(s) }; $('partName').textContent = $('partName').title = file(s.path);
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
