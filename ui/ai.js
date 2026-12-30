'use strict';
// The movie as text that an AI can change, and back again. site/public/ai.txt explains the format to the AI: change both together.
const AI_NUMBERS = [['speed', 'speed', 0.25, 8], ['volume', 'vol', 0, 2], ['music_during', 'music', 0, 2], ['brightness', 'bright', 0.2, 2], ['color', 'color', 0, 2], ['transition_seconds', 'join_len', 0.2, 3], ['elements_seconds', 'bitsSecs', 0, 3600]];
const AI_CHOICES = [['turn', 'turn', () => [0, 90, 180, 270]], ['fill_screen', 'fill', () => [true, false]], ['motion', 'motion', () => MOTIONS.map(m => m[0])], ['transition', 'join', () => JOINS.map(j => j[0])], ['elements_move', 'bitsMove', () => ['', 'bounce', 'sway']]];
const short = v => Math.round(v * 1000) / 1000, isPath = w => w.includes(':'), plainText = o => JSON.stringify(o, sorted);

function aiFiles() { // every file this movie knows, by a name without the private folders; the folder only when two files share a name
  const all = new Map(), add = (path, kind, secs) => all.set(path, { kind, secs: Math.max(secs, all.get(path)?.secs || 0) });
  for (const i of [...S.media, ...S.items]) { if (i.kind === 'video') add(i.path, 'videos', edit(i).full || i.dur); for (const b of edit(i).bits) if (isPath(b.what)) add(b.what, 'pictures', 0); }
  for (const s of S.songs) add(s.path, 'songs', whole(s));
  const tail = (p, n) => p.split(/[\\/]/).slice(-n).join('/'), paths = [...all.keys()], names = new Map();
  for (const p of paths) { let n = 1; while (n < 20 && paths.some(q => q !== p && tail(q, n).toLowerCase() === tail(p, n).toLowerCase())) n++; names.set(p, tail(p, n)); }
  return { all, names };
}
function aiItem(i, names) {
  const e = edit(i), end = e.start + i.dur * e.speed, o = i.kind === 'block' ? { title: i.main, ...(i.top ? { top: i.top } : {}) } : { video: names.get(i.path), sound: !!i.sound };
  if (i.id) o.id = i.id; if (e.start > 0.001 || end < (e.full || i.dur) - 0.001) Object.assign(o, { from: short(e.start), to: short(end) });
  for (const [k, ours] of [...AI_NUMBERS, ...AI_CHOICES]) if (e[ours] !== PLAIN[ours]) o[k] = e[ours];
  if (e.caption) { const { secs, ...c } = { ...LOOK, ...e.caption }; o.words = { ...c, seconds: secs }; }
  if (e.bits.length) o.elements = e.bits.map(({ what, ...b }) => isPath(what) ? { picture: names.get(what), ...b } : { emoji: what, ...b });
  return o;
}
const aiSong = (s, names) => ({ song: names.get(s.path), ...(isPart(s) ? { from: short(opens(s)), to: short(ends(s)) } : {}), ...(s.gap ? { silence_before: short(s.gap) } : {}), ...(days(s) ? { from_title: s.from, through_title: s.to } : {}), ...(placed(s) ? { begins_in: s.pin, seconds_in: short(s.in) } : {}), ...(s.vol !== undefined ? { volume: s.vol } : {}), ...(s.levels?.length ? { volume_parts: s.levels.map(l => ({ from: short(l.from), to: short(l.to), volume: l.vol })) } : {}) });
async function forAI() {
  const { all, names } = aiFiles(), files = { videos: {}, songs: {}, pictures: {} }; for (const [p, { kind, secs }] of all) files[kind][names.get(p)] = short(secs);
  const rows = l => l.length ? `[\n${l.map(x => '      ' + JSON.stringify(x)).join(',\n')}\n    ]` : '[]', s = JSON.stringify, songs = S.songs.filter(x => x.gap !== NEVER);
  return `{\n  "camp_movie": 1,\n  "guide": "https://video-tool.shalomkarr.com/ai.txt",\n  "how_to_edit": [\n${(await call('ai_guide')).trim().split(/\r?\n/).map(l => '    ' + s(l)).join(',\n')}\n  ],\n  "files": ${s({ ...files, pictures: Object.keys(files.pictures) })},\n  "movie": {\n    "name": ${s(S.name)},\n    "length": ${s(clock(total()))},\n    "items": ${rows(S.items.map((i, n) => ({ at: clock(startOf(n)), ...aiItem(i, names) })))},\n    "songs": ${rows(songs.map(x => aiSong(x, names)))},\n    "music_volume": ${S.volume},\n    "after_last_song": ${s(songs.length < S.songs.length ? 'silence' : 'repeat')}\n  }\n}\n`;
}

