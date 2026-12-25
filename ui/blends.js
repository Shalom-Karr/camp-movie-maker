'use strict';
// The transitions: name for the movie maker, name on the button. blends.rs has the same list for ffmpeg.
const JOINS = [['', 'Quick fade (usual)'], ['cut', 'Straight cut'], ['fade', 'Blend'], ['fadeblack', 'Through black'], ['fadewhite', 'Through white'], ['slideleft', 'Slide left'], ['slideright', 'Slide right'], ['wipeleft', 'Wipe left'], ['wiperight', 'Wipe right'], ['circleopen', 'Circle'], ['zoomin', 'Zoom in']];
// how two pictures share the screen, p from 0 (only a) to 1 (only b)
const step01 = x => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
function mix(a, b, kind, p) {
  const A = { opacity: 1, transform: '', clipPath: '' }, B = { opacity: 1, transform: '', clipPath: '' }; let back = '#000';
  if (kind === 'fade') B.opacity = p; if (kind === 'fadeblack' || kind === 'fadewhite') { A.opacity = Math.max(0, 1 - 2 * p); B.opacity = Math.max(0, 2 * p - 1); if (kind === 'fadewhite') back = '#fff'; }
  if (kind === 'slideleft') { A.transform = `translateX(${-100 * p}%)`; B.transform = `translateX(${100 - 100 * p}%)`; } if (kind === 'slideright') { A.transform = `translateX(${100 * p}%)`; B.transform = `translateX(${100 * p - 100}%)`; }
  if (kind === 'wipeleft') B.clipPath = `inset(0 0 0 ${100 - 100 * p}%)`; if (kind === 'wiperight') B.clipPath = `inset(0 ${100 - 100 * p}% 0 0)`;
  if (kind === 'circleopen') B.clipPath = `circle(${70.7 * Math.max(0, 3 * p - 1)}%)`; if (kind === 'zoomin') { A.transform = `scale(${1 / Math.max(0.02, step01(1 - 2 * p))})`; B.opacity = step01(2 * p - 1); }
  if (kind === 'cut') B.opacity = p < 0.5 ? 0 : 1; if (kind === '') { A.opacity = Math.max(0, 1 - 2 * p); B.opacity = Math.max(0, 2 * p - 1); }
  Object.assign(a.style, A, { visibility: 'visible', zIndex: 1 }); Object.assign(b.style, B, { visibility: 'visible', zIndex: 2 }); a.parentElement.style.background = back;
}
