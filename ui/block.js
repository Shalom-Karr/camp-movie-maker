// Draws one moment (t from 0 to 1) of a title block: blue background, dots, small line in a pill, big yellow words that bounce in.
const DOTS = (() => { let s = 99; const r = () => (s = (s * 16807) % 2147483647) / 2147483647, c = ['#ff6b35', '#14aa8c', '#f0c83c', '#aa4678', '#5fa8e0', '#7d50c8'];
  return Array.from({ length: 60 }, () => ({ x: 60 + r() * 1800, y: 60 + r() * 960, r: 7 + r() * 17, c: c[Math.floor(r() * 6)], at: r() * 0.5 })); })();
const PILL = { MONDAY: '#ff6b35', TUESDAY: '#14aa8c', WEDNESDAY: '#7d50c8', THURSDAY: '#2f86d6', FRIDAY: '#d6457c' };
const clamp = v => Math.max(0, Math.min(1, v));
function bounce(t) { const n = 7.5625, d = 2.75; if (t < 1 / d) return n * t * t; if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75; if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375; return n * (t -= 2.625 / d) * t + 0.984375; }
function fitWords(g, text, w, h, size) { for (; size > 24; size -= 6) { g.font = `${size}px Impact, "Arial Black", sans-serif`; const m = g.measureText(text); if (m.width <= w && m.actualBoundingBoxAscent + m.actualBoundingBoxDescent <= h) break; } const m = g.measureText(text); return { up: m.actualBoundingBoxAscent, h: m.actualBoundingBoxAscent + m.actualBoundingBoxDescent, w: m.width }; }
// Words over a clip, on a see-through picture. place is "top left", "middle center", ...
function drawWords(canvas, { text, font, size, place, color }) {
  const g = canvas.getContext('2d'), [row, side] = place.split(' '), x = { left: 80, center: 960, right: 1840 }[side]; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, canvas.width, canvas.height); g.setTransform(canvas.width / 1920, 0, 0, canvas.height / 1080, 0, 0);
  let px = size * 10.8, lines; for (; ; px *= 0.92) { // wrap at the screen edge; smaller only if it still does not fit
    g.font = `${px}px "${font}", "Segoe UI", sans-serif`; lines = [];
    for (const l of text.split('\n')) { let now = ''; for (const w of l.split(' ')) { const more = now ? now + ' ' + w : w; if (now && g.measureText(more).width > 1760) { lines.push(now); now = w; } else now = more; } lines.push(now); }
    if (px < 20 || (lines.length * px * 1.2 <= 980 && lines.every(l => g.measureText(l).width <= 1780))) break;
  }
  const high = lines.length * px * 1.2, top = { top: 50, middle: 540 - high / 2, bottom: 1030 - high }[row]; g.textAlign = side; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.lineWidth = Math.max(4, px * 0.13); g.strokeStyle = '#000c'; g.fillStyle = color;
  lines.forEach((l, n) => { const y = top + (n + 0.5) * px * 1.2; g.strokeText(l, x, y); g.fillText(l, x, y); });
}
// Elements: emoji or pictures, x and y are the middle from 0 to 1, size is the height in percent of the screen
function drawBits(canvas, list, pictures) {
  const g = canvas.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, canvas.width, canvas.height); g.setTransform(canvas.width / 1920, 0, 0, canvas.height / 1080, 0, 0); g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.fillStyle = '#fff';
  for (const { what, x, y, size } of list) {
    const h = size * 10.8, p = pictures.get(what); if (p) { const w = h * p.width / p.height; g.drawImage(p, x * 1920 - w / 2, y * 1080 - h / 2, w, h); continue; }
    if (what.includes(':')) continue; g.font = `${h * 0.8}px "Segoe UI Emoji"`; const m = g.measureText(what); g.fillText(what, x * 1920, y * 1080 + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
  }
}
function drawBlock(canvas, top, main, t) {
  const g = canvas.getContext('2d'), color = PILL[top] || '#ff6b35';
  g.setTransform(canvas.width / 1920, 0, 0, canvas.height / 1080, 0, 0);
  const bg = g.createRadialGradient(960, 540, 0, 960, 540, 1100); bg.addColorStop(0, '#1c3782'); bg.addColorStop(1, '#08103c'); g.fillStyle = bg; g.fillRect(0, 0, 1920, 1080);
  for (const d of DOTS) { g.globalAlpha = 0.55 * clamp((t - d.at) / 0.12); g.fillStyle = d.c; g.beginPath(); g.arc(d.x, d.y, d.r, 0, 7); g.fill(); }
  g.globalAlpha = 1; g.textAlign = 'center'; g.textBaseline = 'alphabetic'; let from = 60;
  if (top) {
    const m = fitWords(g, top, 720, 80, 100), h = m.h + 36, w = m.w + 100, p = clamp(t / 0.41) - 1, y = -h - 20 + (205 + h) * (1 + 2.7 * p ** 3 + 1.7 * p ** 2);
    g.fillStyle = color; g.beginPath(); g.roundRect(960 - w / 2, y, w, h, h / 2); g.fill(); g.fillStyle = '#fff'; g.fillText(top, 960, y + 18 + m.up); from = 225 + h;
  }
  const room = 1020 - from, m = fitWords(g, main, 1740, Math.min(room - 10, top ? 400 : 500), 480), to = from + (room - m.h) / 2, y = -m.h - 30 + (to + m.h + 30) * bounce(clamp(t / 0.75));
  g.lineJoin = 'round'; g.lineWidth = 12; g.strokeStyle = '#0a1446'; g.strokeText(main, 960, y + m.up); g.fillStyle = '#ffdc32'; g.fillText(main, 960, y + m.up);
  g.fillStyle = color; g.beginPath(); g.arc(1810, -38 + 128 * bounce(clamp(t / 0.45)), 28, 0, 7); g.fill();
}
