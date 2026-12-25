'use strict';
// Detailed mode: a timeline drawn to scale, cutting, trimming, transitions and changes to one or many clips.
const chosen = () => [...picked].sort((a, b) => a - b).map(n => S.items[n]).filter(Boolean), many = (n, one) => n === 1 ? one : `${n} clips`;
let zoom = 0; // pixels for one second
const room = () => $('track').clientWidth - 24, fitted = () => room() / Math.max(1, total());
function setZoom(z, keep = here()) { const t = $('track'), x = keep * zoom - t.scrollLeft; zoom = Math.max(Math.min(fitted(), 150), Math.min(150, z)); drawTrack(); t.scrollLeft = keep * zoom - x; ruler(); }
$('zoom').oninput = () => { const lo = Math.log(Math.min(fitted(), 149)), hi = Math.log(150); setZoom(Math.exp(lo + (hi - lo) * $('zoom').value / 100)); };

function drawScale() {
  const t = $('track'), x = t.scrollLeft; t.replaceChildren(); zoom = Math.max(zoom || 12, Math.min(fitted(), 150)); if (!S.items.length) return t.append(el('div', 'empty', 'Your movie shows up here, in order from left to right.'));
  const box = el('div', 'scale'), lane = el('div', 'lane'), under = el('div', 'songs'), top = el('div', 'ruler'); top.id = 'ruler'; box.style.width = total() * zoom + 'px';
  S.items.forEach((i, n) => {
    const e = edit(i), b = el('button', `tile ${i.kind}${picked.has(n) ? ' sel' : ''}`, `<span class="pic"></span><span class="tick" title="Choose this one too">${picked.has(n) ? '✓' : ''}</span><span class="name"></span><span class="info">${icon(i.kind === 'block' ? 'text' : i.sound ? 'sound' : 'quiet')}${clock(i.dur)}${e.speed !== 1 ? ` · ${e.speed}x` : ''}</span>`);
    b.style.left = plan[n].at * zoom + 'px'; b.style.width = Math.max(3, (plan[n].len - (plan[n + 1]?.mix || 0)) * zoom - 1) + 'px'; b.querySelector('.name').textContent = b.title = title(i); picture(b.querySelector('.pic'), i); grab(b, { from: n });
    b.onclick = d => {
      if (d.target.matches('.tick') || d.ctrlKey) { picked.has(n) && picked.size > 1 ? picked.delete(n) : picked.add(n); sel = picked.has(n) ? n : [...picked][0]; }
      else if (d.shiftKey) { picked = new Set(); for (let k = Math.min(sel, n); k <= Math.max(sel, n); k++) picked.add(k); }
      else { picked = new Set([sel = n]); if (d.detail) { stopPlay(); show(n, Math.min(plan[n].len - 0.04, Math.max(0, (d.clientX - b.getBoundingClientRect().left) / zoom))); } }
      repick();
    };
    b.ondblclick = () => i.kind === 'block' && editBlock();
    for (const side of ['start', 'end']) { const h = el('span', 'trim ' + side); h.title = 'Drag to make this clip shorter or longer'; h.onpointerdown = d => trim(d, n, side, b); b.append(h); }
    lane.append(b);
    if (n) { const j = el('button', 'join' + (blends(i) ? ' on' : ''), blends(i) ? icon('blend') : ''); j.title = 'Transition: ' + JOINS.find(x => x[0] === e.join)?.[1]; j.style.left = (plan[n].at + plan[n].mix / 2) * zoom + 'px'; j.onclick = () => { picked = new Set([sel = n]); repick(); tab('joins'); }; lane.append(j); }
  });
  for (let k = 0, s = 0; S.songs.length && s < total() && k < 400; k++) { const g = S.songs[k % S.songs.length], b = el('button', '', icon('music') + '<span></span>'); b.lastChild.textContent = b.title = file(g.path); b.style.left = s * zoom + 'px'; b.style.width = Math.min(g.dur - 2, total() - s) * zoom - 2 + 'px'; b.onclick = () => tab('music'); under.append(b); s += g.dur - 2; }
  if (!S.songs.length) { const b = el('button', '', icon('music') + '<span>No music yet. Add songs</span>'); b.style.width = '210px'; b.onclick = () => tab('music'); under.append(b); }
  const l = el('div', 'line'); l.id = 'line'; box.append(top, lane, under, l); t.append(box); t.scrollLeft = x; ruler(); line(here());
  const lo = Math.log(Math.min(fitted(), 149)); $('zoom').value = 100 * (Math.log(zoom) - lo) / (Math.log(150) - lo);
  top.onpointerdown = d => { top.setPointerCapture(d.pointerId); const to = e => seekTo((e.clientX - box.getBoundingClientRect().left) / zoom); to(d); top.onpointermove = to; top.onpointerup = top.onpointercancel = () => top.onpointermove = null; };
}
function repick() { document.querySelectorAll('.tile').forEach((e, n) => { e.classList.toggle('sel', picked.has(n)); e.querySelector('.tick').textContent = picked.has(n) ? '✓' : ''; }); buttons(); }
function ruler() {
  const r = $('ruler'), t = $('track'); if (!r) return; const by = [1, 2, 5, 10, 30, 60, 120, 300, 600, 1800, 3600].find(s => s * zoom >= 70) || 7200; r.replaceChildren();
  for (let s = Math.max(0, Math.floor(t.scrollLeft / zoom / by) * by); s <= Math.min(total(), (t.scrollLeft + t.clientWidth) / zoom); s += by) { const e = el('span', ''); e.textContent = clock(s); e.style.left = s * zoom + 'px'; r.append(e); }
}
$('track').addEventListener('scroll', () => detailed() && ruler());
function line(t) {
  const l = $('line'), k = $('track'); if (!l) return; const x = t * zoom; l.style.transform = `translateX(${x}px)`;
  if (playing && !held && (x < k.scrollLeft || x > k.scrollLeft + k.clientWidth - 40)) k.scrollLeft = x - 60;
}

