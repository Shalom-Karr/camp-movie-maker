// Draws one moment (t from 0 to 1) of a title block: blue background, dots, small line in a pill, big yellow words that bounce in.
const DOTS = (() => { let s = 99; const r = () => (s = (s * 16807) % 2147483647) / 2147483647, c = ['#ff6b35', '#14aa8c', '#f0c83c', '#aa4678', '#5fa8e0', '#7d50c8'];
  return Array.from({ length: 60 }, () => ({ x: 60 + r() * 1800, y: 60 + r() * 960, r: 7 + r() * 17, c: c[Math.floor(r() * 6)], at: r() * 0.5 })); })();
const PILL = { MONDAY: '#ff6b35', TUESDAY: '#14aa8c', WEDNESDAY: '#7d50c8', THURSDAY: '#2f86d6', FRIDAY: '#d6457c' };
const clamp = v => Math.max(0, Math.min(1, v));
function bounce(t) { const n = 7.5625, d = 2.75; if (t < 1 / d) return n * t * t; if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75; if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375; return n * (t -= 2.625 / d) * t + 0.984375; }
function fit(g, text, w, h, size) { for (; size > 24; size -= 6) { g.font = `${size}px Impact, "Arial Black", sans-serif`; const m = g.measureText(text); if (m.width <= w && m.actualBoundingBoxAscent + m.actualBoundingBoxDescent <= h) break; } const m = g.measureText(text); return { up: m.actualBoundingBoxAscent, h: m.actualBoundingBoxAscent + m.actualBoundingBoxDescent, w: m.width }; }
function drawBlock(canvas, top, main, t) {
  const g = canvas.getContext('2d'), color = PILL[top] || '#ff6b35';
  g.setTransform(canvas.width / 1920, 0, 0, canvas.height / 1080, 0, 0);
  const bg = g.createRadialGradient(960, 540, 0, 960, 540, 1100); bg.addColorStop(0, '#1c3782'); bg.addColorStop(1, '#08103c'); g.fillStyle = bg; g.fillRect(0, 0, 1920, 1080);
  for (const d of DOTS) { g.globalAlpha = 0.55 * clamp((t - d.at) / 0.12); g.fillStyle = d.c; g.beginPath(); g.arc(d.x, d.y, d.r, 0, 7); g.fill(); }
  g.globalAlpha = 1; g.textAlign = 'center'; g.textBaseline = 'alphabetic'; let from = 60;
  if (top) {
    const m = fit(g, top, 720, 80, 100), h = m.h + 36, w = m.w + 100, p = clamp(t / 0.41) - 1, y = -h - 20 + (205 + h) * (1 + 2.7 * p ** 3 + 1.7 * p ** 2);
    g.fillStyle = color; g.beginPath(); g.roundRect(960 - w / 2, y, w, h, h / 2); g.fill(); g.fillStyle = '#fff'; g.fillText(top, 960, y + 18 + m.up); from = 225 + h;
  }
  const room = 1020 - from, m = fit(g, main, 1740, Math.min(room - 10, top ? 400 : 500), 480), to = from + (room - m.h) / 2, y = -m.h - 30 + (to + m.h + 30) * bounce(clamp(t / 0.75));
  g.lineJoin = 'round'; g.lineWidth = 12; g.strokeStyle = '#0a1446'; g.strokeText(main, 960, y + m.up); g.fillStyle = '#ffdc32'; g.fillText(main, 960, y + m.up);
  g.fillStyle = color; g.beginPath(); g.arc(1810, -38 + 128 * bounce(clamp(t / 0.45)), 28, 0, 7); g.fill();
}
