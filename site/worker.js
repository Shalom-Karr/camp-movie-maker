// video-tool.shalomkarr.com: the page (public/), feedback from it and from the program, the download link, and the inbox.
const REPO = 'Shalom-Karr/camp-movie-maker', KINDS = { broken: 'Something is broken', idea: 'Idea', other: 'Something else' }, A_DAY = 300;
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST', 'access-control-allow-headers': 'content-type' };
const json = (status, body) => Response.json(body, { status, headers: CORS });
const safe = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

async function save(req, env) {
  if (!(await env.SLOW.limit({ key: req.headers.get('cf-connecting-ip') || 'none' })).success) return json(429, { error: 'That is a lot of messages. Please wait a minute and try again.' });
  const raw = await req.text(); if (raw.length > 20000) return json(413, { error: 'That message is too long.' });
  let b; try { b = JSON.parse(raw); } catch { b = null; } if (!b || typeof b !== 'object') return json(400, { error: 'That did not arrive correctly.' });
  const text = String(b.text ?? '').trim(), contact = String(b.contact ?? '').trim().slice(0, 200), version = String(b.version ?? '').slice(0, 20);
  if (!text) return json(400, { error: 'Please type a message first.' }); if (text.length > 5000) return json(413, { error: 'That message is too long.' });
  if (b.website) return json(200, { ok: true }); // a hidden box only robots fill in
  const { n } = await env.DB.prepare("SELECT count(*) n FROM feedback WHERE at > datetime('now', '-1 day')").first(); if (n >= A_DAY) return json(503, { error: 'Too many messages today. Please try again tomorrow.' });
  await env.DB.prepare('INSERT INTO feedback (kind, text, contact, version) VALUES (?, ?, ?, ?)').bind(Object.hasOwn(KINDS, b.kind) ? b.kind : 'other', text, contact, version).run();
  return json(200, { ok: true });
}

async function allowed(req, env) {
  if (!env.INBOX_KEY) return false; let given = ''; try { given = atob((req.headers.get('authorization') || '').replace(/^Basic /, '')).split(':').slice(1).join(':'); } catch { /* not a password */ }
  const h = s => crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)); return crypto.subtle.timingSafeEqual(await h(given), await h(env.INBOX_KEY));
}
async function inbox(req, env, url) {
  if (!(await env.SLOW.limit({ key: 'inbox ' + req.headers.get('cf-connecting-ip') + (req.headers.has('authorization') && await allowed(req, env) ? Math.random() : '') })).success) return new Response('Wait a minute and try again.', { status: 429 });
  if (!await allowed(req, env)) return new Response('Password needed', { status: 401, headers: { 'www-authenticate': 'Basic realm="Feedback inbox"' } });
  if (req.method === 'POST') {
    if (req.headers.get('origin') !== url.origin) return new Response('No', { status: 403 });
    await env.DB.prepare('UPDATE feedback SET done = 1 - done WHERE id = ?').bind(Number((await req.formData()).get('id'))).run(); return new Response(null, { status: 303, headers: { location: '/inbox' } });
  }
  const { results } = await env.DB.prepare('SELECT * FROM feedback ORDER BY done, id DESC LIMIT 500').all(), open = results.filter(r => !r.done).length;
  const rows = results.map(r => `<article class="${r.done ? 'done' : ''}"><header><b>${KINDS[r.kind]}</b><span>${safe(r.at)} UTC${r.version ? ', version ' + safe(r.version) : ', from the website'}</span></header><p>${safe(r.text)}</p>${r.contact ? `<p class="from">From: ${safe(r.contact)}</p>` : ''}<form method="post"><input type="hidden" name="id" value="${r.id}"><button>${r.done ? 'Move back to open' : 'Mark as done'}</button></form></article>`).join('');
  return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="robots" content="noindex"><title>Feedback inbox</title><link rel="stylesheet" href="/style.css"><main class="inbox"><p><a href="/">‹ Camp Movie Maker</a></p><h1>Feedback inbox</h1><p>${open} open, ${results.length - open} done</p>${rows || '<p>Nothing yet.</p>'}</main></html>`, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'content-security-policy': "default-src 'none'; style-src 'self'; form-action 'self'; frame-ancestors 'none'" } });
}

async function forAI(req, env) { // the guide for people; ai.txt alone is for the AI
  const guide = await (await env.ASSETS.fetch(new URL('/ai.txt', req.url))).text();
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Edit a movie with an AI - Camp Movie Maker</title><meta name="description" content="How an AI such as ChatGPT or Claude can edit a Camp Movie Maker movie, and the file format it uses."><link rel="stylesheet" href="/style.css"></head><body>
<nav><b>Camp Movie Maker</b><a href="/">Home</a><a href="/#feedback">Send feedback</a><a href="https://github.com/${REPO}">Source code</a></nav>
<main class="guide"><h1>Edit your movie with an AI</h1>
<ol><li>In the program, open the movie and click <b>File</b>, then <b>Change it with an AI</b>.</li><li>Click <b>Copy it</b> and paste it in a chat with ChatGPT, Claude, Gemini or another AI. Or save it as a file and attach that.</li><li>Write what to change, for example: "Put the pool videos first, and make a title block for every day."</li><li>Copy the AI's answer, paste it in the same window of the program, and click <b>Use its changes</b>.</li></ol>
<p>The program checks the answer before it changes anything, and <b>Undo</b> takes all of it back. The AI gets the names of your clips and songs, the words and the times. It does not get the videos.</p>
<p>This needs version 1.8.0 or newer. <a href="/download">Download the newest version</a></p>
<h2>The instructions for the AI</h2><p>They are already inside what you copy. An AI can also read them at <a href="/ai.txt">video-tool.shalomkarr.com/ai.txt</a>.</p><pre tabindex="0">${safe(guide)}</pre></main></body></html>`, { headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': "default-src 'none'; style-src 'self'; frame-ancestors 'none'" } });
}

async function download() { // the newest installer, whatever its version
  const all = `https://github.com/${REPO}/releases/latest`;
  try {
    const r = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { 'user-agent': 'video-tool', accept: 'application/vnd.github+json' }, cf: { cacheTtl: 600, cacheEverything: true } });
    const file = r.ok && (await r.json()).assets.find(a => a.name.endsWith('-setup.exe')); return Response.redirect(file ? file.browser_download_url : all, 302);
  } catch { return Response.redirect(all, 302); }
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === '/api/feedback') return req.method === 'OPTIONS' ? new Response(null, { status: 204, headers: CORS }) : req.method === 'POST' ? save(req, env) : json(405, { error: 'POST only' });
    if (url.pathname === '/inbox') return inbox(req, env, url);
    if (url.pathname === '/ai') return forAI(req, env);
    if (url.pathname === '/download') return download();
    return env.ASSETS.fetch(req);
  },
};
