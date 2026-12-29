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
    const e = edit(i), b = el('button', `tile ${i.kind}${picked.has(n) ? ' sel' : ''}`, `<span class="pic"></span><span class="tick" title="Choose this one too">${picked.has(n) ? '✓' : ''}</span><span class="name"></span><span class="info">${icon(i.kind === 'block' ? 'text' : i.sound ? 'sound' : 'quiet')}${clock(i.dur)}${e.speed !== 1 ? ` · ${e.speed}x` : ''}${e.caption ? ' · Aa' : ''}${e.bits.length ? ' · ★' : ''}${e.motion ? ' · ⤢' : ''}</span>`);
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
  music.forEach((m, k) => {
    if (m.gap > 0.2 && m.at - m.gap < total()) { const q = el('div', 'hush', m.gap * zoom > 80 ? 'No music' : ''); q.style.left = (m.at - m.gap) * zoom + 'px'; q.style.width = (Math.min(m.at, total()) - m.at + m.gap) * zoom - 2 + 'px'; under.append(q); } if (m.at >= total()) return;
    const g = S.songs[m.n], b = el('button', '', icon('music') + '<span></span><i class="trim start" title="Drag to change where it begins"></i><i class="trim end" title="Drag to change where it ends"></i>'); b.dataset.n = k; b.querySelector('span').textContent = file(g.path); b.title = `${file(g.path)}, ${songTime(g)}. ${m.k === undefined ? 'It follows its days, right click to change them.' : 'Drag it to move it, right click to cut or pause it.'}`; if (m.k === undefined) { b.classList.add('fixed'); b.querySelectorAll('.trim').forEach(x => x.remove()); }
    b.style.left = m.at * zoom + 'px'; b.style.width = Math.min(m.dur, total() - m.at) * zoom - 2 + 'px'; b.onclick = () => tab('music'); b.ondblclick = () => songPart(k); if (m.k !== undefined) dragSong(b, k); under.append(b);
  });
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
$('cut').onclick = () => atLine((i, t, n) => change('Cut a clip', () => { const b = { ...i }; setEdit(b, { start: from(i, t), join: 'cut', ...(edit(i).caption?.secs ? { caption: null } : {}), ...(edit(i).bitsSecs ? { bits: [] } : {}) }); b.dur = i.dur - t; setEdit(i, {}); i.dur = t; S.items.splice(n + 1, 0, b); picked = new Set([sel = n + 1]); }, () => show(n + 1)));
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
  const c = el('button', 'card', '<span class="pic"><span class="a">1</span><span class="b">2</span></span><span class="name"></span>'), [a, b] = c.querySelectorAll('.a, .b'); c.dataset.join = kind; c.querySelector('.name').textContent = name; mix(a, b, kind, ['fadeblack', 'fadewhite', 'zoomin', 'flip', 'flipv', 'spin'].includes(kind) ? 0.3 : 0.5); if (!kind || kind === 'cut') mix(a, b, kind, 1);
  c.onpointerenter = () => { let t = -8; clearInterval(toy); toy = setInterval(() => { t = t > 38 ? -8 : t + 1; mix(a, b, kind, Math.max(0, Math.min(1, t / 25))); }, 40); }; c.onpointerleave = () => clearInterval(toy);
  c.onclick = () => joinAll({ join: kind }); return c;
}));
function joinAll(e) {
  const l = chosen().filter(i => i !== S.items[0]); if (!l.length) return say('Choose another clip', 'A transition goes between a clip and the one before it, and nothing comes before the first clip. Choose the clip it should lead into.');
  change('Transition', () => l.forEach(i => setEdit(i, e)), () => { const n = S.items.indexOf(l[0]); stopPlay(); show(n - 1, Math.max(0, plan[n - 1].len - plan[n].mix - 1)); });
}
$('joinLen').onchange = () => joinAll({ join_len: +$('joinLen').value });
function drawJoins() { const l = chosen().filter(i => i !== S.items[0]); document.querySelectorAll('#joinGrid .card').forEach(c => c.classList.toggle('now', !!l.length && l.every(i => edit(i).join === c.dataset.join))); $('joinLen').value = l.length ? edit(l[0]).join_len : 1; $('joinLen').disabled = !l.some(blends); $('joinFor').textContent = l.length === 1 ? `Click one to put it before "${title(l[0])}".` : l.length ? `Click one to put it before each of the ${l.length} chosen clips.` : 'Choose a clip at the bottom, then click the transition that leads into it.'; }

