// The one tooltip the charts share, shown on hover and on focus, plus arrow-key movement inside a chart.
import { h } from '../dom.js';

let tip = null;
let anchor = null; // what the tooltip describes
let timer;

const hide = () => {
  clearTimeout(timer);
  if (tip) tip.hidden = true;
};
const hideSoon = () => {
  clearTimeout(timer);
  timer = setTimeout(hide, 150); // long enough to move the pointer onto the tooltip
};

function ensure() {
  if (tip) return tip;
  // Hidden from screen readers: every target's accessible name already says the same.
  tip = h('div', { class: 'chart-tip', 'aria-hidden': 'true', hidden: true });
  tip.addEventListener('pointerenter', () => clearTimeout(timer));
  tip.addEventListener('pointerleave', hideSoon);
  document.addEventListener('keydown', (e) => e.key === 'Escape' && hide());
  window.addEventListener('scroll', onScroll, { passive: true, capture: true });
  document.body.append(tip);
  return tip;
}

function place(target) {
  const box = target.getBoundingClientRect();
  const half = tip.offsetWidth / 2;
  const x = Math.min(Math.max(box.left + box.width / 2, half + 4), document.documentElement.clientWidth - half - 4);
  const above = box.top - tip.offsetHeight - 6;
  tip.style.setProperty('left', `${Math.round(x - half)}px`);
  tip.style.setProperty('top', `${Math.round(above < 4 ? box.bottom + 6 : above)}px`);
}

/** Focusing a mark can scroll it into view, so a focused mark keeps its tooltip; otherwise scrolling closes it. */
function onScroll() {
  if (!tip.hidden && anchor === document.activeElement) place(anchor);
  else hide();
}

function show(target, lines) {
  ensure();
  clearTimeout(timer);
  anchor = target;
  tip.replaceChildren(...lines.map((line) => h('div', { text: line })));
  tip.hidden = false;
  place(target);
}

/** Show `lines` next to `target` while it is hovered or focused. */
export function addTip(target, lines) {
  target.addEventListener('pointerenter', () => show(target, lines));
  target.addEventListener('focus', () => show(target, lines));
  target.addEventListener('pointerleave', hideSoon);
  target.addEventListener('blur', hide);
}

export { hide as hideTip };

/**
 * Make a set of buttons one tab stop: arrow keys, Home and End move between them.
 * @param {HTMLElement[]} buttons in reading order
 * @param {Record<string, number>} moves how far each arrow key goes
 */
export function roving(buttons, moves = { ArrowLeft: -1, ArrowRight: 1 }) {
  let current = 0;
  const select = (index) => {
    buttons[current].tabIndex = -1;
    current = index;
    buttons[current].tabIndex = 0;
  };
  buttons.forEach((button, i) => {
    button.tabIndex = i === 0 ? 0 : -1;
    button.addEventListener('focus', () => select(i));
    button.addEventListener('keydown', (e) => {
      const to = { ...moves, Home: -buttons.length, End: buttons.length }[e.key];
      if (to === undefined) return;
      e.preventDefault();
      buttons[Math.min(buttons.length - 1, Math.max(0, i + to))].focus();
    });
  });
}
