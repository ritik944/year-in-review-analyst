// Entry point: wires the UI to state, the wizard and the AI API. Rendering lives in js/render/*, js/chart.js.
import { $, h, say, showError, focusHeading } from './dom.js';
import { state, save, loadState, wipeState } from './state.js';
import { callAI, setSession } from './api.js';
import { addText, addFiles, loadSample, renderSources, initDropzone, MAX_FILE_BYTES } from './sources.js';
import { renderInsights } from './render/insights.js';
import { renderPlan } from './render/plan.js';
import { renderChat, renderSuggestions } from './render/chat.js';
import { renderStory, shareUrl, downloadMarkdown } from './render/story.js';
import { renderStats } from './stats.js';
import { renderCharts } from './render/charts.js';
import { startProgress, painted } from './progress.js';
import { countItems } from './sourceMeta.js';
import { renderYearGraph, initViewToggle, setYearGraphActive } from './yearGraph.js';
import { initStages, goStage, refreshStages } from './stages.js';
import { icon } from './icons.js';
import { initOrganize, analyzeWithOrganizing } from './render/organize.js';
import { basisOf, withBasis } from './results.js';
import { initStaleNote } from './render/stale.js';
import { privacyPrint } from './privacy.js';
import { supabase } from './supabaseClient.js';
import { initConnectors, checkReturn, leaveSignedOut } from './connectors/panel.js';
import { isChatPick } from './connectors/fileExports.js';
import { initVault } from './vaultPanel.js';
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
  renderCharts();
  renderInsights(challenge);
  renderChat();
  renderPlan(regenButton());
  renderStory();
  renderContext();
  refreshStages();
}

// ---- Tasks ----
let analyzing = false; // a second click or Enter must not start (and pay for) a second analysis
const analyze = () =>
  !analyzing &&
  busy('Analyzing', async () => {
    analyzing = true;
    const read = state.sources.map((s) => s.id); // they can change while Claude is working
    const items = state.sources.reduce((n, s) => n + countItems(s.name, s.text), 0);
    const progress = startProgress([`Reading your sources (${items} items)`, 'Waiting for Claude', 'Drawing your year']);
    try {
      progress.next();
      await painted();
      progress.next();
      const data = await callAI('analyze');
      progress.next();
      await painted();
      Object.assign(state, {
        analyzedSources: read,
        insights: data.insights.map((i) => withBasis(i, read)),
        energy: data.monthlyEnergy.map((m) => withBasis(m, read)),
        coverage: data.coverage ?? [],
        events: data.events ?? [],
        links: data.links ?? [],
        stats: data.stats ?? [],
        shortened: data.shortened ?? [],
        charts: data.days ? { days: data.days, activity: data.activity, load: data.load, spend: data.spend } : null,
        plan: { ...data.plan, basis: read },
        planStale: false,
      });
      renderAll();
      return goStage('see', { focus: false });
    } finally {
      analyzing = false;
      progress.end();
    }
  });

const regeneratePlan = () =>
  busy('Regenerating plan', async () => {
    const read = state.sources.map((s) => s.id);
    const data = await callAI('plan', { insights: state.insights });
    Object.assign(state, { plan: { ...data.plan, basis: read }, planStale: false });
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
    // The new wording still comes from what the old one rested on, also where it no longer cites it.
    const basis = [...new Set(basisOf(insight))];
    if (data.verdict === 'withdrawn') state.insights.splice(i, 1);
    else state.insights[i] = { ...data.revisedInsight, basis, private: insight.private, history };
    state.chat.push({ kind: 'challenge', verdict: data.verdict, reasoning: data.reasoning, before: insight.title, after, basis });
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
    const read = state.sources.map((s) => s.id);
    const data = await callAI('ask', { question, insights: state.insights });
    const { answer, evidenceIds, evidenceSufficiency: sufficiency } = data;
    state.chat.push(withBasis({ kind: 'ask', question, answer, evidenceIds, sufficiency }, read));
    $('question').value = '';
    renderChat();
    goStage('ask', { focus: false });
    return $('chat-log').querySelector('.bubble-ai:last-child');
  });

const makeStory = () =>
  busy('Generating story', async () => {
    const storyPrint = privacyPrint(); // what was private when it was asked for
    const storyBasis = state.sources.filter((s) => !s.private).map((s) => s.id);
    const { title, sections, excluded } = await callAI('story', { insights: state.insights });
    // Only the story itself: it is what the share link carries.
    Object.assign(state, { story: { title, sections }, excluded: excluded ?? null, storyPrint, storyBasis });
    $('share-url').textContent = '';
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
  if (!data.session) return leaveSignedOut();
  const back = await checkReturn(data.session);
  if (!back) return;
  loadState(data.session.user.id);
  setSession(data.session);
  supabase.auth.onAuthStateChange((_e, s) => {
    if (s && s.user.id === data.session.user.id) setSession(s); // never another account's token, e.g. one broadcast by another tab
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
  initOrganize(analyze);
  initStaleNote(analyzeWithOrganizing);
  $('analyze').addEventListener('click', analyzeWithOrganizing);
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
    if (addText($('paste-name').value || 'pasted.md', text)) {
      $('paste-text').value = '';
      $('paste-panel').open = false;
    }
  });
  $('file-input').addEventListener('change', async (e) => {
    showError('');
    await addFiles([...e.target.files], isChatPick());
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
  initConnectors(data.session, back);
  initVault({ user: data.session.user, onRestore: showRestored });
}

/** Redraw everything after a saved year replaced the state. */
function showRestored() {
  document.querySelectorAll('input[name=reviewType]').forEach((r) => (r.checked = r.value === state.reviewType));
  $('challenge-result').hidden = true;
  $('share-url').textContent = '';
  renderAll();
  goStage(state.stage, { focus: false });
}
initViewToggle();
init();
