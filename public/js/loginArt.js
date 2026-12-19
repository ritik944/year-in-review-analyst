const NS = 'http://www.w3.org/2000/svg';
const W = 480;
const H = 300;
const X0 = 28;
const X1 = 452;
const MID = 150;
const AMP = 52;
const waveY = (x) => MID + AMP * Math.sin(((x - X0) / (X1 - X0)) * Math.PI * 2.2 + 0.6);

function el(name, attrs = {}, parent) {
  const node = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  parent?.append(node);
  return node;
}

function build(host) {
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, class: 'art-svg', focusable: 'false' });
  const pts = [];
  for (let x = X0; x <= X1; x += 4) pts.push(`${pts.length ? 'L' : 'M'}${x} ${waveY(x).toFixed(1)}`);
  const d = pts.join(' ');
  el('path', { d, class: 'art-wave' }, svg);
  el('path', { d, class: 'art-flow' }, svg);

  const months = 'JFMAMJJASOND';
  const step = (X1 - X0) / 11;
  const events = { 2: 'diamond', 5: 'up', 8: 'down', 10: 'circle' };
  for (let i = 0; i < 12; i++) {
    const x = X0 + step * i;
    const y = waveY(x);
    el('circle', { cx: x, cy: y, r: 4, class: 'art-dot' }, svg);
    const t = el('text', { x, y: H - 12, class: 'art-month', 'text-anchor': 'middle' }, svg);
    t.textContent = months[i];
    const kind = events[i];
    if (!kind) continue;
    const up = y < MID;
    const my = up ? y - 46 : y + 46;
    el('line', { x1: x, y1: y + (up ? -6 : 6), x2: x, y2: my + (up ? 9 : -9), class: 'art-stem' }, svg);
    const g = el('g', { class: `art-ev art-${kind}`, transform: `translate(${x} ${my})` }, svg);
    if (kind === 'diamond') el('path', { d: 'M0 -10 L10 0 L0 10 L-10 0 Z' }, g);
    else if (kind === 'up') el('path', { d: 'M0 -10 L10 8 L-10 8 Z' }, g);
    else if (kind === 'down') el('path', { d: 'M0 10 L10 -8 L-10 -8 Z' }, g);
    else el('circle', { r: 9 }, g);
  }
  host.append(svg);
}

const host = document.getElementById('login-art');
if (host) build(host);
