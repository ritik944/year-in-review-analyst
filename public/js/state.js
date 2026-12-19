/** App state, kept per browser tab in sessionStorage (see persist.js for what is left out). */
import { snapshot, restore } from './persist.js';

const STORE_KEY = 'yir-state-v4';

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
 * @property {Array} stats   per-month numbers {month,journalEntries,meetingHours,spend}
 * @property {Array} chat    ask/challenge transcript entries
 * @property {string} stage  current wizard stage id
 * @property {string[]} visited stage ids already opened
 * @property {string} insightFilter  'all' or an insight type
 * @property {Object|null} plan
 * @property {Object} evidence  evidence id -> {date,text}
 * @property {Object|null} story
 * @property {Object|null} excluded  what the last story left out
 * @property {string[]} context  user corrections (<=10 x 500 chars)
 * @property {string[]} privateEvidenceIds
 * @property {boolean} planStale
 * @property {string} reviewType
 */
/** @returns {AppState} */
const defaults = () => ({
  owner: null,
  sessionId: null,
  sources: [],
  insights: [],
  energy: [],
  coverage: [],
  events: [],
  links: [],
  stats: [],
  chat: [],
  stage: 'bring',
  visited: [],
  insightFilter: 'all',
  plan: null,
  evidence: {},
  story: null,
  excluded: null,
  context: [],
  privateEvidenceIds: [],
  planStale: false,
  reviewType: 'personal',
});

/** @type {AppState} */
export const state = defaults();

/**
 * Load the signed-in user's state for this tab; state saved under another account is discarded.
 * Also removes data that earlier versions kept in localStorage (the app no longer stores anything there).
 * @param {string} userId
 */
export function loadState(userId) {
  try {
    localStorage.clear();
    Object.assign(state, restore(sessionStorage.getItem(STORE_KEY), userId), { owner: userId });
  } catch {
    state.owner = userId; // storage disabled: the app still works in memory
  }
}

/** Persist state (quota errors are ignored: the app still works in memory). */
export function save() {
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
    localStorage.clear();
  } catch {
    /* storage disabled */
  }
  for (const key of Object.keys(state)) delete state[key];
  Object.assign(state, defaults());
}
