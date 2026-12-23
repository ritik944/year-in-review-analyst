/** App state, kept per browser tab in sessionStorage (see persist.js for what is left out). */
import { snapshot, restore } from './persist.js';

export const MAX_SOURCES = 5;
const STORE_KEY = 'yir-state-v4';
const THEME_KEY = 'yearline-theme'; // the light/dark choice (js/theme.js): not private, so it outlives sign-out

/** Remove everything from localStorage except the theme choice. */
function clearLocal() {
  const theme = localStorage.getItem(THEME_KEY);
  localStorage.clear();
  if (theme) localStorage.setItem(THEME_KEY, theme);
}

/**
 * @typedef {Object} AppState
 * @property {string|null} owner  id of the signed-in user the state belongs to
 * @property {string|null} sessionId  server analysis session to reuse instead of re-sending sources
 * @property {Array} sources  Uploaded/pasted sources {id,name,text,private}
 * @property {Array} insights
 * @property {Array} energy   monthlyEnergy from analyze
 * @property {Array} coverage per-month item counts {month,items,thin}
 * @property {Array} events  dated moments {date,title,kind,evidenceIds} for the year graph
 * @property {Array} links  event lineage {from,to,relation,reason,evidenceIds,strength}
 * @property {Array} shortened sources the last analysis had to shorten {sourceId,entries}
 * @property {Array} stats   per-month numbers {month,journalEntries,meetingHours,spend}
 * @property {Object|null} charts  {days,activity,load,spend} from analyze (see src/charts.js)
 * @property {string[]} sealedSources  ids that were used before and are not given out again (see undoSource.js)
 * @property {string[]} analyzedSources  ids of the sources the analysis on screen came from (see results.js)
 * @property {Array} chat    ask/challenge transcript entries
 * @property {string} stage  current wizard stage id
 * @property {string[]} visited stage ids already opened
 * @property {string} insightFilter  'all' or an insight type
 * @property {string} yearView  preferred yearline view: 'horizon', 'vertical' or 'table'
 * @property {Object|null} plan
 * @property {Object} evidence  evidence id -> {date,text}
 * @property {Object|null} story
 * @property {Object|null} excluded  what the last story left out
 * @property {string} storyPrint  what was private when the story was written (see privacy.js)
 * @property {string[]} storyBasis  ids of the sources the story was written from
 * @property {string[]} context  user corrections (<=10 x 500 chars)
 * @property {string[]} privateEvidenceIds
 * @property {boolean} planStale
 * @property {string} reviewType
 */
/** @returns {AppState} */
export const defaults = () => ({
  owner: null,
  sessionId: null,
  sources: [],
  insights: [],
  energy: [],
  coverage: [],
  events: [],
  links: [],
  stats: [],
  shortened: [],
  charts: null,
  sealedSources: [],
  analyzedSources: [],
  chat: [],
  stage: 'bring',
  visited: [],
  insightFilter: 'all',
  yearView: 'horizon',
  plan: null,
  evidence: {},
  story: null,
  excluded: null,
  storyPrint: '',
  storyBasis: [],
  context: [],
  privateEvidenceIds: [],
  planStale: false,
  reviewType: 'personal',
});

/** @type {AppState} */
export const state = defaults();

/**
 * Load the signed-in user's state for this tab; state saved under another account is discarded.
 * Also removes data that earlier versions kept in localStorage (only the theme choice is kept there now).
 * @param {string} userId
 */
export function loadState(userId) {
  try {
    clearLocal();
    Object.assign(state, restore(sessionStorage.getItem(STORE_KEY), userId), { owner: userId });
  } catch {
    state.owner = userId; // storage disabled: the app still works in memory
  }
}

/** Called after every change the app saves, e.g. to show "unsaved changes". */
export const saveListeners = new Set();

/**
 * Persist state (quota errors are ignored: the app still works in memory).
 * After sign-out there is no owner: an answer that arrives late must not put anything back into storage.
 */
export function save() {
  if (!state.owner) return; // signed out: work that finishes late must not write after the wipe
  saveListeners.forEach((notify) => notify());
  try {
    sessionStorage.setItem(STORE_KEY, JSON.stringify(snapshot(state)));
  } catch {
    /* storage full or disabled */
  }
}

/** Sign-out: wipe everything the app stored in this browser and reset the in-memory state. */
export function wipeState() {
  try {
    sessionStorage.clear();
    clearLocal();
  } catch {
    /* storage disabled */
  }
  for (const key of Object.keys(state)) delete state[key];
  Object.assign(state, defaults());
}
