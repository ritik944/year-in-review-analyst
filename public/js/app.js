// Entry point: wires the UI to state and the AI API. All rendering lives in js/render/*.
import { $, h, say, showError, focusHeading } from './dom.js';
import { state, save } from './state.js';
import { callAI, setSession } from './api.js';
import { addSource, addFiles, loadSample, renderSources, MAX_FILE_BYTES } from './sources.js';
import { renderInsights } from './render/insights.js';
import { renderTimeline } from './render/timeline.js';
import { renderPlan } from './render/plan.js';
import { renderStory, shareUrl, downloadMarkdown } from './render/story.js';
import { evidenceChips } from './render/chips.js';

const { supabaseUrl, supabaseAnonKey } = window.APP_CONFIG;
const supabase = window.supabase.createClient(supabaseUrl, supabaseAnonKey);
const MAX_CONTEXT = 10;

/**
 * Run an async job with live status, aria-busy and error handling.
 * @param {string} label progress label
 * @param {() => Promise<HTMLElement|void>} job may return an element to focus when done
 */
async function busy(label, job) {
  const main = $('main');
  say(`${label}...`);
  showError('');
  main.setAttribute('aria-busy', 'true');
  try {
    const focusTarget = await job();
    say(`${label}: done.`);
    focusHeading(focusTarget);
  } catch (err) {
    showError(`${label} failed: ${err.message}`);
    say('');
  } finally {
    main.setAttribute('aria-busy', 'false');
    save();
  }
}

function regenButton() {
  return h('button', { type: 'button', class: 'secondary', onclick: regeneratePlan, text: 'Regenerate plan' });
}

function renderAll() {
  renderSources();
  renderTimeline();
  renderInsights(challenge);
  renderPlan(regenButton());
  renderStory();
  renderContext();
}

// ---- Tasks ----
const analyze = () =>
  busy('Analyzing', async () => {
    const data = await callAI('analyze');
    Object.assign(state, {
      insights: data.insights,
      energy: data.monthlyEnergy,
      coverage: data.coverage ?? [],
      plan: data.plan,
      planStale: false,
    });
    renderAll();
    return $('h-insights');
  });

const regeneratePlan = () =>
  busy('Regenerating plan', async () => {
    const data = await callAI('plan', { insights: state.insights });
    Object.assign(state, { plan: data.plan, planStale: false });
    $('challenge-result').replaceChildren();
    renderPlan(regenButton());
    return $('h-plan');
  });

const challenge = (insight, pushback) =>
  busy('Challenging insight', async () => {
    const data = await callAI('challenge', { insight, pushback });
    const i = state.insights.findIndex((x) => x.id === insight.id);
    const history = [...(insight.history ?? []), { verdict: data.verdict, reasoning: data.reasoning }].slice(-10);
    if (data.verdict === 'withdrawn') state.insights.splice(i, 1);
    else state.insights[i] = { ...data.revisedInsight, private: insight.private, history };
    state.planStale = true;
    renderInsights(challenge);
    renderPlan(regenButton());
    $('challenge-result').replaceChildren(h('span', { text: `Verdict: ${data.verdict}. ${data.reasoning} ` }), regenButton());
    return $('challenge-result').closest('section').querySelector('h2');
  });

const ask = (question) =>
  busy('Asking', async () => {
    const data = await callAI('ask', { question, insights: state.insights });
    const title = h('h4', { text: 'Answer' });
    $('answer').replaceChildren(
      title,
      h('p', { text: data.answer }),
      h('p', { class: data.evidenceSufficiency === 'thin' ? 'thin' : 'hint', text: `Evidence sufficiency: ${data.evidenceSufficiency}` }),
      evidenceChips(data.evidenceIds),
    );
    return title;
  });

const makeStory = () =>
  busy('Generating story', async () => {
    const { excluded, ...story } = await callAI('story', { insights: state.insights });
    Object.assign(state, { story, excluded: excluded ?? null });
    renderStory();
    return $('story-title');
  });

