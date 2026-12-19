// Entry point: wires the UI to state, the wizard and the AI API. Rendering lives in js/render/*, js/chart.js.
import { $, h, say, showError, focusHeading } from './dom.js';
import { state, save, loadState, wipeState } from './state.js';
import { callAI, setSession } from './api.js';
import { addSource, addFiles, loadSample, renderSources, initDropzone, MAX_FILE_BYTES } from './sources.js';
import { renderInsights } from './render/insights.js';
import { renderTables } from './render/timeline.js';
import { renderPlan } from './render/plan.js';
import { renderChat, renderSuggestions } from './render/chat.js';
import { renderStory, shareUrl, downloadMarkdown } from './render/story.js';
import { renderStats } from './stats.js';
import { renderYearGraph, initViewToggle, setYearGraphActive } from './yearGraph.js';
import { initStages, goStage, refreshStages } from './stages.js';
import { icon } from './icons.js';
import { supabase } from './supabaseClient.js';
const MAX_CONTEXT = 10;

/**
 * Run an async job with live status, aria-busy and error handling.
 * @param {string} label progress label
 * @param {() => Promise<HTMLElement|void>} job may return an element to focus when done
 */
async function busy(label, job, btn = document.activeElement) {
  const main = $('main');
  const spin = btn instanceof HTMLButtonElement && btn.id ? btn : null;
  spin?.classList.add('loading');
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
    spin?.classList.remove('loading');
    save();
  }
}

const regenButton = () =>
  h(
    'button',
    { type: 'button', class: state.planStale ? '' : 'secondary', onclick: regeneratePlan },
    icon('refresh', { size: 16 }),
    h('span', { text: 'Regenerate plan' }),
  );

function renderAll() {
  renderSources();
  renderYearGraph();
  renderStats();
  renderTables();
  renderInsights(challenge);
  renderChat();
  renderPlan(regenButton());
  renderStory();
  renderContext();
  refreshStages();
}

// ---- Tasks ----
const analyze = () =>
  busy('Analyzing', async () => {
    const data = await callAI('analyze');
    Object.assign(state, {
      insights: data.insights,
      energy: data.monthlyEnergy,
      coverage: data.coverage ?? [],
      events: data.events ?? [],
      links: data.links ?? [],
      stats: data.stats ?? [],
      plan: data.plan,
      planStale: false,
    });
    renderAll();
    return goStage('see', { focus: false });
  });

const regeneratePlan = () =>
  busy('Regenerating plan', async () => {
    const data = await callAI('plan', { insights: state.insights });
    Object.assign(state, { plan: data.plan, planStale: false });
    $('challenge-result').hidden = true;
    renderPlan(regenButton());
    return goStage('plan', { focus: false });
  });

const challenge = (insight, pushback) =>
  busy('Challenging insight', async () => {
    const data = await callAI('challenge', { insight, pushback });
    const i = state.insights.findIndex((x) => x.id === insight.id);
    const history = [...(insight.history ?? []), { verdict: data.verdict, reasoning: data.reasoning }].slice(-10);
    const after = data.verdict === 'withdrawn' ? null : data.revisedInsight.title;
    if (data.verdict === 'withdrawn') state.insights.splice(i, 1);
    else state.insights[i] = { ...data.revisedInsight, private: insight.private, history };
    state.chat.push({ kind: 'challenge', verdict: data.verdict, reasoning: data.reasoning, before: insight.title, after });
    state.planStale = true;
    renderInsights(challenge);
    renderChat();
    renderPlan(regenButton());
    renderStory();
    const box = $('challenge-result');
    box.replaceChildren(
      h('span', { class: `verdict-badge v-${data.verdict}`, text: `${data.verdict[0].toUpperCase()}${data.verdict.slice(1)}` }),
      h('span', { text: ` ${insight.title} \u2192 ${after ?? 'Withdrawn'}. ` }),
      h('span', { class: 'hint', text: data.reasoning }),
      regenButton(),
    );
    box.hidden = false;
    return box;
  });

const ask = (question) =>
  busy('Asking', async () => {
    const data = await callAI('ask', { question, insights: state.insights });
    state.chat.push({ kind: 'ask', question, answer: data.answer, evidenceIds: data.evidenceIds, sufficiency: data.evidenceSufficiency });
    $('question').value = '';
    renderChat();
    goStage('ask', { focus: false });
    return $('chat-log').querySelector('.bubble-ai:last-child');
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
        { class: 'context-note' },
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

// ---- Init ----
async function init() {
  const { data } = await supabase.auth.getSession();
  if (!data.session) return window.location.replace('/');
  loadState(data.session.user.id);
  setSession(data.session);
  supabase.auth.onAuthStateChange((_e, s) => {
    if (s) setSession(s);
  });
  $('user-email').textContent = data.session.user.email;
  $('signout').addEventListener('click', async () => {
    try {
      await supabase.auth.signOut();
    } finally {
      wipeState(); // even if the network call fails, nothing stays behind in this browser
      window.location.replace('/');
    }
  });

  document.querySelectorAll('input[name=reviewType]').forEach((r) => {
    r.checked = r.value === state.reviewType;
    r.addEventListener('change', () => {
      state.reviewType = r.value;
      save();
    });
  });
  $('load-sample').prepend(icon('sparkles', { size: 16 }));
  $('analyze').prepend(icon('chart', { size: 20 }));
  $('story').prepend(icon('shield', { size: 16 }));
  $('stage-back').prepend(icon('back', { size: 16 }));
  $('stage-next').append(icon('next', { size: 16 }));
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
  $('add-context').addEventListener('click', addContext);
  $('close-paste').addEventListener('click', () => ($('paste-panel').open = false));
  $('add-paste').addEventListener('click', () => {
    const text = $('paste-text').value;
    if (!text.trim()) return;
    if (text.length > MAX_FILE_BYTES) return showError('Pasted text is larger than 1 MB. Please trim it.');
    if (addSource($('paste-name').value || 'pasted.md', text)) {
      $('paste-text').value = '';
      $('paste-panel').open = false;
    }
  });
  $('file-input').addEventListener('change', async (e) => {
    showError('');
    await addFiles([...e.target.files]);
    e.target.value = '';
  });
  initDropzone();
  $('dz-icon').append(icon('upload', { size: 24 }));
  renderSuggestions(ask);
  renderAll();
  initStages((id) => {
    if (id === 'story') renderStory();
    setYearGraphActive(id === 'see');
  });
}
initViewToggle();
init();
