// @ts-check
import { reviewedYear } from '../prompts.js';

/** Deterministic fixtures that cite real evidence ids from the input (stable E2E). */

const pick = (items, re, limit = 4) =>
  items
    .filter((i) => re.test(i.text))
    .slice(0, limit)
    .map((i) => i.id);
const firstIds = (items, n) => items.slice(0, n).map((i) => i.id);
const monthName = (m) => new Date(`${m}-01T00:00:00Z`).toLocaleString('en', { month: 'long', timeZone: 'UTC' });

function analyze({ items, stats }) {
  const months = Object.keys(stats).sort();
  const thinMonth = [...months].sort((a, b) => stats[a].entries - stats[b].entries)[0];
  const drainRe = /meeting|late night|exhaust|drain|tired|overwhelm|burn|takeout|delivery/i;
  const energyIds = (m) =>
    items
      .filter((i) => i.month === m && drainRe.test(i.text))
      .slice(0, 3)
      .map((i) => i.id);
  const summerIds = items
    .filter((i) => ['07', '08', '09'].includes(i.month?.slice(5)))
    .slice(0, 3)
    .map((i) => i.id);
  const insights = [
    {
      id: 'I1',
      type: 'pattern',
      title: 'Meeting overload and late nights precede low-energy stretches',
      explanation: 'Entries mentioning back-to-back meetings and late nights cluster in the months that read as draining.',
      evidenceIds: pick(items, drainRe),
      confidence: 'high',
      evidenceNote: 'Several dated entries agree.',
    },
    {
      id: 'I2',
      type: 'turning_point',
      title: 'The June role change shifted the tone of the year',
      explanation: 'Entries around the role change describe new scope and a different relationship with work.',
      evidenceIds: pick(items, /role|promot|lead/i),
      confidence: 'medium',
      evidenceNote: 'Two or more entries describe the change.',
    },
    {
      id: 'I3',
      type: 'blind_spot',
      title: 'No time off from July to September',
      explanation: 'Entries across summer show continuous work with no break logged.',
      evidenceIds: summerIds,
      confidence: 'medium',
      evidenceNote: 'Absence of evidence is not proof; no break was logged in these sources.',
    },
    {
      id: 'I4',
      type: 'highlight',
      title: thinMonth ? `${monthName(thinMonth)} is barely documented` : 'Sparse records in some months',
      explanation: 'Very little was recorded for this month, so any conclusion about it would be a guess.',
      evidenceIds: items
        .filter((i) => i.month === thinMonth)
        .slice(0, 1)
        .map((i) => i.id),
      confidence: 'high',
      evidenceNote: '',
    },
  ].map((i) => (i.evidenceIds.length ? i : { ...i, evidenceIds: firstIds(items, 2) }));
  const monthlyEnergy = months.map((m) => {
    const drained = energyIds(m).length >= 2;
    return {
      month: m,
      level: drained ? 'drained' : stats[m].entries === 1 ? 'neutral' : 'energized',
      reason: drained ? 'Entries describe meeting load, late nights or stress.' : 'No strong drain signals in the entries.',
      evidenceIds: energyIds(m).length
        ? energyIds(m)
        : firstIds(
            items.filter((i) => i.month === m),
            2,
          ),
    };
  });
  const dated = items.filter((i) => i.month && !i.cont).map((i) => ({ ...i, date: i.date ?? i.month }));
  const firstOf = (re) => dated.find((i) => re.test(i.text));
  const eventSpecs = [
    ['turning_point', /role|promot|lead/i, 'Role change'],
    ['high', /shipped|proud|energi|great|launch/i, 'A high point'],
    ['low', /exhaust|drain|late night|overwhelm|burn|tired/i, 'A low point'],
    ['milestone', /course|finished|completed|trip|vacation|holiday/i, 'A milestone'],
  ];
  const events = eventSpecs.flatMap(([kind, re, title]) => {
    const hit = firstOf(re);
    return hit ? [{ date: hit.date, title, kind, evidenceIds: [hit.id] }] : [];
  });
  // Deterministic lineage: chain consecutive events (stable ids E1.. in date order); alternate evidence depth.
  const sorted = events.sort((a, b) => a.date.localeCompare(b.date)).map((e, n) => ({ ...e, id: `E${n + 1}` }));
  const relations = ['led_to', 'contributed_to', 'recovered_from', 'enabled'];
  const links = sorted.slice(1).map((to, n) => {
    const from = sorted[n];
    const ids = [...new Set([...from.evidenceIds, ...to.evidenceIds])];
    return {
      from: from.id,
      to: to.id,
      relation: relations[n % relations.length],
      reason: `${from.title} shaped what followed in ${to.title}.`.slice(0, 90),
      evidenceIds: n % 2 === 0 ? ids : ids.slice(0, 1),
    };
  });
  return {
    insights,
    monthlyEnergy,
    events: sorted,
    links,
    plan: {
      goals: [
        {
          title: 'Protect two meeting-free days a week',
          why: 'Meeting overload tracks with drained months.',
          linkedInsightIds: ['I1'],
          quarterlyMilestones: ['Q1: block focus days', 'Q2: review calendar load', 'Q3: hold the line before summer', 'Q4: retrospective'],
          realisticBecause: 'It changes calendar defaults rather than adding new work.',
        },
        {
          title: 'Take a real break each quarter',
          why: 'No time off was logged in summer.',
          linkedInsightIds: ['I3'],
          quarterlyMilestones: ['Q1: book dates', 'Q2: one long weekend', 'Q3: one week off', 'Q4: one week off'],
          realisticBecause: 'Booked in advance, one week at a time.',
        },
      ],
      stopDoing: ['Scheduling late-night deadline pushes', 'Saying yes to meetings without an agenda'],
    },
  };
}

