// @ts-check
import { z } from 'zod';

const evidenceIds = z.array(z.string()).default([]);
const confidence = z.enum(['high', 'medium', 'low']);

export const InsightSchema = z.object({
  id: z.string(),
  type: z.enum(['pattern', 'turning_point', 'blind_spot', 'highlight']),
  title: z.string(),
  explanation: z.string(),
  evidenceIds,
  confidence,
  evidenceNote: z.string().default(''),
  private: z.boolean().optional(),
});

export const PlanSchema = z.object({
  goals: z.array(
    z.object({
      title: z.string(),
      why: z.string(),
      linkedInsightIds: z.array(z.string()).default([]),
      quarterlyMilestones: z.array(z.string()),
      realisticBecause: z.string(),
    }),
  ),
  stopDoing: z.array(z.string()),
});

export const EVENT_KINDS = ['turning_point', 'high', 'low', 'milestone'];

/** A key dated moment shown on the year graph. Each must cite evidence. */
export const EventSchema = z.object({
  /** YYYY-MM when the evidence gives only a month. */
  date: z.string().regex(/^\d{4}-\d{2}(-\d{2})?$/),
  title: z.string().max(60),
  kind: z.enum(EVENT_KINDS),
  evidenceIds,
  /** Stable id (E1..E12); assigned in code when the model omits it. */
  id: z.string().optional(),
});

export const LINK_RELATIONS = ['led_to', 'contributed_to', 'recovered_from', 'enabled'];

/** A cause -> effect link between two events (forward in time). Strength is set in code. */
export const LinkSchema = z.object({
  from: z.string(),
  to: z.string(),
  relation: z.enum(LINK_RELATIONS),
  reason: z.string(),
  evidenceIds,
});

export const AnalyzeOutput = z.object({
  insights: z.array(InsightSchema),
  monthlyEnergy: z.array(
    z.object({
      month: z.string(),
      level: z.enum(['drained', 'neutral', 'energized']),
      reason: z.string(),
      evidenceIds,
    }),
  ),
  events: z.array(EventSchema).default([]),
  links: z.array(LinkSchema).default([]),
  plan: PlanSchema,
});

export const PlanOutput = z.object({ plan: PlanSchema });

export const AskOutput = z.object({
  answer: z.string(),
  evidenceIds,
  evidenceSufficiency: z.enum(['sufficient', 'partial', 'thin']),
});

export const ChallengeOutput = z.object({
  verdict: z.enum(['upheld', 'revised', 'withdrawn']),
  reasoning: z.string(),
  revisedInsight: InsightSchema,
});

export const StoryOutput = z.object({
  title: z.string(),
  sections: z.array(z.object({ heading: z.string(), body: z.string() })),
});

/** Output schema per task (used for forced tool use + validation). */
export const OUTPUT_SCHEMAS = {
  analyze: AnalyzeOutput,
  ask: AskOutput,
  challenge: ChallengeOutput,
  plan: PlanOutput,
  story: StoryOutput,
};

// ---- Request bodies ----
const sourceId = z.string().regex(/^S\d{1,3}$/);
const SourceSchema = z.object({
  id: sourceId,
  name: z.string().max(200),
  text: z.string().max(200_000),
  private: z.boolean().default(false),
});
const sources = z.array(SourceSchema).min(1).max(5);
const reviewType = z.enum(['personal', 'team']).default('personal');
/** `basis`: earlier lines, or whole sources, that an insight was made from but does not cite (see public/js/results.js). */
const insights = z
  .array(InsightSchema.extend({ basis: evidenceIds }))
  .max(40)
  .default([]);
/** User-supplied corrections/context notes, passed to every task as labeled user context. */
const context = z.array(z.string().max(500)).max(10).default([]);
/** Item-level privacy: evidence ids excluded from the shareable story. */
const privateEvidenceIds = z.array(z.string()).max(500).default([]);
/** Follow-up tasks send either the full `sources` or the `sessionId` returned by an earlier call (never both). */
const followUp = {
  reviewType,
  context,
  sources: sources.optional(),
  sessionId: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
  /** Current private flags; overrides the flags stored in the session. */
  privateSourceIds: z.array(sourceId).max(5).optional(),
};

export const RequestSchema = z
  .discriminatedUnion('task', [
    z.object({ task: z.literal('analyze'), reviewType, context, sources }),
    z.object({ task: z.literal('ask'), ...followUp, question: z.string().min(2).max(1000), insights }),
    z.object({ task: z.literal('challenge'), ...followUp, insight: InsightSchema, pushback: z.string().min(2).max(2000) }),
    z.object({ task: z.literal('plan'), ...followUp, insights }),
    z.object({ task: z.literal('story'), ...followUp, insights, privateEvidenceIds }),
  ])
  .refine((r) => Boolean('sources' in r && r.sources) !== Boolean('sessionId' in r && r.sessionId), {
    message: 'Send exactly one of sources or sessionId.',
    path: ['sources'],
  });

/** @typedef {z.infer<typeof RequestSchema>} AiRequest */
/** @typedef {'analyze'|'ask'|'challenge'|'plan'|'story'} Task */