async function copyLink() {
  const url = shareUrl();
  $('share-url').textContent = url;
  try {
    await navigator.clipboard.writeText(url);
    say('Share link copied.');
  } catch {
    say('Copy failed; select the link below manually.');
  }
}

// ---- Context notes ----
function renderContext() {
  $('context-list').replaceChildren(
    ...state.context.map((note, i) =>
      h(
        'li',
        {},
        h('span', { text: note }),
        h('button', {
          type: 'button',
          class: 'secondary',
          'aria-label': `Remove note ${i + 1}`,
          onclick: () => {
            state.context.splice(i, 1);
            state.planStale = state.planStale || Boolean(state.plan);
            save();
            renderAll();
            $('context-text').focus();
          },
          text: 'Remove',
        }),
      ),
    ),
  );
}

function addContext() {
  const note = $('context-text').value.trim().slice(0, 500);
  if (!note) return;
  if (state.context.length >= MAX_CONTEXT) return showError(`You can add up to ${MAX_CONTEXT} notes. Remove one first.`);
  state.context.push(note);
  state.planStale = Boolean(state.plan);
  $('context-text').value = '';
  save();
  showError('');
  renderAll();
  say('Context note added. It will be used in every request.');
}

// ---- Step navigation: mark the section in view ----
function trackSteps() {
  const links = [...document.querySelectorAll('.steps a')];
  const mark = (id) =>
    links.forEach((a) => (a.dataset.step === id ? a.setAttribute('aria-current', 'step') : a.removeAttribute('aria-current')));
  links.forEach((a) => a.addEventListener('click', () => mark(a.dataset.step)));
  if (!('IntersectionObserver' in window)) return;
  const io = new IntersectionObserver((entries) => entries.forEach((e) => e.isIntersecting && mark(e.target.id)), {
    rootMargin: '-30% 0px -60% 0px',
  });
  links.forEach((a) => io.observe($(a.dataset.step)));
}

// ---- Init ----
async function init() {
  const { data } = await supabase.auth.getSession();
  if (!data.session) return window.location.replace('/');
  setSession(data.session);
  supabase.auth.onAuthStateChange((_e, s) => {
    if (s) setSession(s);
  });
  $('user-email').textContent = data.session.user.email;
  $('signout').addEventListener('click', async () => {
    await supabase.auth.signOut();
    window.location.replace('/');
  });

  document.querySelectorAll('input[name=reviewType]').forEach((r) => {
    r.checked = r.value === state.reviewType;
    r.addEventListener('change', () => {
      state.reviewType = r.value;
      save();
    });
  });
  $('load-sample').addEventListener('click', () =>
    busy('Loading sample', async () => {
      await loadSample();
      renderSources();
    }),
  );
  $('analyze').addEventListener('click', analyze);
  $('story').addEventListener('click', makeStory);
  $('copy-link').addEventListener('click', copyLink);
  $('download-md').addEventListener('click', () => state.story && downloadMarkdown(state.story));
  $('ask').addEventListener('click', () => $('question').value.trim() && ask($('question').value.trim()));
  $('question').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.value.trim()) ask(e.target.value.trim());
  });
  $('suggest').addEventListener('click', () => {
    $('question').value = 'Which months drained me most, and why?';
    ask($('question').value);
  });
  $('add-context').addEventListener('click', addContext);
  $('add-paste').addEventListener('click', () => {
    const text = $('paste-text').value;
    if (!text.trim()) return;
    if (text.length > MAX_FILE_BYTES) return showError('Pasted text is larger than 1 MB. Please trim it.');
    if (addSource($('paste-name').value || 'pasted.md', text)) $('paste-text').value = '';
  });
  $('file-input').addEventListener('change', async (e) => {
    showError('');
    await addFiles([...e.target.files]);
    e.target.value = '';
  });
  trackSteps();
  renderAll();
}
init();
