'use strict';
// Music on the timeline. A song has start and dur (the part that plays), full (the whole file) and gap (seconds without music before it). engine.rs (turns) counts the same way.
const LEAST = 5, opens = s => s.start || 0, ends = s => opens(s) + s.dur, whole = s => s.full || s.dur, isPart = s => s.dur < whole(s) - 0.05;
const overlap = (a, b) => a.path === b.path && Math.abs(ends(a) - opens(b)) < 0.05 ? 0 : 2; // songs blend for 2 seconds; two parts that belong together just go on
let music = []; // every piece in the order it plays: n = which song, at = when it begins, k = which piece of the songs that play in order (none for a song with its own days or place)

// ---- songs with their own days: from and to are the ids of the first and the last title (or 'start' and 'end'). They follow the titles when clips change.
const EDGE = 0.05; // the tiny space between two songs that do not blend
const titles = () => { const b = S.items.filter(i => i.kind === 'block'); return b.length ? b : S.items; }; // without title blocks, every clip counts
function days(s) { // [begins, ends] in the movie, or nothing when the song plays in order (also when its title was removed)
  if (!s.from) return; const l = titles(), find = id => S.items.findIndex(i => i.id === id), a = s.from === 'start' ? 0 : find(s.from), b = s.to === 'end' ? S.items.length : find(s.to); if (a < 0 || b < 0 || !S.items.length) return;
  const next = S.items.findIndex((i, n) => n > Math.max(a, b) && l.includes(i)); return [s.from === 'start' ? 0 : startOf(a), next < 0 ? total() : startOf(next)];
}
const inOrder = () => S.songs.map((s, n) => n).filter(n => !days(S.songs[n]) && !placed(S.songs[n]));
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
// ---- songs with their own place on the timeline: pin = the clip they begin at, in = seconds after that clip begins, at = the moment in the movie, for when that clip is gone. They lie over the songs in order, which go on underneath.
const SHORT = 1; // a song with its own place can be this short
const placed = s => s.pin !== undefined;
const spot = s => { const n = s.pin ? S.items.findIndex(i => i.id === s.pin) : -1; return n < 0 ? s.at : startOf(n) + s.in; };
function pinTo(s, t) { // the same song, beginning at this moment
  t = Math.max(0, Math.min(t, total() - SHORT)); const n = plan.findLastIndex(p => p.at <= t + 0.001), i = S.items[n], { from, to, gap, pin, in: _, at, ...rest } = s; if (i) i.id ??= crypto.randomUUID().slice(0, 8);
  return { ...rest, full: whole(s), pin: i ? i.id : '', in: i ? Math.max(0, t - startOf(n)) : 0, at: t };
}
const spots = () => new Map(S.songs.filter(placed).map(s => [s, spot(s)]));
function keepPlaces(was) { // after a change: a song whose clip was removed, or got shorter than where the song begins, stays at its moment
  let moved = false; S.songs.forEach((s, k) => { if (!placed(s)) return; const n = S.items.findIndex(i => i.id === s.pin); if (n >= 0 && s.in < plan[n].len || !S.items.length) return; S.songs[k] = pinTo(s, n < 0 ? was.get(s) ?? s.at : spot(s)); moved = true; }); return moved;
}
function under(m, p) { // what is left of piece m when song p lies over it
  const a = p.at, b = p.at + p.dur, e = m.at + m.dur, x = S.songs[m.n], y = S.songs[p.n]; if (e <= a - EDGE + 1e-6 || m.at >= b + EDGE - 1e-6) return [m];
  const edge = x.path === y.path && Math.abs(opens(x) + m.skip - m.at - opens(y) + p.at) < 0.01 ? 0 : EDGE, from = Math.max(m.at, b + edge); // two parts that belong together just go on
  return [{ ...m, dur: Math.min(e, a - edge) - m.at }, { ...m, at: from, skip: m.skip + from - m.at, dur: e - from }].filter(r => r.dur >= (m.pin ? SHORT : 2.5) - 1e-6);
}
function playAll() { // skip = how much of the song is hidden before this piece
  const own = ranges(); let l = [...lay(own).map(m => ({ ...m, hold: m.gap })), ...own.flatMap(fill)].map(m => ({ ...m, skip: 0 })), end = 0;
  S.songs.forEach((s, n) => { if (!placed(s)) return; const p = { n, at: spot(s), dur: s.dur, skip: 0, pin: true }; if (p.at < total()) l = [...l.flatMap(m => under(m, p)), p]; });
  return l.sort((a, b) => a.at - b.at).map(m => { const gap = m.at - end; end = Math.max(end, m.at + m.dur); return { ...m, gap: gap > 0.01 ? gap : 0 }; });
}
const inFile = m => opens(S.songs[m.n]) + m.skip; // where in its file a piece begins
function forMovie() { // engine.rs only knows songs in a row
  if (!S.songs.some(s => days(s) || placed(s))) return S.songs; let end = 0;
  const l = music.filter(m => m.at < total()).map(m => { const s = S.songs[m.n], d = m.at - end; end = m.at + m.dur; return { path: s.path, start: inFile(m), dur: m.dur, full: whole(s), gap: d > 0.01 ? d : 0, blend: d < -0.01 ? -d : 0 }; }); return l.length ? [...l, { ...l[0], gap: NEVER }] : l;
}

