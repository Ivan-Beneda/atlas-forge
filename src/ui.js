import './base.css';
const params = new URLSearchParams(location.search);
export const sk = params.get('lang') === 'sk';
document.documentElement.lang = sk ? 'sk' : 'en';
export const t = (slovak, english) => (sk ? slovak : english);
export const $ = (selector) => document.querySelector(selector);
export const $$ = (selector) => Array.from(document.querySelectorAll(selector));
export const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
export function store(name, value) {
  try {
    localStorage.setItem('ib.' + name, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}
export function read(name, fallback) {
  try {
    return JSON.parse(localStorage.getItem('ib.' + name)) ?? fallback;
  } catch {
    return fallback;
  }
}
export function download(name, data, type = 'application/octet-stream') {
  const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
export function capture(canvas, name) {
  canvas.toBlob((blob) => {
    if (blob) download(name, blob);
  }, 'image/png');
}
export function ready() {
  document.body.dataset.ready = 'true';
  if (window.parent === window) return;
  let previous = 0;
  const sync = () => {
    const h = Math.ceil($('#app').getBoundingClientRect().height);
    if (h !== previous && h > 0) {
      previous = h;
      parent.postMessage({ kind: 'lab-height', value: h }, location.origin);
    }
  };
  new ResizeObserver(sync).observe($('#app'));
  sync();
}
export function toast(text) {
  let node = $('.notice-toast');
  if (!node) {
    node = document.createElement('div');
    node.className = 'notice-toast';
    node.setAttribute('role', 'status');
    document.body.append(node);
  }
  node.textContent = text;
  node.hidden = false;
  clearTimeout(node.timer);
  node.timer = setTimeout(() => (node.hidden = true), 3200);
}
export function number(v, digits = 0) {
  return v.toLocaleString(sk ? 'sk-SK' : 'en-US', { maximumFractionDigits: digits });
}
export function listenKeys(bindings) {
  const down = new Set(),
    release = () => down.clear();
  function take(e) {
    if (
      e.ctrlKey ||
      e.altKey ||
      e.metaKey ||
      /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) ||
      (e.code === 'Space' && e.target.tagName === 'BUTTON')
    )
      return;
    if (Object.hasOwn(bindings, e.code)) {
      e.preventDefault();
      down.add(e.code);
    }
  }
  addEventListener('keydown', take);
  addEventListener('keyup', (e) => down.delete(e.code));
  addEventListener('blur', release);
  for (const el of $$('[data-key]')) {
    const key = el.dataset.key;
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      down.add('pointer' + e.pointerId + ':' + key);
    });
    for (const ev of ['pointerup', 'lostpointercapture', 'pointercancel'])
      el.addEventListener(ev, (e) => down.delete('pointer' + e.pointerId + ':' + key));
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  return (cmd) =>
    Array.from(down).some((k) => (k.includes(':') ? k.split(':')[1] === cmd : bindings[k] === cmd));
}
export function sound() {
  let ctx;
  let enabled = false;
  return {
    toggle() {
      try {
        ctx ??= new AudioContext();
        ctx.resume();
        enabled = !enabled;
        return enabled;
      } catch {
        return false;
      }
    },
    play(hz, duration = 0.12, type = 'sine', end = hz, gain = 0.08) {
      if (!enabled || !ctx) return;
      const now = ctx.currentTime,
        osc = ctx.createOscillator(),
        amp = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(hz, now);
      osc.frequency.exponentialRampToValueAtTime(end, now + duration);
      amp.gain.setValueAtTime(0.0001, now);
      amp.gain.exponentialRampToValueAtTime(gain, now + 0.008);
      amp.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      osc.connect(amp);
      amp.connect(ctx.destination);
      osc.start();
      osc.stop(now + duration + 0.01);
    },
  };
}