// ---- cutting
const STEP = 1 / 25, snap = t => Math.round(t * 25) / 25;
function atLine(f) {
  const i = S.items[at]; if (!i) return; const t = snap(local()); stopPlay();
  if (t < 2 * STEP || t > plan[at].len - 2 * STEP) return say('Move the line first', 'The white line is at the edge of a clip. Click inside the clip, at the spot you want, and try again.'); f(i, t, at);
}
const from = (i, t) => edit(i).start + t * edit(i).speed;
$('cut').onclick = () => atLine((i, t, n) => change('Cut a clip', () => { const b = { ...i }; setEdit(b, { start: from(i, t), join: 'cut' }); b.dur = i.dur - t; setEdit(i, {}); i.dur = t; S.items.splice(n + 1, 0, b); picked = new Set([sel = n + 1]); }, () => show(n + 1)));
$('before').onclick = () => atLine((i, t, n) => change('Removed the start of ' + title(i), () => { setEdit(i, { start: from(i, t) }); i.dur -= t; picked = new Set([sel = n]); }, () => show(n)));
$('after').onclick = () => atLine((i, t, n) => change('Removed the end of ' + title(i), () => { setEdit(i, {}); i.dur = t; picked = new Set([sel = n]); }, () => show(n, t - STEP)));
function trim(d, n, side, tile) {
  d.stopPropagation(); d.preventDefault(); if (d.button) return; stopPlay(); const h = d.target, i = S.items[n], e = edit(i), full = e.full || i.dur, x = d.clientX, end = e.start + i.dur * e.speed; let start = e.start, stop = end; h.setPointerCapture(d.pointerId);
  h.onpointermove = m => {
    const by = snap((m.clientX - x) / zoom) * e.speed, least = 0.2 * e.speed;
    if (side === 'start') start = Math.max(0, Math.min(end - least, e.start + by)); else stop = Math.min(full, Math.max(e.start + least, end + by));
    const len = (stop - start) / e.speed; tile.style.width = Math.max(3, (len - (plan[n + 1]?.mix || 0)) * zoom) + 'px'; if (side === 'start') tile.style.left = (plan[n].at + (start - e.start) / e.speed) * zoom + 'px'; tile.querySelector('.info').textContent = clock(len);
    at = n; const u = T.core.convertFileSrc(i.path); if (video.getAttribute('src') !== u) video.src = u; dress(video, i); alone(); video.currentTime = side === 'start' ? start : Math.max(start, stop - 0.05);
  };
  h.onpointerup = h.onpointercancel = () => { h.onpointermove = h.onpointerup = h.onpointercancel = null; justDropped = true; setTimeout(() => justDropped = false); if (start === e.start && stop === end) return; change('Made a clip shorter or longer', () => { setEdit(i, { start }); i.dur = (stop - start) / e.speed; picked = new Set([sel = n]); }, () => show(n, side === 'start' ? 0 : i.dur - STEP)); };
}

