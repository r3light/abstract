import { bits, count } from './waf-proof.ts'

export function challengePage(seed: string) {
  const ref = seed.replace(/[^a-zA-Z0-9]/g, '').slice(0, 8) || 'session'
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Checking your browser · Abstract</title>
<style>
  :root {
    --bg: #070709;
    --text: #f4f4f6;
    --muted: rgba(244, 244, 246, 0.48);
    --faint: rgba(244, 244, 246, 0.26);
    --seg-off: rgba(255, 255, 255, 0.1);
    --seg-on: #f4f4f6;
    --glow: rgba(255, 255, 255, 0.085);
    --glow-side: rgba(148, 163, 184, 0.06);
    --mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    --sans: "Lexend", -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
    color-scheme: dark;
  }
  *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    height: 100%;
    background: var(--bg);
    color: var(--text);
    font-family: var(--sans);
    -webkit-font-smoothing: antialiased;
    overflow: hidden;
  }
  .backdrop {
    position: fixed;
    inset: 0;
    pointer-events: none;
    background:
      radial-gradient(60% 42% at 50% 0%, var(--glow) 0%, transparent 70%),
      radial-gradient(45% 45% at 50% 100%, var(--glow-side) 0%, transparent 72%);
  }
  .gridlines {
    position: fixed;
    inset: 0;
    pointer-events: none;
    background-image:
      linear-gradient(rgba(255, 255, 255, 0.022) 1px, transparent 1px),
      linear-gradient(90deg, rgba(255, 255, 255, 0.022) 1px, transparent 1px);
    background-size: 64px 64px;
    mask-image: radial-gradient(55% 50% at 50% 50%, #000 0%, transparent 100%);
    -webkit-mask-image: radial-gradient(55% 50% at 50% 50%, #000 0%, transparent 100%);
  }
  body {
    min-height: 100dvh;
    display: grid;
    place-items: center;
    padding: 24px;
  }
  main {
    position: relative;
    z-index: 1;
    width: 100%;
    max-width: 380px;
    text-align: center;
    animation: rise 380ms cubic-bezier(0.22, 1, 0.36, 1) backwards;
  }
  @keyframes rise {
    from { opacity: 0; transform: translateY(10px); }
    to { opacity: 1; transform: translateY(0); }
  }
  .wordmark {
    display: inline-block;
    margin-bottom: 22px;
    font-size: 0.78rem;
    font-weight: 600;
    letter-spacing: 0.14em;
    text-transform: lowercase;
    color: var(--muted);
  }
  h1 {
    font-size: 1.45rem;
    font-weight: 600;
    letter-spacing: -0.025em;
    line-height: 1.2;
    margin-bottom: 8px;
  }
  p[role="status"] {
    font-size: 0.86rem;
    color: var(--muted);
    min-height: 1.3em;
  }
  .segments {
    display: grid;
    grid-template-columns: repeat(24, 1fr);
    gap: 5px;
    margin: 28px auto 16px;
    width: 100%;
    max-width: 320px;
  }
  .seg {
    height: 4px;
    border-radius: 999px;
    background: var(--seg-off);
    transition: background-color 180ms ease, transform 220ms ease, opacity 180ms ease;
  }
  .seg.on {
    background: var(--seg-on);
  }
  .seg.head {
    background: #ffffff;
    transform: scaleY(1.65);
    box-shadow: 0 0 12px rgba(255, 255, 255, 0.45);
  }
  .seg.err {
    background: rgba(248, 113, 113, 0.75);
  }
  .stats {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    font-family: var(--mono);
    font-size: 0.74rem;
    font-variant-numeric: tabular-nums;
    color: var(--faint);
  }
  .stats .dot {
    width: 2.5px;
    height: 2.5px;
    border-radius: 50%;
    background: currentColor;
  }
  .stats .pct {
    color: var(--muted);
  }
  noscript {
    display: block;
    margin-top: 16px;
    font-size: 0.8rem;
    color: var(--muted);
  }
  button {
    margin-top: 22px;
    height: 36px;
    padding: 0 20px;
    border: 0;
    border-radius: 999px;
    background: var(--text);
    color: #09090b;
    font: inherit;
    font-size: 0.84rem;
    font-weight: 500;
    cursor: pointer;
    transition: opacity 150ms ease, transform 150ms ease;
  }
  button:hover { opacity: 0.9; }
  button:active { transform: scale(0.97); }
  footer {
    position: fixed;
    bottom: 20px;
    left: 50%;
    transform: translateX(-50%);
    z-index: 1;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-family: var(--mono);
    font-size: 0.69rem;
    color: var(--faint);
    white-space: nowrap;
    pointer-events: none;
  }
  footer .sep { opacity: 0.5; }
  @media (prefers-reduced-motion: reduce) {
    main, .seg { animation: none; transition: none; }
  }
</style>
</head>
<body>
<div class="backdrop" aria-hidden="true"></div>
<div class="gridlines" aria-hidden="true"></div>
<main>
  <span class="wordmark">abstract</span>
  <h1 id="title">Checking your browser</h1>
  <p role="status">Preparing your session…</p>
  <div class="segments" id="segments" aria-hidden="true"></div>
  <div class="stats">
    <span class="pct" id="pct">0%</span>
    <span class="dot" aria-hidden="true"></span>
    <span id="elapsed">0.0s</span>
  </div>
  <noscript>Enable JavaScript to continue.</noscript>
  <button hidden>Try again</button>
</main>
<footer>
  <span>abstract shield</span>
  <span class="sep">/</span>
  <span>${ref}</span>
</footer>
<script>
const titleEl = document.getElementById('title');
const statusEl = document.querySelector('[role=status]');
const segWrap = document.getElementById('segments');
const elapsedEl = document.getElementById('elapsed');
const pctEl = document.getElementById('pct');
const retry = document.querySelector('button');
retry.onclick = () => location.reload();

const countSeg = 24;
const segs = [];
const frag = document.createDocumentFragment();
for (let i = 0; i < countSeg; i++) {
  const el = document.createElement('span');
  el.className = 'seg';
  segs.push(el);
  frag.appendChild(el);
}
segWrap.appendChild(frag);

const t0 = performance.now();
let targetPct = 0.08;
let shownPct = 0;
let done = false;
let failedState = false;

const render = () => {
  const sec = (performance.now() - t0) / 1000;
  if (!done && !failedState) {
    targetPct = Math.max(targetPct, Math.min(0.92, 0.1 + (1 - Math.exp(-sec / 0.85)) * 0.82));
    elapsedEl.textContent = sec.toFixed(1) + 's';
  }
  shownPct += (targetPct - shownPct) * (done ? 0.36 : 0.16);
  if (done && shownPct > 0.994) shownPct = 1;
  const filled = Math.round(shownPct * countSeg);
  pctEl.textContent = Math.round(shownPct * 100) + '%';

  for (let i = 0; i < segs.length; i++) {
    if (failedState) {
      segs[i].className = i < filled ? 'seg err' : 'seg';
      continue;
    }
    if (i < filled) {
      segs[i].className = !done && i === filled - 1 ? 'seg head' : 'seg on';
    } else {
      segs[i].className = 'seg';
    }
  }
  if (!failedState) requestAnimationFrame(render);
};
requestAnimationFrame(render);

const failed = () => {
  failedState = true;
  titleEl.textContent = 'Check failed';
  statusEl.textContent = 'Could not finish verification.';
  retry.hidden = false;
  render();
};

try {
  const worker = new Worker('/firewall/worker.js', { type: 'module' });
  worker.onerror = () => { worker.terminate(); failed(); };
  worker.onmessage = async ({ data: answers }) => {
    worker.terminate();
    targetPct = 0.96;
    try {
      const response = await fetch('/__waf/verify', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ seed: ${JSON.stringify(seed)}, answers })
      });
      if (response.ok) {
        done = true;
        targetPct = 1;
        shownPct = 1;
        const sec = ((performance.now() - t0) / 1000).toFixed(1);
        titleEl.textContent = 'All set';
        statusEl.textContent = 'Redirecting to ' + (location.host || 'abstract');
        elapsedEl.textContent = sec + 's';
        pctEl.textContent = '100%';
        setTimeout(() => location.reload(), 240);
      } else failed();
    } catch { failed(); }
  };
  worker.postMessage({ seed: ${JSON.stringify(seed)}, bits: ${bits}, count: ${count} });
} catch { failed(); }
</script>
</body>
</html>`
}
