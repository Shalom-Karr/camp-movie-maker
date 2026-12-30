'use strict';
// Editing one song against the videos it plays under. The real preview stays visible above it. The song in S.songs changes right away, so Play sounds right; Cancel puts back what was there.
let tuning = null; // { d = the song, was = the movie before, first = the song when the window opened, a, b = the stretch of the movie you see, part = the chosen louder or quieter part }
const copyOf = () => JSON.parse(copy()), HALF = 0.5; // the shortest louder or quieter part
function bringBack({ items, songs }) { S.songs = songs; S.items.forEach((i, n) => { if (items[n].id) i.id = items[n].id; else delete i.id; }); measure(); }
function editSong(k, here_) { // here_ = make a louder or quieter part at this moment
  const m = music[k]; if (!m) return; stopPlay(); $('menu').hidden = true; const was = copyOf(), n = loosen(k), d = S.songs[n]; measure(); tuning = { d, was, first: JSON.stringify(d), part: -1 };
  $('tuneName').textContent = $('tuneName').title = file(d.path); $('tuneSong').style.backgroundImage = ''; const mine = tuning; call('wave', { path: d.path }).then(p => { if (tuning === mine) $('tuneSong').style.backgroundImage = `url("${T.core.convertFileSrc(p)}")`; }, () => {});
  $('tuneBox').showModal(); document.body.classList.add('tuning'); $('timeline').style.height = $('tuneBox').offsetHeight + 8 + 'px'; look(); seekTo(here_ ?? spot(d)); if (here_ !== undefined) addLevel(); $('tunePlay').focus();
}
const tuneX = t => 100 * (t - tuning.a) / (tuning.b - tuning.a), tuneT = e => { const r = $('tuneView').getBoundingClientRect(); return tuning.a + (e.clientX - r.left) / r.width * (tuning.b - tuning.a); };
function look() { // the videos above the song, and a bit of what comes before and after
  const { d } = tuning, [x, y] = clipsUnder(spot(d), Math.min(total(), spot(d) + d.dur)), a = startOf(x), b = clipsEnd(y), more = (b - a) * 0.15; tuning.a = Math.max(0, a - more); tuning.b = Math.min(total(), b + more);
  $('tuneClips').replaceChildren(...S.items.flatMap((i, n) => { const from = startOf(n), to = clipsEnd(n); if (to <= tuning.a || from >= tuning.b) return []; const e = el('div', 'clip' + (n >= x && n <= y ? '' : ' far'), '<span></span>'); e.style.left = tuneX(from) + '%'; e.style.width = tuneX(to) - tuneX(from) + '%'; e.querySelector('span').textContent = e.title = title(i); picture(e, i); return [e]; })); drawTune();
}
function drawTune() {
  const { d, part } = tuning, at = spot(d), end = at + d.dur, w = 100 / (tuning.b - tuning.a), s = $('tuneSong').style; s.left = tuneX(at - opens(d)) + '%'; s.width = whole(d) * w + '%';
  $('tuneOff1').style.width = Math.max(0, tuneX(at)) + '%'; $('tuneOff2').style.left = tuneX(end) + '%'; $('tuneA').style.left = tuneX(at) + '%'; $('tuneB').style.left = tuneX(Math.min(end, total())) + '%';
  $('tuneSays').textContent = `In the movie: ${exact(at)} to ${exact(Math.min(end, total()))}, ${clock(Math.min(end, total()) - at)} long`; for (const [id, t] of [['tuneFrom', opens(d)], ['tuneTo', ends(d)]]) if (document.activeElement !== $(id)) $(id).value = exact(t);
  $('tuneParts').replaceChildren(...(d.levels || []).map((l, k) => { const b = el('div', 'level' + (k === part ? ' sel' : ''), '<i class="a"></i><span></span><i class="b"></i>'), a = at + Math.max(l.from, opens(d)) - opens(d), z = at + Math.min(l.to, ends(d)) - opens(d); b.dataset.k = k; b.hidden = z <= a; b.style.left = tuneX(a) + '%'; b.style.width = (z - a) * w + '%'; b.querySelector('span').textContent = percent(l.vol); b.title = 'This part is louder or quieter. Drag it or its edges.'; return b; }));
  const l = d.levels?.[part], v = Math.round((l ? l.vol : d.vol ?? 1) * 100); $('tuneVolFor').textContent = l ? `Volume of the chosen ${short(Math.round((l.to - l.from) * 10) / 10)} seconds` : 'Volume of this song'; $('tuneVol').value = v; $('tuneVol_').textContent = v + '%'; $('tuneLess').hidden = !l; tuneLine();
}
function tuneLine() { if (!tuning) return; const t = here(); $('tuneLine').style.left = tuneX(t) + '%'; $('tunePlay').innerHTML = icon(playing ? 'pause' : 'play') + (playing ? 'Pause' : 'Play'); if (playing && t > Math.min(total(), spot(tuning.d) + tuning.d.dur) + 0.7) stopPlay(); }
function setTune({ at, start, dur }) { const { d } = tuning, p = pinTo({ ...d, start: start ?? opens(d), dur: dur ?? d.dur }, at ?? spot(d)); Object.assign(d, p); measure(); drawTune(); }
function moveEdge(side, t) { // where the song begins or ends in the movie; the song itself stays where it is under the videos
  const { d } = tuning, at = spot(d), end = at + d.dur; if (side === 'a') { t = Math.max(0, at - opens(d), Math.min(Math.min(end, total()) - SHORT, t)); setTune({ at: t, start: opens(d) + t - at, dur: end - t }); } else setTune({ dur: Math.max(SHORT, Math.min(whole(d) - opens(d), total() - at, t - at)) });
}
function edgeNear(t) { const near = [0, total(), here(), ...plan.map(p => p.at)].filter(e => Math.abs(e - t) / (tuning.b - tuning.a) * $('tuneView').clientWidth < 8).sort((a, b) => Math.abs(a - t) - Math.abs(b - t))[0]; return near ?? t; }
$('tuneView').onpointerdown = e => {
  if (e.button || !tuning) return; e.preventDefault(); const { d } = tuning, x = tuneT(e), start = opens(d), box = e.target.closest('.level'), side = e.target.closest('#tuneA') ? 'a' : e.target.closest('#tuneB') ? 'b' : '', edge = e.target.closest('.level .a') ? 'from' : e.target.closest('.level .b') ? 'to' : '', l = box && d.levels[box.dataset.k], old = l && { ...l }, slide_ = !l && !side && e.target.closest('#tuneWave'), v = $('tuneView'); let moved = false;
  v.setPointerCapture(e.pointerId); document.activeElement.blur(); if (l) { tuning.part = +box.dataset.k; drawTune(); }
  v.onpointermove = m => {
    const by = tuneT(m) - x; if (!moved && Math.abs(m.clientX - e.clientX) < 4) return; if (!moved) { moved = true; stopPlay(); }
    if (side) moveEdge(side, edgeNear(tuneT(m)));
    else if (l) { const lo = opens(d), hi = ends(d); if (edge === 'from') l.from = Math.max(lo, Math.min(old.to - HALF, old.from + by)); else if (edge) l.to = Math.min(hi, Math.max(old.from + HALF, old.to + by)); else { const go = Math.max(lo - old.from, Math.min(hi - old.to, by)); l.from = old.from + go; l.to = old.to + go; } measure(); drawTune(); }
    else if (slide_) setTune({ start: Math.max(0, Math.min(whole(d) - d.dur, start - by)) }); else seekTo(tuneT(m));
  };
  v.onpointerup = v.onpointercancel = m => { v.onpointermove = v.onpointerup = v.onpointercancel = null; if (!moved && !l && !side) { tuning.part = -1; drawTune(); seekTo(tuneT(m)); } if (moved && side) { look(); seekTo(side === 'a' ? spot(d) : Math.max(spot(d), spot(d) + d.dur - 3)); } else if (moved && slide_) seekTo(spot(d)); };
};
$('tunePlay').onclick = () => { if (playing) return stopPlay(); const at = spot(tuning.d), t = here(); if (t < at - 0.05 || t > Math.min(total(), at + tuning.d.dur) - 0.1) seekTo(at); startPlay(); };
$('tuneStart').onclick = () => { moveEdge('a', here()); look(); }; $('tuneEnd').onclick = () => { moveEdge('b', here()); look(); };
$('tuneFit').onclick = () => { const { d } = tuning, at = spot(d), [x, y] = clipsUnder(at, Math.min(total(), at + d.dur)), a = startOf(x), start = Math.max(0, opens(d) - at + a); setTune({ at: a, start, dur: Math.min(clipsEnd(y) - a, whole(d) - start) }); look(); };
$('tuneFrom').onchange = () => { const t = seconds($('tuneFrom').value), { d } = tuning; $('tuneFrom').blur(); if (t >= 0) { const start = Math.min(tenth(t), whole(d) - SHORT); setTune({ start, dur: Math.min(d.dur, whole(d) - start) }); look(); } else drawTune(); };
$('tuneTo').onchange = () => { const t = seconds($('tuneTo').value), { d } = tuning; $('tuneTo').blur(); if (t >= 0) { moveEdge('b', spot(d) + t - opens(d)); look(); } else drawTune(); };
function addLevel() { const { d } = tuning, f = Math.max(opens(d), Math.min(ends(d) - Math.min(4, d.dur), opens(d) + here() - spot(d))); (d.levels ??= []).push({ from: f, to: Math.min(ends(d), f + 4), vol: 0.3 }); tuning.part = d.levels.length - 1; measure(); drawTune(); }
$('tuneMore').onclick = addLevel; $('tuneLess').onclick = () => { const { d } = tuning; d.levels.splice(tuning.part, 1); if (!d.levels.length) delete d.levels; tuning.part = -1; measure(); drawTune(); };
$('tuneVol').oninput = () => { const { d, part } = tuning, v = $('tuneVol').value / 100; if (d.levels?.[part]) d.levels[part].vol = v; else if (v === 1) delete d.vol; else d.vol = v; drawTune(); };
$('tuneForm').onsubmit = e => { e.preventDefault(); tuning.keep = true; $('tuneBox').close(); endTune(); };
$('tuneBox').onclose = endTune; // Cancel and Esc
function endTune() {
  if (!tuning) return; const { d, was, first, keep } = tuning, t = here(); stopPlay(); tuning = null; document.body.classList.remove('tuning'); $('timeline').style.height = ''; const now = copyOf(), path = d.path, at = spot(d); bringBack(was);
  if (keep && JSON.stringify(d) !== first) change('Edited the song ' + file(path), () => { bringBack(now); chosenSong = { path, at }; }, () => seekTo(t)); else draw();
}
