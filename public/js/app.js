// All AI/user text is rendered with textContent, never innerHTML.
const { supabaseUrl, supabaseAnonKey } = window.APP_CONFIG;
const supabase = window.supabase.createClient(supabaseUrl, supabaseAnonKey);
const STORE_KEY = 'yir-state-v1';
const SAMPLES = [
  { name: 'journal-2026.md', url: '/sample/journal-2026.md', private: false },
  { name: 'expenses-2026.csv', url: '/sample/expenses-2026.csv', private: false },
  { name: 'private-notes-2026.md', url: '/sample/private-notes-2026.md', private: true },
];

const $ = (id) => document.getElementById(id);
const state = Object.assign(
  { sources: [], insights: [], energy: [], plan: null, evidence: {}, story: null },
  JSON.parse(localStorage.getItem(STORE_KEY) ?? '{}'),
);
let session = null;

function h(tag, props = {}, ...kids) {
  const node = document.createElement(tag);
  const { text, ...attrs } = props;
  if (text != null) node.textContent = text;
  Object.entries(attrs).forEach(([k, v]) => (k.startsWith('on') ? node.addEventListener(k.slice(2), v) : node.setAttribute(k, v)));
  node.append(...kids);
  return node;
}
const say = (msg) => ($('status').textContent = msg);
const save = () => localStorage.setItem(STORE_KEY, JSON.stringify(state));
const reviewType = () => document.querySelector('input[name=reviewType]:checked').value;