// ---- words on the picture
const FONTS = ['Impact', 'Arial', 'Arial Black', 'Segoe UI', 'Verdana', 'Trebuchet MS', 'Georgia', 'Times New Roman', 'Courier New', 'Comic Sans MS', 'Segoe Print', 'Segoe Script', 'Ink Free'];
const ROWS = ['top', 'middle', 'bottom'], SIDES = ['left', 'center', 'right'], LOOK = { font: 'Impact', size: 10, place: 'bottom center', color: '#ffffff', secs: 0, move: '' };
let everyone = false, typing = false;
$('wordFont').replaceChildren(...FONTS.map(f => { const o = new Option(f, f); o.style.fontFamily = `"${f}"`; return o; }));
$('wordPlace').replaceChildren(...ROWS.flatMap(r => SIDES.map(s => { const b = el('button', ''); b.type = 'button'; b.dataset.place = `${r} ${s}`; b.title = b.ariaLabel = `${r} ${s}`; b.onclick = () => restyle({ place: b.dataset.place }); return b; })));
const worded = () => (everyone ? S.items : chosen()).filter(i => edit(i).caption), lookNow = () => ({ ...LOOK, ...S.look, ...(worded().includes(S.items[sel]) ? S.items[sel] : worded()[0])?.edit.caption });
function restyle(e) { S.look = { ...LOOK, ...S.look, ...e }; const l = worded(); change('Look of the words', () => l.forEach(i => setEdit(i, { caption: { ...edit(i).caption, ...e } }))); }
$('wordText').onfocus = () => typing = false;
$('wordText').oninput = () => { // one undo for everything typed in one go
  const text = $('wordText').value, n = back.length, look = { ...LOOK, ...S.look }; change('Words', () => chosen().forEach(i => setEdit(i, { caption: text.trim() ? { ...look, ...edit(i).caption, text } : null }))); if (typing && back.length > n) back.pop(); typing = true;
};
$('wordFont').onchange = () => restyle({ font: $('wordFont').value }); $('wordColor').onchange = () => restyle({ color: $('wordColor').value }); $('wordSecs').onchange = () => restyle({ secs: +$('wordSecs').value });
$('wordMove').onchange = () => restyle({ move: $('wordMove').value });
$('wordSize').oninput = () => { const i = S.items[at]; if (i && worded().includes(i)) dress(video, i, { caption: { ...edit(i).caption, size: +$('wordSize').value } }); }; $('wordSize').onchange = () => restyle({ size: +$('wordSize').value });
$('wordOne').onclick = () => { everyone = false; drawPane(); }; $('wordAll').onclick = () => { everyone = true; drawPane(); };
$('wordMatch').onclick = () => { const { text, ...look } = lookNow(); S.look = look; everyone = true; restyle(look); };
$('wordOff').onclick = () => change('Took the words off', () => chosen().forEach(i => setEdit(i, { caption: null })));
function drawPane() {
  const l = chosen(), w = l.filter(i => edit(i).caption), all = S.items.filter(i => edit(i).caption).length, now = lookNow(), t = $('wordText');
  if (document.activeElement !== t || !typing) t.value = w[0]?.edit.caption.text || ''; t.disabled = !l.length; $('wordOff').disabled = !w.length; $('wordMatch').disabled = !w.length || all < 2;
  $('wordFor').textContent = !l.length ? 'Choose a clip at the bottom first.' : l.length === 1 ? `Words on "${title(l[0])}":` : `The same words on all ${l.length} chosen clips:`;
  $('wordOne').setAttribute('aria-pressed', !everyone); $('wordAll').setAttribute('aria-pressed', everyone); $('wordAll').textContent = `All words in the movie (${all})`;
  $('wordFont').value = now.font; $('wordSize').value = now.size; $('wordColor').value = now.color; $('wordSecs').value = now.secs; $('wordMove').value = now.move; document.querySelectorAll('#wordPlace button').forEach(b => b.setAttribute('aria-pressed', b.dataset.place === now.place));
}