function ask({ question, items, insights }) {
  const source = insights.find((i) => i.id === 'I1') ?? insights[0];
  const evidenceIds = source?.evidenceIds?.length ? source.evidenceIds : firstIds(items, 2);
  return {
    answer: `Based on the cited entries (question: "${question.slice(0, 80)}"), the most draining stretches coincide with meeting overload and late nights. Months with only a handful of entries cannot be judged reliably.`,
    evidenceIds,
    evidenceSufficiency: evidenceIds.length >= 3 ? 'sufficient' : 'partial',
  };
}

function challenge({ insight, pushback }) {
  return {
    verdict: 'revised',
    reasoning: `Your pushback ("${pushback.slice(0, 80)}") is partly fair: the evidence supports the pattern but not its full strength, so confidence is lowered.`,
    revisedInsight: {
      ...insight,
      confidence: 'medium',
      explanation: `${insight.explanation} (Revised after challenge: treat as likely, not certain.)`,
      evidenceNote: 'Revised after user challenge.',
    },
  };
}

function plan({ insights }) {
  const ids = insights.map((i) => i.id);
  return {
    plan: {
      goals: ids.slice(0, 2).map((id, n) => ({
        title: `Address insight ${id}`,
        why: 'Regenerated from your current insights and context notes.',
        linkedInsightIds: [id],
        quarterlyMilestones: ['Q1: set a baseline', 'Q2: first change', 'Q3: review', 'Q4: retrospective'],
        realisticBecause: `Goal ${n + 1} is small and scheduled, not extra workload.`,
      })),
      stopDoing: ['Committing to goals without a review date'],
    },
  };
}

function story({ insights, coverage }) {
  const year = reviewedYear({ coverage });
  return {
    title: year ? `My ${year} in review` : 'My year in review',
    sections: [
      { heading: 'The shape of the year', body: 'A year of growth with real costs, told honestly.' },
      ...insights.slice(0, 4).map((i) => ({ heading: i.title, body: i.explanation })),
      { heading: 'Looking ahead', body: `${year ? `In ${year + 1}` : 'Next year'}: fewer meetings, real breaks, and clearer records.` },
    ],
  };
}

const WRITTEN =
  /\b(\d{1,2}) (January|February|March|April|May|June|July|August|September|October|November|December) (\d{4})\b|\b\d{4}-\d{2}-\d{2}\b/;
const IN_MONTH = /\bin (January|February|March|April|May|June|July|August|September|October|November|December)\b/;
const numberOf = (name) => new Date(`${name} 1, 2000`).getMonth() + 1;
const two = (n) => String(n).padStart(2, '0');

/** One segment per paragraph: its written date, else an "in April" month, else unplaced. */
function organize({ lines, modified }) {
  const paragraphs = [];
  let open = false;
  for (const line of lines) {
    if (!line.text.trim()) open = false;
    else if (open) paragraphs[paragraphs.length - 1].push(line);
    else {
      paragraphs.push([line]);
      open = true;
    }
  }
  let year = modified?.slice(0, 4) ?? '2026';
  const segments = paragraphs.map((p) => {
    const text = p.map((l) => l.text).join('\n');
    const segment = {
      startLine: p[0].n,
      endLine: p[p.length - 1].n,
      title: p[0].text
        .replace(/[#[\]]/g, '')
        .trim()
        .split(/\s+/)
        .slice(0, 6)
        .join(' '),
      date: null,
      month: null,
      basis: 'unknown',
      dateQuote: '',
    };
    const written = WRITTEN.exec(text);
    const month = IN_MONTH.exec(text);
    if (written) {
      const date = written[1] ? `${written[3]}-${two(numberOf(written[2]))}-${two(written[1])}` : written[0];
      year = date.slice(0, 4);
      return { ...segment, date, basis: 'explicit', dateQuote: written[0] };
    }
    if (month) return { ...segment, month: `${year}-${two(numberOf(month[1]))}`, basis: 'explicit', dateQuote: month[0] };
    return segment;
  });
  return { segments };
}

const TASKS = { analyze, ask, challenge, plan, story, organize };
/** @type {(task: import('../schemas.js').Task|'organize', ctx: any) => Promise<any>} */
export const generate = async (task, ctx) => TASKS[task](ctx);