// ---- how loud the music is: s.vol for a whole song, s.levels for parts of it (from, to in seconds of its file), and "Music during it" of a clip
function levelAt(t) {
  const m = music.findLast(m => m.at <= t && t < m.at + m.dur), i = S.items[plan.findLastIndex(p => p.at <= t)]; if (!m) return null; const s = S.songs[m.n], f = inFile(m) + t - m.at;
  return (i ? edit(i).music : 1) * (s.vol ?? 1) * (s.levels?.findLast(l => f >= l.from && f < l.to)?.vol ?? 1);
}
function levels() { // for engine.rs: each moment where it gets louder or quieter, and by how much
  const all = new Set([0, ...plan.map(p => p.at)]), out = []; for (const m of music) { all.add(m.at); all.add(m.at + m.dur); for (const l of S.songs[m.n].levels || []) for (const f of [l.from, l.to]) { const t = m.at + f - inFile(m); if (t > m.at && t < m.at + m.dur) all.add(t); } }
  const l = [...all].filter(t => t >= 0 && t < total()).sort((a, b) => a - b); let now = 1; l.forEach((t, k) => { const v = levelAt((t + (l[k + 1] ?? total())) / 2); if (v !== null && Math.abs(v - now) > 0.001) { out.push([t || -1, v - now]); now = v; } }); return out;
}
const percent = v => Math.round(v * 100) + '%';

// ---- choosing days in the list
function setDays(n, from, to) { // from and to are clips, 'start' or 'end'; no from = in order again
  const id = i => typeof i === 'string' ? i : i.id ??= crypto.randomUUID().slice(0, 8); change((from ? 'Chose the days for ' : 'Back in order: ') + file(S.songs[n].path), () => { const { from: a, to: b, pin, in: _, at, ...s } = S.songs[n]; S.songs[n] = from ? { ...s, from: id(from), to: id(to) } : s; });
}
function dayPicker(s, n) { // two lists in the row of a song
  const l = titles(), d = days(s), r = el('div', 'days', '<label>Plays from<select class="from"></select></label><label>through the end of<select class="to"></select></label>'), [f, t] = r.querySelectorAll('select'), spot = v => v === 'start' ? -1 : l.findIndex(i => i.id === v), a = d ? spot(s.from) : -2;
  const add = (box, v, words) => { const o = document.createElement('option'); o.value = v; o.textContent = words; box.append(o); }; add(f, '', 'In order, after the song before it'); if (placed(s)) add(f, 'own', 'Its own place on the timeline'); add(f, 'start', 'The start of the movie'); l.forEach((i, k) => { add(f, k, title(i)); if (k >= a) add(t, k, title(i)); }); add(t, 'end', 'The movie');
  f.value = placed(s) ? 'own' : !d ? '' : s.from === 'start' ? 'start' : a; t.value = !d ? '' : s.to === 'end' ? 'end' : Math.max(a, spot(s.to)); t.parentElement.hidden = !d; f.disabled = !l.length;
  f.onchange = () => { const v = f.value; if (v === 'own') return; if (!v) return setDays(n); const from = v === 'start' ? v : l[v], k = v === 'start' ? 0 : +v; setDays(n, from, d && s.to === 'end' ? 'end' : l[Math.max(k, d ? spot(s.to) : k)]); };
  t.onchange = () => setDays(n, s.from, t.value === 'end' ? 'end' : l[t.value]); return r;
}
function whenPlays(s, n) { // what the row of a song says about it
  const d = days(s), l = music.filter(m => m.n === n && m.at < total()); if (!S.items.length) return ''; if (s.from && !d) return '. Its title is not in the movie any more, so it plays in order'; if (!l.length) return placed(s) ? '. Not used: another song lies over it, or the movie ends before it' : d ? '. Not used: another song plays on those days, or they are too short' : '. Not used: ' + (music.some(m => m.k === undefined) ? 'there is no time left for it' : 'the movie ends before it');
  return d || placed(s) ? `. Plays at ${clock(l[0].at)} to ${clock(l.at(-1).at + l.at(-1).dur)}${l.length > 1 ? `, ${l.length} times` : ''}` : '';
}