function fromAI(text) { // { items, songs, volume } or { wrong: [what to fix] }; title blocks get their path later
  let d; try { d = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)); } catch (e) { return { wrong: [`The answer is not complete, correct JSON: ${e.message}`] }; }
  const m = d?.movie || d, wrong = [], { all, names } = aiFiles(), object = o => o && typeof o === 'object' && !Array.isArray(o);
  if (!object(m) || !Array.isArray(m.items) || !m.items.length || !Array.isArray(m.songs)) return { wrong: ['"movie" needs a list called "items" with at least one clip, and a list called "songs".'] };
  const path = (kind, name) => [...names].find(([p, n]) => all.get(p).kind === kind && n.toLowerCase() === String(name).replace(/\\/g, '/').toLowerCase())?.[0];
  const known = (at, o, keys) => { for (const k of Object.keys(o)) if (!keys.includes(k)) wrong.push(`${at}: "${k}" is not something the program knows.`); };
  const number = (at, o, k, lo, hi, usual) => { const v = o[k] ?? usual; if (typeof v === 'number' && v >= lo && v <= hi) return v; wrong.push(`${at}: "${k}" has to be a number from ${lo} to ${short(hi)}.`); return usual; };
  const choice = (at, o, k, list, usual) => { const v = o[k] ?? usual; if (list.includes(v)) return v; wrong.push(`${at}: "${k}" cannot be ${JSON.stringify(v)}. ${list.length < 20 ? 'It can be ' + list.map(x => JSON.stringify(x)).join(', ') + '.' : 'See the list in the guide.'}`); return usual; };
  const words = (at, o, k, needed) => { const v = o[k] ?? ''; if (typeof v === 'string' && (v.trim() || !needed)) return v; wrong.push(`${at}: "${k}" has to be words.`); return ''; };
  const span = (at, o, full, least) => { const hi = Math.ceil(full * 1000) / 1000, a = number(at, o, 'from', 0, hi, 0), b = Math.min(full, number(at, o, 'to', 0, hi, full)); if (b - a < least - 0.002) wrong.push(`${at}: "to" has to be at least ${least} seconds after "from".`); return [a, b]; };
  const kept = (list, f) => new Map(list.map(x => [plainText(f(x, names)), x])), oldItems = kept(S.items, aiItem), oldSongs = kept(S.songs, aiSong), again = x => JSON.parse(JSON.stringify(x)); // what the AI did not touch stays exactly as it was

  const items = m.items.map((o, n) => {
    const at = `Item ${n + 1}`; if (!object(o)) return wrong.push(`${at} is not an object.`); const { at: _, ...rest } = o, old = oldItems.get(plainText(rest)); if (old) return again(old);
    const block = 'title' in o; known(at, rest, [...(block ? ['title', 'top'] : ['video', 'sound']), 'id', 'from', 'to', 'words', 'elements', ...AI_NUMBERS.map(x => x[0]), ...AI_CHOICES.map(x => x[0])]);
    const i = block ? { kind: 'block', top: words(at, o, 'top').trim().toUpperCase(), main: words(at, o, 'title', true).trim().toUpperCase(), path: '', sound: false } : { kind: 'video', top: '', main: '', path: path('videos', o.video), sound: choice(at, o, 'sound', [true, false], false) };
    if ('id' in o) i.id = words(at, o, 'id', true); if (!block && !i.path) return wrong.push(`${at}: there is no video called ${JSON.stringify(o.video ?? '')} in this movie.`);
    const full = block ? 2 : all.get(i.path).secs, e = { ...PLAIN, full }, [a, b] = span(at, o, full, 0.2);
    for (const [k, ours, lo, hi] of AI_NUMBERS) e[ours] = number(at, o, k, lo, hi, PLAIN[ours]); for (const [k, ours, list] of AI_CHOICES) e[ours] = choice(at, o, k, list(), PLAIN[ours]);
    if (o.words) {
      const w = object(o.words) ? o.words : {}, here = at + ', words'; known(here, w, ['text', 'font', 'size', 'place', 'color', 'seconds', 'move']); const color = w.color ?? LOOK.color; if (!/^#[0-9a-f]{6}$/i.test(color)) wrong.push(`${here}: "color" has to look like #ffffff.`);
      e.caption = { ...LOOK, text: words(here, w, 'text', true), font: choice(here, w, 'font', FONTS, LOOK.font), size: number(here, w, 'size', 3, 35, LOOK.size), place: choice(here, w, 'place', ROWS.flatMap(r => SIDES.map(s => `${r} ${s}`)), LOOK.place), color, secs: number(here, w, 'seconds', 0, 3600, 0), move: choice(here, w, 'move', ['', 'bounce', 'sway'], '') };
    }
    if (o.elements && !Array.isArray(o.elements)) wrong.push(`${at}: "elements" has to be a list.`); else e.bits = (o.elements || []).map((b, k) => {
      const here = `${at}, element ${k + 1}`; if (!object(b)) return wrong.push(`${here} is not an object.`); known(here, b, ['emoji', 'picture', 'x', 'y', 'size']); const what = 'picture' in b ? path('pictures', b.picture) : words(here, b, 'emoji', true); if (!what) wrong.push(`${here}: there is no such picture in this movie.`); else if (!('picture' in b) && isPath(what)) wrong.push(`${here}: "emoji" cannot have a : in it.`);
      return { what, x: number(here, b, 'x', 0, 1, 0.5), y: number(here, b, 'y', 0, 1, 0.5), size: number(here, b, 'size', 5, 100, 25) };
    });
    Object.assign(e, { start: a }); i.dur = (b - a) / e.speed; if (plainText({ ...e, full: 0 }) !== plainText(PLAIN) || b < full) i.edit = e; return i;
  });
  const songs = m.songs.map((o, n) => {
    const at = `Song ${n + 1}`; if (!object(o)) return wrong.push(`${at} is not an object.`); for (const [k, edge] of [['from_title', 'start'], ['through_title', 'end']]) if ((k in o || 'from_title' in o || 'through_title' in o) && o[k] !== edge && !m.items.some(i => i?.id && i.id === o[k])) wrong.push(`${at}: "${k}" has to be "${edge}" or the "id" of an item in "items".`); const old = oldSongs.get(plainText(o)); if (old) return again(old); known(at, o, ['song', 'from', 'to', 'silence_before', 'from_title', 'through_title', 'begins_in', 'seconds_in', 'volume', 'volume_parts']); const own = 'begins_in' in o; if (own && !m.items.some(i => i?.id && i.id === o.begins_in)) wrong.push(`${at}: "begins_in" has to be the "id" of an item in "items".`); if (own && 'from_title' in o) wrong.push(`${at}: use "begins_in" or "from_title", not both.`);
    const p = path('songs', o.song); if (!p) return wrong.push(`${at}: there is no song called ${JSON.stringify(o.song ?? '')} in this movie.`); const full = all.get(p).secs, [a, b] = span(at, o, full, own ? SHORT : LEAST), more = {}; if ('volume' in o) more.vol = number(at, o, 'volume', 0, 2, 1);
    if (o.volume_parts && !Array.isArray(o.volume_parts)) wrong.push(`${at}: "volume_parts" has to be a list.`); else if (o.volume_parts?.length) more.levels = o.volume_parts.map((l, k) => { const here = `${at}, volume part ${k + 1}`; if (!object(l)) return wrong.push(`${here} is not an object.`); known(here, l, ['from', 'to', 'volume']); const [from, to] = span(here, l, full, HALF); return { from, to, vol: number(here, l, 'volume', 0, 2, 1) }; });
    if (own) return { path: p, start: a, dur: b - a, full, pin: o.begins_in, in: number(at, o, 'seconds_in', 0, 36000, 0), at: 0, ...more };
    return { path: p, start: a, dur: b - a, full, ...more, gap: number(at, o, 'silence_before', 0, NEVER - 1, 0), ...(o.from_title ? { from: o.from_title, to: o.through_title } : {}) };
  });
  known('The movie', m, ['name', 'length', 'items', 'songs', 'music_volume', 'after_last_song', ...(m === d ? ['camp_movie', 'guide', 'how_to_edit', 'files'] : [])]);
  const volume = number('The movie', m, 'music_volume', 0, 1, S.volume), quiet = S.songs.some(s => s.gap === NEVER) ? 'silence' : 'repeat';
  if (choice('The movie', m, 'after_last_song', ['repeat', 'silence'], quiet) === 'silence' && songs.length) songs.push(quiet === 'silence' && plainText(S.songs[0]) === plainText(songs[0]) ? again(S.songs.find(s => s.gap === NEVER)) : { ...songs[0], gap: NEVER });
  return wrong.length ? { wrong } : { items, songs, volume };
}

