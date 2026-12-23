// Step-by-step progress for slow work. Only real steps are shown, with the seconds spent on the current one;
// there is no percentage. Each step is announced once; the ticking seconds are hidden from screen readers.
import { $, h, say } from './dom.js';
import { icon } from './icons.js';

/** Let the browser paint the current step before a long synchronous one starts. A hidden tab gets no frames. */
export const painted = () =>
  new Promise((resolve) => {
    requestAnimationFrame(() => setTimeout(resolve));
    setTimeout(resolve, 100);
  });

/**
 * Show a list of steps in `host`. The first `next()` starts the first step; each later one finishes the
 * current step and starts the following one. Call `end()` when the work is over, whether it worked or not.
 * @param {string[]} labels
 * @param {HTMLElement} [host]
 */
export function startProgress(labels, host = $('progress')) {
  let current = -1;
  let timer;
  const items = labels.map((label) =>
    h(
      'li',
      { class: 'progress-step' },
      h('span', { class: 'progress-mark', 'aria-hidden': 'true' }),
      h('span', { text: label }),
      h('span', { class: 'sr-only progress-state', text: ' (waiting)' }),
      h('span', { class: 'progress-time', 'aria-hidden': 'true' }),
    ),
  );
  host.replaceChildren(h('ol', { class: 'plain', 'aria-label': 'Progress' }, ...items));
  host.hidden = false;

  const set = (item, status, text) => {
    item.dataset.status = status;
    item.querySelector('.progress-state').textContent = ` (${text})`;
  };
  return {
    next() {
      clearInterval(timer);
      const done = items[current];
      if (done) {
        set(done, 'done', 'done');
        done.querySelector('.progress-mark').replaceChildren(icon('check', { size: 16 }));
      }
      const item = items[++current];
      if (!item) return;
      set(item, 'current', 'in progress');
      say(`Step ${current + 1} of ${labels.length}: ${labels[current]}`);
      const started = Date.now();
      timer = setInterval(() => {
        item.querySelector('.progress-time').textContent = `${Math.round((Date.now() - started) / 1000)} s`;
      }, 1000);
    },
    end() {
      clearInterval(timer);
      host.replaceChildren();
      host.hidden = true;
    },
  };
}