// ---- changing the songs on the timeline. A song that is moved or changed there gets its own place, and all the others stay where they are.
const NEVER = 36000; // a song that waits this long keeps the music from starting over
const spread = () => S.songs = [...lay().map(m => ({ ...S.songs[m.n], full: whole(S.songs[m.n]), dur: m.dur, gap: m.gap })), ...S.songs.filter(s => days(s) || placed(s))]; // each time a song plays gets its own place in the list
function hold(k, at) { const p = lay()[k - 1], a = p ? p.at + p.dur : 0, g = at - a - ranges().reduce((x, r) => x + Math.max(0, Math.min(at, r.b) - Math.max(a, r.a)), 0); S.songs[k].gap = g > 0.2 ? g : 0; } // piece k begins at this moment, or right after the one before it
function noNever() { return inOrder().every(n => S.songs[n].gap === NEVER) && (S.songs = S.songs.filter(s => s.gap !== NEVER)); } // nothing is left to start over
function quietEnd() { if (noNever()) return; const l = inOrder(), m = lay()[l.length - 1]; if (m && m.at + m.dur < total() - 0.2) S.songs.push({ ...S.songs[l[0]], gap: NEVER }); }
function loosen(k) { // piece k gets its own place where it is now; gives its number in S.songs
  const m = music[k], own = x => pinTo({ ...S.songs[x.n], start: inFile(x), dur: x.dur, full: whole(S.songs[x.n]) }, x.at), mine = own(m), rest = music.filter(x => x !== m && x.n === m.n && x.k === m.k && x.at < total()).map(own); // the same song also shows before or after a song that lies over it
  if (m.k === undefined) S.songs.splice(m.n, 1); else { spread(); const next = lay()[m.k + 1]?.at; S.songs.splice(m.k, 1); if (next < NEVER) hold(m.k, next); else quietEnd(); }
  return S.songs.push(...rest, mine) - 1;
}
function take(k) { const n = loosen(k); return S.songs.splice(n, 1); } // loosen makes a new S.songs
let chosenSong = null; // { path, at } of the song that was clicked on the timeline
const songNow = () => chosenSong ? music.findIndex(m => S.songs[m.n].path === chosenSong.path && Math.abs(m.at - chosenSong.at) < 0.3) : -1;
function choose(path, at) { chosenSong = path ? { path, at } : null; markSong(); }
function markSong() { const k = songNow(); document.querySelectorAll('.songs [data-n]').forEach(b => b.classList.toggle('sel', +b.dataset.n === k)); }
function put(what, k, at, part = {}) { // move piece k or change its ends
  const path = S.songs[music[k].n].path; change(what + ' ' + file(path), () => { const [s] = take(k); S.songs.push(pinTo({ ...s, ...part }, at)); chosenSong = { path, at: S.songs.at(-1).at }; });
}
function takeOff(k) { change('Took music off the timeline: ' + file(S.songs[music[k].n].path), () => { take(k); chosenSong = null; }); }
function placeSong(s, at) { // a song from the list
  if (!S.items.length) return say('Add videos first', 'Then drag the song under the video where it should begin.'); const n = S.songs.indexOf(s);
  change('Placed the song ' + file(s.path), () => { if (n >= 0) S.songs.splice(n, 1); S.songs.push(pinTo(s, at)); noNever(); chosenSong = { path: s.path, at: S.songs.at(-1).at }; });
}
function oneMore(k) { const m = music[k], s = structuredClone(S.songs[m.n]); change('One more time: ' + file(s.path), () => { const t = pinTo({ ...s, start: inFile(m), dur: m.dur }, m.at + m.dur); S.songs.push(t); chosenSong = { path: s.path, at: t.at }; }); }
function clipsUnder(a, b) { const l = plan.flatMap((p, n) => Math.min(b, p.at + p.len) - Math.max(a, p.at) > 0.3 ? [n] : []); return l.length ? [l[0], l.at(-1)] : [0, 0]; } // the first and the last clip of a stretch
const clipsEnd = n => n + 1 < plan.length ? startOf(n + 1) : total();
function fitSong(k) { const m = music[k], [a, b] = clipsUnder(m.at, Math.min(total(), m.at + m.dur)), at = startOf(a), start = Math.max(0, inFile(m) - m.at + at); put('Fitted to the videos:', k, at, { start, dur: Math.min(clipsEnd(b) - at, whole(S.songs[m.n]) - start) }); } // the same part of the song stays under the videos, if it goes back that far
function musicMenu(x, y) { // right click on clips: which song plays during them
  const l = [...picked].sort((a, b) => a - b), a = startOf(l[0]), b = clipsEnd(l.at(-1)), seen = new Set(), songs = S.songs.filter(s => !seen.has(s.path) && seen.add(s.path));
  menu(x, y, [...songs.slice(0, 14).map(s => ['music', file(s.path), () => { const { vol, levels, pin, in: _, at, from, to, gap, ...rest } = s, n = S.songs.length; change(`Put ${file(s.path)} under ${many(l.length, 'a clip')}`, () => { S.songs.push(pinTo({ ...rest, start: 0, full: whole(s), dur: Math.min(b - a, whole(s)) }, a)); chosenSong = { path: s.path, at: a }; }); }]), ...(songs.length ? [null] : []), ['plus', 'Add songs', () => { tab('music'); $('addSongs').click(); }]]);
}