async function api(task, body) {
  const res = await fetch('/api/ai', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
    body: JSON.stringify({ task, reviewType: reviewType(), sources: state.sources, ...body }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error ?? 'Request failed');
  Object.assign(state.evidence, data.evidence);
  return data;
}

/** Run an async job with busy/status feedback. */
async function busy(label, job) {
  say(`${label}...`);
  $('insights-section').setAttribute('aria-busy', 'true');
  try {
    await job();
    say(`${label}: done.`);
  } catch (err) {
    say(`Error: ${err.message}`);
  } finally {
    $('insights-section').setAttribute('aria-busy', 'false');
    save();
  }
}

// ---- Sources ----
function addSource(name, text, isPrivate = false) {
  if (state.sources.length >= 5) return say('Maximum of 5 sources.');
  const used = new Set(state.sources.map((s) => s.id));
  const id = Array.from({ length: 5 }, (_, i) => `S${i + 1}`).find((x) => !used.has(x));
  state.sources.push({ id, name, text: text.slice(0, 200_000), private: isPrivate });
  renderSources();
  save();
}

function renderSources() {
  $('sources').replaceChildren(
    ...state.sources.map((s) =>
      h('li', {},
        h('span', { text: `${s.id}: ${s.name} (${s.text.length} chars) ` }),
        h('label', {}, h('input', { type: 'checkbox', ...(s.private ? { checked: '' } : {}), onchange: (e) => { s.private = e.target.checked; save(); } }), ' Private'),
        h('button', { class: 'secondary', 'aria-label': `Remove ${s.name}`, onclick: () => { state.sources = state.sources.filter((x) => x !== s); renderSources(); save(); } }, 'Remove'),
      ),
    ),
  );
}

async function loadSample() {
  state.sources = [];
  for (const s of SAMPLES) addSource(s.name, await (await fetch(s.url)).text(), s.private);
  say('Sample year loaded. The therapy notes are pre-marked Private.');
}

// ---- Rendering AI output ----
function evidenceChips(ids, target) {
  return h('div', { class: 'chips' }, ...ids.map((id) =>
    h('button', { class: 'chip', 'aria-expanded': 'false', onclick: (e) => {
      const open = e.currentTarget.getAttribute('aria-expanded') === 'true';
      e.currentTarget.setAttribute('aria-expanded', String(!open));
      const ev = state.evidence[id];
      target.replaceChildren(...(open ? [] : [h('p', { class: 'evidence-line', text: `${id} (${ev?.date ?? 'undated'}): ${ev?.text ?? 'source line unavailable'}` })]));
    } }, id)));
}

function insightCard(insight) {
  const detail = h('div', { 'aria-live': 'polite' });
  const challengeBox = h('div', { hidden: '' },
    h('label', { for: `pb-${insight.id}` }, 'Your pushback'),
    h('textarea', { id: `pb-${insight.id}`, rows: '3' }),
    h('button', { onclick: () => challenge(insight, challengeBox.querySelector('textarea').value) }, 'Submit challenge'));
  const thin = insight.evidenceIds.length < 2 || insight.evidenceNote.startsWith('Thin');
  return h('article', { class: 'insight' },
    h('p', {}, h('span', { class: 'badge', text: insight.type.replace('_', ' ') }), h('span', { class: `badge ${insight.confidence}`, text: `Confidence: ${insight.confidence}` })),
    h('h3', { text: insight.title }),
    h('p', { text: insight.explanation }),
    thin || insight.evidenceNote ? h('p', { class: thin ? 'thin' : 'hint', text: insight.evidenceNote }) : '',
    evidenceChips(insight.evidenceIds, detail), detail,
    h('div', { class: 'row' },
      h('label', {}, h('input', { type: 'checkbox', ...(insight.private ? { checked: '' } : {}), onchange: (e) => { insight.private = e.target.checked; save(); } }), ' Private (exclude from story)'),
      h('button', { class: 'secondary', onclick: () => { challengeBox.hidden = !challengeBox.hidden; } }, 'Challenge')),
    challengeBox);
}

function render() {
  renderSources();
  $('insights').replaceChildren(...state.insights.map(insightCard));
  $('energy').replaceChildren(...state.energy.map((m) => {
    const detail = h('div');
    return h('li', {}, h('strong', { class: m.level, text: `${m.month}: ${m.level}` }), h('span', { text: ` - ${m.reason}` }), evidenceChips(m.evidenceIds, detail), detail);
  }));
  renderPlan();
  if (state.story) renderStory();
}

function renderPlan() {
  const plan = state.plan;
  if (!plan) return $('plan').replaceChildren(h('p', { class: 'hint', text: 'Run an analysis to see a plan.' }));
  $('plan').replaceChildren(
    ...plan.goals.map((g) => h('div', { class: 'insight' },
      h('h3', { text: g.title }), h('p', { text: g.why }),
      h('p', { class: 'hint', text: `Linked insights: ${g.linkedInsightIds.join(', ') || 'none'}` }),
      h('ul', {}, ...g.quarterlyMilestones.map((q) => h('li', { text: q }))),
      h('p', { text: `Why this is realistic: ${g.realisticBecause}` }))),
    h('h3', { text: 'Stop doing' }), h('ul', {}, ...plan.stopDoing.map((s) => h('li', { text: s }))));
}

// ---- Tasks ----
const analyze = () => busy('Analyzing', async () => {
  const data = await api('analyze', {});
  Object.assign(state, { insights: data.insights, energy: data.monthlyEnergy, plan: data.plan });
  render();
});

async function challenge(insight, pushback) {
  await busy('Challenging insight', async () => {
    const data = await api('challenge', { insight, pushback });
    const i = state.insights.findIndex((x) => x.id === insight.id);
    if (data.verdict === 'withdrawn') state.insights.splice(i, 1);
    else state.insights[i] = { ...data.revisedInsight, private: insight.private };
    render();
    $('challenge-result').textContent = `Verdict: ${data.verdict}. ${data.reasoning}`;
  });
}

const ask = (question) => busy('Asking', async () => {
  const data = await api('ask', { question, insights: state.insights });
  const detail = h('div');
  $('answer').replaceChildren(
    h('p', { text: data.answer }),
    h('p', { class: data.evidenceSufficiency === 'thin' ? 'thin' : 'hint', text: `Evidence sufficiency: ${data.evidenceSufficiency}` }),
    evidenceChips(data.evidenceIds, detail), detail);
});

function renderStory() {
  $('story-out').replaceChildren(h('h3', { text: state.story.title }),
    ...state.story.sections.flatMap((s) => [h('h4', { text: s.heading }), h('p', { text: s.body })]));
  $('copy-link').disabled = false;
}

const makeStory = () => busy('Generating story', async () => {
  state.story = await api('story', { insights: state.insights });
  renderStory();
});

function shareUrl() {
  const bytes = new TextEncoder().encode(JSON.stringify(state.story));
  const b64 = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${window.location.origin}/share.html#${b64}`;
}

async function copyLink() {
  const url = shareUrl();
  $('share-url').textContent = url;
  try { await navigator.clipboard.writeText(url); say('Share link copied.'); } catch { say('Copy failed; select the link below manually.'); }
}

// ---- Init ----
async function init() {
  const { data } = await supabase.auth.getSession();
  if (!data.session) return window.location.replace('/');
  session = data.session;
  supabase.auth.onAuthStateChange((_e, s) => { if (s) session = s; });
  $('user-email').textContent = session.user.email;
  $('signout').addEventListener('click', async () => { await supabase.auth.signOut(); window.location.replace('/'); });
  $('load-sample').addEventListener('click', () => busy('Loading sample', loadSample));
  $('analyze').addEventListener('click', analyze);
  $('story').addEventListener('click', makeStory);
  $('copy-link').addEventListener('click', copyLink);
  $('ask').addEventListener('click', () => $('question').value.trim() && ask($('question').value.trim()));
  $('suggest').addEventListener('click', () => { $('question').value = 'Which months drained me most, and why?'; ask($('question').value); });
  $('add-paste').addEventListener('click', () => { if ($('paste-text').value.trim()) { addSource($('paste-name').value || 'pasted.md', $('paste-text').value); $('paste-text').value = ''; } });
  $('file-input').addEventListener('change', async (e) => {
    for (const f of e.target.files) addSource(f.name, await f.text());
    e.target.value = '';
  });
  render();
}
init();