// ---- elements
const BITS = '⭐ ❤️ 🎉 🎈 🎊 🏆 🥇 👑 👍 👏 😂 😎 🤩 😍 🔥 💦 ☀️ 🌈 ⚡ 💥 🎵 🎨 🎯 ⚽ 🏀 🏈 ⚾ 🏊 🚌 🍦 🍕 🍿 🧁 🦋 🐟 ⛺ ➡️ ⬅️ ⬆️ ⬇️ ⭕ ✅ ❗ ❓ 💬'.split(' ');
let bit = 0; // which element of the clip is chosen
const screenClip = () => detailed() && S.items[at] && picked.has(at) ? S.items[at] : chosen()[0], bitsOf = i => i ? edit(i).bits : [];
$('bitGrid').replaceChildren(...BITS.map(w => { const b = el('button', ''); b.textContent = w; b.title = 'Put this on the chosen clips'; b.onclick = () => addBit(w); return b; }));
function addBit(what) { if (!chosen().length) return; change('Elements', () => chosen().forEach(i => { const n = edit(i).bits.length; setEdit(i, { bits: [...edit(i).bits, { what, x: 0.5 + (n % 5) * 0.06, y: 0.5 + (n % 5) * 0.06, size: 25 }] }); })); bit = bitsOf(screenClip()).length - 1; drawBitPane(); }
$('bitFile').onclick = async () => { const f = await dlg({ title: 'Pick a picture, for example a logo', filters: [{ name: 'Pictures', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'] }] }); if (f) addBit(f); };
function setBit(e) { const w = bitsOf(screenClip())[bit]?.what, n = bit; if (w) change('Elements', () => chosen().forEach(i => setEdit(i, { bits: edit(i).bits.map((b, k) => k === n && b.what === w ? { ...b, ...e } : b) }))); }
$('bitSize').oninput = () => { const i = S.items[at]; if (i && i === screenClip()) dress(video, i, { bits: bitsOf(i).map((b, k) => k === bit ? { ...b, size: +$('bitSize').value } : b) }); }; $('bitSize').onchange = () => setBit({ size: +$('bitSize').value });
$('bitOff').onclick = () => { const w = bitsOf(screenClip())[bit]?.what, n = bit; if (w) change('Elements', () => chosen().forEach(i => setEdit(i, { bits: edit(i).bits.filter((b, k) => k !== n || b.what !== w) }))); };
$('bitSecs').onchange = () => each('Elements', chosen(), { bitsSecs: +$('bitSecs').value }); $('bitMove').onchange = () => each('Elements', chosen(), { bitsMove: $('bitMove').value });
function drawBitPane() {
  const i = screenClip(), l = bitsOf(i), n = chosen().length; bit = Math.max(0, Math.min(bit, l.length - 1)); $('bitFor').textContent = !n ? 'Choose a clip at the bottom first.' : `Click one to put it on ${n === 1 ? `"${title(chosen()[0])}"` : `the ${n} chosen clips`}. Then drag it on the screen.`;
  $('bitOpts').hidden = !l.length; if (!l.length) return; $('bitList').replaceChildren(...l.map((b, k) => { const e = el('button', ''); e.textContent = b.what.includes(':') ? file(b.what) : b.what; e.setAttribute('aria-pressed', k === bit); e.onclick = () => { bit = k; drawBitPane(); }; return e; }));
  $('bitSize').value = l[bit].size; $('bitSecs').value = edit(i).bitsSecs; $('bitMove').value = edit(i).bitsMove;
}
$('frame').onpointerdown = d => { // drag an element to its place
  const i = S.items[at]; if (big || !detailed() || d.button || !i || !picked.has(at)) return; const r = $('frame').getBoundingClientRect(), x = (d.clientX - r.left) / r.width, y = (d.clientY - r.top) / r.height, l = bitsOf(i);
  const n = l.findLastIndex(b => Math.abs(b.y - y) < b.size / 200 && Math.abs(b.x - x) < b.size / 200 * 9 / 16 * (pictures.get(b.what) ? pictures.get(b.what).width / pictures.get(b.what).height : 1)); if (n < 0) return;
  d.preventDefault(); stopPlay(); bit = n; tab('elements'); drawBitPane(); $('frame').setPointerCapture(d.pointerId); let to = null;
  $('frame').onpointermove = m => { to = { x: Math.max(0, Math.min(1, l[n].x + (m.clientX - d.clientX) / r.width)), y: Math.max(0, Math.min(1, l[n].y + (m.clientY - d.clientY) / r.height)) }; dress(video, i, { bits: l.map((b, k) => k === n ? { ...b, ...to } : b) }); };
  $('frame').onpointerup = $('frame').onpointercancel = () => { $('frame').onpointermove = $('frame').onpointerup = $('frame').onpointercancel = null; if (to) setBit(to); };
};

// ---- motion
const MOTIONS = [['', 'No motion'], ['in', 'Zoom in'], ['out', 'Zoom out'], ['left', 'Move left'], ['right', 'Move right'], ['up', 'Move up'], ['down', 'Move down']];
$('motionGrid').replaceChildren(...MOTIONS.map(([kind, name]) => {
  const c = el('button', 'card', '<span class="pic"><span class="scene">🏕️ 🌳 ⛺</span></span><span class="name"></span>'), a = c.querySelector('.scene'); c.dataset.motion = kind; c.querySelector('.name').textContent = name; a.style.transform = pose(kind, 0);
  c.onpointerenter = () => { let t = 0; clearInterval(toy); toy = setInterval(() => { t = (t + 1) % 60; a.style.transform = pose(kind, Math.min(1, t / 50)); }, 40); }; c.onpointerleave = () => { clearInterval(toy); a.style.transform = pose(kind, 0); };
  c.onclick = () => each('Motion', chosen(), { motion: kind }); return c;
}));
function drawMotions() { const l = chosen(); document.querySelectorAll('#motionGrid .card').forEach(c => c.classList.toggle('now', !!l.length && l.every(i => edit(i).motion === c.dataset.motion))); $('motionFor').textContent = !l.length ? 'Choose a clip at the bottom first.' : `The picture of ${l.length === 1 ? `"${title(l[0])}"` : `each of the ${l.length} chosen clips`} slowly:`; }

// ---- right click
let copied = [];
const copyClips = () => copied = chosen().map(i => JSON.stringify(i)), pasteClips = () => copied.length && change(`Pasted ${many(copied.length, 'a clip')}`, () => { const n = Math.max(...picked) + 1; S.items.splice(S.items.length ? n : 0, 0, ...copied.map(i => ({ ...JSON.parse(i), id: undefined }))); sel = S.items.length > copied.length ? n : 0; });
function menu(x, y, list) {
  const m = $('menu'); m.replaceChildren(...list.map(i => { if (!i) return el('hr', ''); const [pic, name, f, off, key] = i, b = el('button', '', icon(pic) + `<span></span><kbd>${key || ''}</kbd>`); b.role = 'menuitem'; b.querySelector('span').textContent = name; b.disabled = !!off; b.onclick = () => { m.hidden = true; f(); }; return b; }));
  m.hidden = false; m.style.left = Math.max(4, Math.min(x, innerWidth - m.offsetWidth - 6)) + 'px'; m.style.top = Math.max(4, Math.min(y, innerHeight - m.offsetHeight - 6)) + 'px'; m.querySelector('button:not(:disabled)')?.focus();
}
addEventListener('pointerdown', e => { if (!e.target.closest('#menu')) $('menu').hidden = true; }, true); addEventListener('blur', () => $('menu').hidden = true); addEventListener('resize', () => $('menu').hidden = true);
$('menu').onkeydown = e => { const l = [...$('menu').querySelectorAll('button:not(:disabled)')], n = l.indexOf(document.activeElement); if (e.key === 'Escape') $('menu').hidden = true; else if (e.key === 'ArrowDown') l[(n + 1) % l.length].focus(); else if (e.key === 'ArrowUp') l[(n - 1 + l.length) % l.length].focus(); else if (e.key !== 'Enter' && e.key !== ' ') return; else { e.stopPropagation(); return; } e.preventDefault(); e.stopPropagation(); };
addEventListener('contextmenu', e => {
  if (e.target.matches('input, textarea') || document.querySelector('dialog[open]')) return; e.preventDefault(); if (big) return; const music = e.target.closest('.songs [data-n]'); if (music) return songMenu(e, music); const tile = e.target.closest('#track .tile'), screen = e.target.closest('#stage'), n = tile ? [...document.querySelectorAll('#track .tile')].indexOf(tile) : screen ? at : -1;
  if (!S.items[n]) { if (detailed() && e.target.closest('#track') && copied.length) menu(e.clientX, e.clientY, [['plus', 'Paste', pasteClips, false, 'Ctrl+V']]); else $('menu').hidden = true; return; }
  if (!picked.has(n) || !detailed()) picked = new Set([sel = n]); else sel = n;
  if (tile) { stopPlay(); show(n, detailed() ? Math.min(plan[n].len - STEP, Math.max(0, (e.clientX - tile.getBoundingClientRect().left) / zoom)) : 0); } detailed() ? repick() : (drawTrack(), buttons());
  const l = chosen(), more = l.length > 1 ? ` (${l.length})` : '', word = $('sound').textContent, block = l.length === 1 && l[0].kind === 'block', press = id => () => $(id).click(), open = id => () => tab(id);
  const sound = ['sound', word, press('sound'), $('sound').disabled], change_ = block ? [['pencil', 'Change its words', editBlock]] : [], remove = ['trash', 'Remove' + more, press('remove'), false, 'Delete'];
  menu(e.clientX, e.clientY, detailed() ? [['cut', 'Cut here', press('cut'), false, 'S'], ['before', 'Remove before here', press('before')], ['after', 'Remove after here', press('after')], null, ['list', 'Copy' + more, copyClips, false, 'Ctrl+C'], ['plus', 'Paste after it', pasteClips, !copied.length, 'Ctrl+V'], null, sound, ...change_, ['words', 'Add words', () => { tab('words'); $('wordText').focus(); }], ['star', 'Add elements', open('elements')], ['fill', 'Motion', open('motion')], ['blend', 'Transition before it', open('joins')], ['turn', 'Turn sideways', press('turn')], ['undo', 'Back to normal', press('reset')], null, remove]
    : [['left', 'Move earlier', press('left'), !n], ['right', 'Move later', press('right'), n === S.items.length - 1], sound, ...change_, null, ['cut', 'Cut or edit it (Detailed)', () => { const k = sel; setMode('detailed'); picked = new Set([sel = k]); draw(); $('track').querySelectorAll('.tile')[k]?.scrollIntoView({ inline: 'nearest' }); }], null, remove]);
});

async function withWords(items) { // the movie maker gets each look as a picture
  const done = new Map(), out = [];
  for (const i of items) {
    const e = edit(i), layers = []; await getPictures(e.bits);
    const add = async (secs, move, what, draw) => { const key = JSON.stringify(what); if (!done.has(key)) { const p = document.createElement('canvas'); p.width = 1920; p.height = 1080; draw(p); done.set(key, await call('title_image', { png: p.toDataURL().split(',')[1] })); } layers.push({ secs, move: move || '', img: done.get(key) }); };
    if (e.bits.length) { const gone = e.bits.find(b => b.what.includes(':') && !pictures.has(b.what)); if (gone) throw `This picture is not there any more: ${gone.what}`; await add(e.bitsSecs, e.bitsMove, e.bits, p => drawBits(p, e.bits, pictures)); }
    if (e.caption) { const { secs, move, ...look } = e.caption; await add(secs, move, look, p => drawWords(p, look)); }
    out.push(layers.length ? { ...i, edit: { ...i.edit, layers } } : i);
  }
  return out;
}

// ---- simple or detailed
function setMode(m) {
  if (m) { S.mode = m; stopPlay(); } const d = detailed(); document.body.classList.toggle('detailed', d); $('simpleMode').setAttribute('aria-pressed', !d); $('detailedMode').setAttribute('aria-pressed', d);
  if (!d) { if (document.querySelector('nav .more[aria-selected=true]')) tab('videos'); sel = Math.max(0, Math.min(at, S.items.length - 1)); picked = new Set([sel]); }
}
$('simpleMode').onclick = () => { setMode('simple'); draw(); }; $('detailedMode').onclick = () => { setMode('detailed'); draw(); };
addEventListener('resize', () => detailed() && S.items.length && setZoom(zoom));