// ---- the songs under the videos. In simple mode every clip is equally wide, so the seconds are stretched to fit.
const TILE = 164, stretch = n => clipsEnd(n) - startOf(n);
const xOf = t => { if (detailed()) return t * zoom; const n = Math.max(0, plan.findLastIndex(p => p.at <= t + 1e-6)); return 2 + TILE * (n + Math.min(1, (t - startOf(n)) / stretch(n))); };
const tOf = x => { if (detailed()) return x / zoom; const n = Math.max(0, Math.min(plan.length - 1, Math.floor((x - 2) / TILE))); return startOf(n) + ((x - 2) / TILE - n) * stretch(n); };
function snapTo(t, not) { // the beginning or end of a clip or song, or the white line, if it is close
  const l = [0, total(), ...plan.map(p => p.at), ...(detailed() ? [here()] : []), ...music.filter(m => m !== not && m.n !== not?.n).flatMap(m => [m.at, m.at + m.dur])]; let best = null; for (const e of l) if (e <= total() && Math.abs(xOf(e) - xOf(t)) < 9 && (best === null || Math.abs(e - t) < Math.abs(best - t))) best = e; return best;
}
function showSnap(t) { const l = $('snap'); if (l) { l.hidden = t === null || t === undefined; if (!l.hidden) l.style.left = xOf(t) + 'px'; } }
function songLane() {
  const lane = el('div', 'songs'), l = el('div', 'snap'); l.id = 'snap'; l.hidden = true; if (!detailed()) lane.style.width = 2 + S.items.length * TILE + 'px';
  const now = songNow(); music.forEach((m, k) => {
    if (m.gap > 0.2 && m.at - m.gap < total()) { const q = el('div', 'hush'), a = xOf(m.at - m.gap), w = xOf(Math.min(m.at, total())) - a - 2; if (w > 80) q.textContent = 'No music'; q.style.left = a + 'px'; q.style.width = w + 'px'; lane.append(q); } if (m.at >= total()) return;
    const g = S.songs[m.n], loud = [...new Set([g.vol ?? 1, ...(g.levels || []).map(l => l.vol)])], b = el('button', m.pin ? 'own' : '', icon('music') + '<span></span><i class="trim start" title="Drag to change where it begins"></i><i class="trim end" title="Drag to change where it ends"></i>'), a = xOf(m.at); b.dataset.n = k; b.classList.toggle('sel', k === now); b.querySelector('span').textContent = file(g.path) + (loud.length > 1 || loud[0] !== 1 ? ' · ' + loud.map(percent).join(', ') : '');
    b.title = `${file(g.path)}, plays from ${clock(m.at)} to ${clock(Math.min(total(), m.at + m.dur))}. Drag it to move it, drag its ends to change its length, double-click to edit it.`; b.style.left = a + 'px'; b.style.width = Math.max(6, xOf(Math.min(m.at + m.dur, total())) - a - 2) + 'px';
    b.onclick = () => choose(g.path, m.at); b.ondblclick = () => editSong(k); dragSong(b, k); lane.append(b);
  });
  if (!S.songs.length && S.items.length) { const b = el('button', 'none', icon('music') + '<span>No music yet. Add songs, or drag them here</span>'); b.onclick = () => tab('music'); lane.append(b); }
  lane.append(l); return lane;
}
function dragSong(b, k) { // the middle moves it, the ends make it shorter or longer
  b.onpointerdown = d => {
    if (d.button) return; d.preventDefault(); const m = music[k], g = S.songs[m.n], side = d.target.closest('.end') ? 'end' : d.target.closest('.start') ? 'start' : '', t = $('track'), box = b.parentElement, px = e => e.clientX - box.getBoundingClientRect().left, x = px(d), f = inFile(m), stop = Math.min(m.at + m.dur, total()); let to = null, last = null, creep = 0; b.setPointerCapture(d.pointerId);
    const go = () => {
      const by = px(last) - x; let near;
      if (side === 'end') { to = tOf(xOf(stop) + by); near = snapTo(to, m); to = Math.max(m.at + SHORT, Math.min(m.at + whole(g) - f, total(), near ?? to)); }
      else if (side) { to = tOf(xOf(m.at) + by); near = snapTo(to, m); to = Math.min(stop - SHORT, Math.max(0, m.at - f, near ?? to)); }
      else { to = tOf(xOf(m.at) + by); near = snapTo(to, m); if (near !== null) to = near; else if (m.at + m.dur <= total() + 0.01) { near = snapTo(to + m.dur, m); if (near !== null) to = near - m.dur; } to = Math.max(0, Math.min(total() - SHORT, to)); }
      const a = side === 'end' ? m.at : to, z = side === 'end' ? to : side ? stop : Math.min(total(), to + m.dur); b.style.left = xOf(a) + 'px'; b.style.width = Math.max(6, xOf(z) - xOf(a) - 2) + 'px'; showSnap(near !== null && Math.min(Math.abs(near - a), Math.abs(near - z)) < 0.02 ? near : null); b.querySelector('span').textContent = side ? `${clock(z - a)} long` : `Begins at ${clock(a)}`;
    };
    b.onpointermove = e => {
      if (!last && Math.abs(e.clientX - d.clientX) < 5) return; if (!last) { stopPlay(); b.classList.add('drag'); creep = setInterval(() => { const r = t.getBoundingClientRect(), s = t.scrollLeft; if (last.clientX < r.left + 40) t.scrollLeft -= 12; else if (last.clientX > r.right - 40) t.scrollLeft += 12; if (t.scrollLeft !== s) go(); }, 30); } last = e; go();
    };
    b.onpointerup = b.onpointercancel = e => {
      clearInterval(creep); b.onpointermove = b.onpointerup = b.onpointercancel = null; if (!last) return; showSnap(null); justDropped = true; setTimeout(() => justDropped = false); if (e.type === 'pointercancel') return draw();
      if (!side) put('Moved the song', k, to); else if (side === 'end') put('Changed the length of', k, m.at, { dur: to - m.at }); else put('Changed the length of', k, to, { start: f + to - m.at, dur: m.at + m.dur - to });
    };
  };
}
const songTime = s => isPart(s) ? `${clock(opens(s))} to ${clock(ends(s))}, ${clock(s.dur)} long` : clock(s.dur);
const tooShort = least => say('That part is too short', `A piece of music has to be at least ${least === 1 ? 'one second' : least + ' seconds'} long here.`);