// ---- changes to the chosen clips
const videos = () => chosen().filter(i => i.kind === 'video');
$('all').onclick = () => { picked = new Set(S.items.keys()); repick(); };
const each = (what, list, e) => change(what, () => list.forEach(i => setEdit(i, e)));
function slide(id, key, what, list) { $(id).oninput = () => { $(id + '_').textContent = $(id).value + '%'; const i = S.items[at]; if (i && list().includes(i)) dress(video, i, { [key]: $(id).value / 100 }); }; $(id).onchange = () => each(what, list(), { [key]: $(id).value / 100 }); }
slide('vol', 'vol', 'Clip volume', videos); slide('bright', 'bright', 'Picture', chosen); slide('color', 'color', 'Picture', chosen);
$('speed').onchange = () => { const v = +$('speed').value; change('Speed', () => chosen().forEach(i => { const was = edit(i).speed; setEdit(i, { speed: v }); i.dur = i.dur * was / v; })); };
$('turn').onclick = () => change('Picture', () => chosen().forEach(i => setEdit(i, { turn: (edit(i).turn + 90) % 360 })));
$('fill').onclick = () => { const l = chosen(), on = !l.every(i => edit(i).fill); each('Picture', l, { fill: on }); };
$('reset').onclick = () => change('Put back to normal', () => chosen().forEach(i => { const was = edit(i).speed, { speed, vol, turn, fill, bright, color } = PLAIN; setEdit(i, { speed, vol, turn, fill, bright, color }); i.dur *= was; }));
function drawProps() {
  const l = chosen(), i = S.items[sel], e = i && edit(i), v = videos(); $('propsBox').disabled = !i;
  $('chosen').textContent = !i ? 'Nothing chosen' : l.length === 1 ? title(i) : `${l.length} clips chosen`; if (!e) return;
  for (const k of ['vol', 'bright', 'color']) { const x = Math.round((k === 'vol' && v.length ? edit(v[0]) : e)[k] * 100); if (document.activeElement !== $(k) || +$(k).value !== x) $(k).value = x; $(k + '_').textContent = x + '%'; }
  $('vol').disabled = !v.some(x => x.sound); $('volNote').textContent = !v.length ? 'Title blocks have no sound.' : $('vol').disabled ? 'The sound is off.' : 'Above 100% is louder only in the finished movie.';
  $('speed').value = e.speed; $('fill').innerHTML = icon('fill') + (l.every(x => edit(x).fill) ? 'Show the whole picture' : 'Fill the screen'); $('begins').lastChild.textContent = JOINS.find(j => j[0] === e.join)?.[1] || '';
}
$('begins').onclick = () => tab('joins');

// ---- transitions
let toy = 0;
$('joinGrid').replaceChildren(...JOINS.map(([kind, name]) => {
  const c = el('button', 'card', '<span class="pic"><span class="a">1</span><span class="b">2</span></span><span class="name"></span>'), [a, b] = c.querySelectorAll('.a, .b'); c.dataset.join = kind; c.querySelector('.name').textContent = name; mix(a, b, kind, ['fadeblack', 'fadewhite', 'zoomin'].includes(kind) ? 0.3 : 0.5); if (!kind || kind === 'cut') mix(a, b, kind, 1);
  c.onpointerenter = () => { let t = -8; clearInterval(toy); toy = setInterval(() => { t = t > 38 ? -8 : t + 1; mix(a, b, kind, Math.max(0, Math.min(1, t / 25))); }, 40); }; c.onpointerleave = () => clearInterval(toy);
  c.onclick = () => joinAll({ join: kind }); return c;
}));
function joinAll(e) {
  const l = chosen().filter(i => i !== S.items[0]); if (!l.length) return say('Choose another clip', 'A transition goes between a clip and the one before it, and nothing comes before the first clip. Choose the clip it should lead into.');
  change('Transition', () => l.forEach(i => setEdit(i, e)), () => { const n = S.items.indexOf(l[0]); stopPlay(); show(n - 1, Math.max(0, plan[n - 1].len - plan[n].mix - 1)); });
}
$('joinLen').onchange = () => joinAll({ join_len: +$('joinLen').value });
function drawJoins() { const l = chosen().filter(i => i !== S.items[0]); document.querySelectorAll('#joinGrid .card').forEach(c => c.classList.toggle('now', !!l.length && l.every(i => edit(i).join === c.dataset.join))); $('joinLen').value = l.length ? edit(l[0]).join_len : 1; $('joinLen').disabled = !l.some(blends); $('joinFor').textContent = l.length === 1 ? `Click one to put it before "${title(l[0])}".` : l.length ? `Click one to put it before each of the ${l.length} chosen clips.` : 'Choose a clip at the bottom, then click the transition that leads into it.'; }

// ---- simple or detailed
function setMode(m) {
  if (m) { S.mode = m; stopPlay(); } const d = detailed(); document.body.classList.toggle('detailed', d); $('simpleMode').setAttribute('aria-pressed', !d); $('detailedMode').setAttribute('aria-pressed', d);
  if (!d) { if (document.querySelector('nav [data-tab=joins][aria-selected=true]')) tab('videos'); sel = Math.max(0, Math.min(at, S.items.length - 1)); picked = new Set([sel]); }
}
$('simpleMode').onclick = () => { setMode('simple'); draw(); }; $('detailedMode').onclick = () => { setMode('detailed'); draw(); };
addEventListener('resize', () => detailed() && S.items.length && setZoom(zoom));

(async () => {
  tab('videos'); view(); const old = await call('load_project'); if (old) Object.assign(S, old); if (!S.folder) S.folder = await call('default_folder'); setMode(); draw();
  if (S.items.length) { await redraw(S.items); draw(); }
  missing(); document.body.dataset.ready = 1;
})();
