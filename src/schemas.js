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
  plan: z.object({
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
  }),
});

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
  story: StoryOutput,
};

// ---- Request bodies ----
const SourceSchema = z.object({
  id: z.string().regex(/^S\d{1,2}$/),
  name: z.string().max(200),
  text: z.string().max(200_000),
  private: z.boolean().default(false),
});
const sources = z.array(SourceSchema).min(1).max(5);
const reviewType = z.enum(['personal', 'team']).default('personal');
const insights = z.array(InsightSchema).max(40).default([]);

export const RequestSchema = z.discriminatedUnion('task', [
  z.object({ task: z.literal('analyze'), reviewType, sources }),
  z.object({ task: z.literal('ask'), reviewType, sources, question: z.string().min(2).max(1000), insights }),
  z.object({
    task: z.literal('challenge'),
    reviewType,
    sources,
    insight: InsightSchema,
    pushback: z.string().min(2).max(2000),
  }),
  z.object({ task: z.literal('story'), reviewType, sources, insights }),
]);