function cutSong(k, t, gap = 0) { // t = seconds in the file, gap = seconds without music between the two halves
  const m = music[k], a = inFile(m), b = a + m.dur; if (t - a < SHORT || b - t < SHORT) return tooShort(SHORT);
  change((gap ? 'Paused the song ' : 'Cut the song ') + file(S.songs[m.n].path), () => { const [s] = take(k), from = opens(s), at = spot(s), end = ends(s); S.songs.push(pinTo({ ...s, dur: t - from }, at), pinTo({ ...s, start: t, dur: end - t }, at + t - from + gap)); });
}
// a song in the list, each time it plays
function cutListed(n, t, a, b) { if (t - a < LEAST || b - t < LEAST) return tooShort(LEAST); change('Cut the song ' + file(S.songs[n].path), () => { const s = S.songs[n]; S.songs.splice(n, 1, { ...s, full: whole(s), start: a, dur: t - a }, { ...s, full: whole(s), start: t, dur: b - t, gap: 0 }); }); }
function useListed(n, from, to) { if (to - from < LEAST - 0.001) return tooShort(LEAST); change('Used a part of ' + file(S.songs[n].path), () => { const s = S.songs[n]; Object.assign(s, { full: whole(s), start: from, dur: to - from }); }); }
function songMenu(e, b) {
  const k = +b.dataset.n, m = music[k], s = S.songs[m.n], now = Math.max(m.at, Math.min(m.at + m.dur, tOf(e.clientX - b.parentElement.getBoundingClientRect().left))), t = inFile(m) + now - m.at, end = inFile(m) + m.dur; choose(s.path, m.at);
  menu(e.clientX, e.clientY, [['music', 'Edit it with the videos', () => editSong(k)], ['fit', 'Fit it to the videos above', () => fitSong(k)], ['sound', 'Louder or quieter here', () => editSong(k, now)], null, ['cut', 'Cut the song here', () => cutSong(k, t)], ['pause', 'Pause the music here', () => cutSong(k, t, 5)], ['before', 'Remove before here', () => t < end - SHORT ? put('Used a part of', k, now, { start: t, dur: end - t }) : tooShort(SHORT)], ['after', 'Remove after here', () => t - inFile(m) >= SHORT ? put('Used a part of', k, m.at, { dur: t - inFile(m) }) : tooShort(SHORT)], null,
    ...(m.gap > 0.2 ? [['left', 'Close the space before it', () => put('Closed the space before', k, m.at - m.gap)]] : []), ['plus', 'Play it one more time after this', () => oneMore(k)], ...(m.pin || m.k === undefined ? [['list', 'Play it in order again', () => change('Back in order: ' + file(s.path), () => { const { pin, in: _, at, from, to, ...rest } = s; S.songs[m.n] = rest; })]] : []), null, ['trash', 'Take it off the timeline', () => takeOff(k), false, 'Delete']]);
}

