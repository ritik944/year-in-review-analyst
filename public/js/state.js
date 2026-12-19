/** App state persisted in localStorage. */
const STORE_KEY = 'yir-state-v3';

/**
 * @typedef {Object} AppState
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
/** @type {AppState} */
export const state = Object.assign(
  {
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
  },
  safeParse(localStorage.getItem(STORE_KEY)),
);

function safeParse(raw) {
  try {
    return JSON.parse(raw ?? '{}') ?? {};
  } catch {
    return {};
  }
}

/** Persist state (quota errors are ignored: the app still works in memory). */
export function save() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(state));
  } catch {
    /* storage full or disabled */
  }
}
