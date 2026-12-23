// Classic script, loaded in <head> so the saved light/dark choice applies before first paint. It sets
// data-theme on <html> (see styles.css) and wires the header switch on pages that have one.
(() => {
  const KEY = 'yearline-theme'; // the only thing the app keeps in localStorage
  const choiceOf = (value) => (value === 'light' || value === 'dark' ? value : 'system');
  const apply = (choice) => {
    if (choice === 'system') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = choice;
  };
  let saved = 'system';
  try {
    saved = choiceOf(localStorage.getItem(KEY));
  } catch {
    /* storage disabled: follow the system */
  }
  apply(saved);
  document.addEventListener('DOMContentLoaded', () => {
    const select = document.getElementById('theme');
    if (!select) return;
    select.value = saved;
    select.addEventListener('change', () => {
      apply(select.value);
      try {
        if (select.value === 'system') localStorage.removeItem(KEY);
        else localStorage.setItem(KEY, select.value);
      } catch {
        /* storage disabled: the choice lasts until the page is left */
      }
    });
  });
})();