// ---- the window for choosing the part
const tryout = new Audio(), tenth = t => Math.round(t * 10) / 10, exact = t => { t = tenth(t); return `${Math.floor(t / 60)}:${(t % 60).toFixed(1).replace(/\.0$/, '').replace(/^(\d)(?!\d)/, '0$1')}`; };
const seconds = v => { const p = v.trim().split(':').map(Number); return v.trim() && p.length < 4 && p.every(x => x >= 0) ? p.reduce((a, x) => a * 60 + x, 0) : NaN; };
let piece = null, pieceClock = 0;
function songPart(n) {
  const s = S.songs[n]; if (!s) return; stopPlay(); piece = { n, a: opens(s), b: ends(s), all: whole(s) }; $('partName').textContent = $('partName').title = file(s.path);
  $('partWave').style.backgroundImage = ''; const mine = piece; call('wave', { path: s.path }).then(p => { if (piece === mine) $('partWave').style.backgroundImage = `url("${T.core.convertFileSrc(p)}")`; }, () => {});
  tryout.src = T.core.convertFileSrc(s.path); tryout.volume = Math.min(1, S.volume * (s.vol ?? 1)); tryout.currentTime = piece.a; $('partBox').showModal(); drawPart();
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
$('partCut').onclick = () => { const { n, a, b } = piece, t = tenth(tryout.currentTime); if (t - a < LEAST || b - t < LEAST) return say('Move the line first', `Click in the song where you want to cut it. Both pieces have to be at least ${LEAST} seconds long.`); $('partBox').close(); cutListed(n, t, a, b); };
$('partForm').onsubmit = e => { e.preventDefault(); const { n, a, b } = piece; $('partBox').close(); useListed(n, a, b); };
$('partBox').onclose = () => { hush(); piece = null; tryout.removeAttribute('src'); };