function aiDiff(a, b) { // what came and what went, by name; an AI may say it did something that it did not do
  const n = new Map(); for (const x of b) n.set(x, (n.get(x) || 0) + 1); for (const x of a) n.set(x, (n.get(x) || 0) - 1);
  const list = (word, sign) => { const l = [...n].filter(([, k]) => k * sign > 0).map(([x, k]) => x + (k * sign > 1 ? ` (${k * sign} times)` : '')); return l.length ? `\n${word}: ${l.slice(0, 6).join(', ')}${l.length > 6 ? ` and ${l.length - 6} more` : ''}` : ''; };
  return list('Added', 1) + list('Removed', -1) || '\nNothing was added or removed, only moved or changed.';
}
async function useAI(text) {
  if (!text.trim()) return aiSays('Paste the answer of the AI first, or open the file it made.'); const r = fromAI(text);
  if (r.wrong) return aiSays(`Nothing was changed. The AI has to fix this first:\n\n${r.wrong.slice(0, 12).join('\n')}${r.wrong.length > 12 ? `\nand ${r.wrong.length - 12} more.` : ''}`, r.wrong);
  const fresh = r.items.filter(i => i.kind === 'block' && !i.path);
  for (const [n, i] of fresh.entries()) { aiSays(`Drawing title block ${n + 1} of ${fresh.length}...`); const b = await makeBlock(i.top, i.main, `Drawing title block ${n + 1} of ${fresh.length}...`); if (!b) return aiSays('Nothing was changed.'); i.path = b.path; if (!i.edit) i.dur = b.dur; }
  const parts = () => [...S.items.map(title), ...S.songs.filter(s => s.gap !== NEVER).map(s => file(s.path))], was = [copy(), S.items.length, total(), parts()]; $('aiBox').close(); change('Changes from an AI', () => { S.items = r.items; S.songs = r.songs; S.volume = r.volume; sel = 0; picked = new Set([0]); }, () => { stopPlay(); show(0); });
  if (copy() === was[0]) return say('Nothing is different', 'The answer of the AI is the same as the movie you have now.');
  await say('The changes are in', `Before: ${was[1]} clips, ${clock(was[2])} long.\nNow: ${S.items.length} clips, ${clock(total())} long.\n${aiDiff(was[3], parts())}\n\nWatch it to see if you like it. Undo takes all of it back.`);
}
function aiSays(text, wrong) { $('aiSaid').textContent = text; $('aiFix').hidden = !wrong; aiSays.wrong = wrong; }
async function aiCopy(text, done) { try { await navigator.clipboard.writeText(text); aiSays(done, aiSays.wrong); } catch { aiSays('It could not be copied. Save it as a file instead.', aiSays.wrong); } }
function openAI() { stopPlay(); aiSays(''); $('aiText').value = ''; $('aiBox').showModal(); }
$('aiCopy').onclick = async () => { aiSays(''); aiCopy(await forAI(), 'Copied. Now paste it in a chat with an AI and write what to change.'); };
$('aiSave').onclick = async () => {
  aiSays(''); const p = await T.dialog.save({ title: 'Save the file for the AI', defaultPath: `${S.name.replace(/[\\/:*?"<>|]/g, '') || 'My movie'} for AI.json`, filters: [{ name: 'File for an AI', extensions: ['json'] }] }); if (!p) return;
  const done = await busy('Saving...', async () => call('save_text', { path: p, text: await forAI() })); if (done) aiSays(`Saved as ${file(done)}. Now give that file to an AI and write what to change.`);
};
$('aiOpen').onclick = async () => { const f = await dlg({ title: 'Open the file the AI made', filters: [{ name: 'File from an AI', extensions: ['json', 'txt', 'md'] }] }); if (!f) return; const t = await busy('Reading the file...', () => call('read_text', { path: f })); if (t !== undefined) { $('aiText').value = t; await useAI(t); } };
$('aiFix').onclick = () => aiCopy(`The program could not use your JSON. Fix this and give the whole JSON again:\n\n${aiSays.wrong.join('\n')}`, 'Copied. Paste it to the AI, and bring back its new answer.');
$('aiForm').onsubmit = async e => { e.preventDefault(); const b = $('aiForm').querySelector('.green'); b.disabled = true; try { await useAI($('aiText').value); } finally { b.disabled = false; } };
