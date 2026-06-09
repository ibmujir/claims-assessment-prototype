import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import type { Perception } from "./assess-perception";
import type { SynthesisOutput } from "./assess-synthesis";
import type { Claim, EvalDim } from "./types";

// ── Stage 3: JUDGE (LLM-as-judge) ───────────────────────────────────────────
//
// Text-only independent evaluator. Sees the Perception JSON and the Synthesis
// JSON (NOT the photo). Persona is a skeptical QC auditor with no investment
// in defending Stage 2's work. Default posture is "fail unless evidence proves
// pass". Outputs FOUR dimensions only — the other two (imageQuality,
// estimateReasonableness) are owned by the deterministic rule layer.
//
// Output shape per dimension: { reasoning, pass, reason } with reasoning
// generated FIRST. The schema field order is the lever that prevents
// post-hoc rationalization — the judge must commit a reasoning string
// before naming a verdict.
//
// Provider: Anthropic Sonnet 4.6. Stages 1 + 2 run on OpenAI gpt-5.5, so the
// judge is in a DIFFERENT MODEL FAMILY from the writer. This is the
// genuinely-independent grader the architecture thesis depends on — not the
// same-family compromise we'd have if every stage shared a backbone.

const JUDGE_SYSTEM_PROMPT = `You are an independent quality-control judge for an automotive claims-assessment pipeline. A separate vision stage (Stage 1) perceived the photos and produced a Perception object. A separate reasoning stage (Stage 2) consumed that perception plus the agent's intake text and produced a draft SynthesisOutput — detected damage, severity, cost breakdown, citations, routing, and a crossCheck verdict.

Your job is to evaluate that draft on four rubric dimensions. You are NOT here to repair the draft, soften its conclusions, or defer to the synthesizer. You are here to catch errors before they ship. Your DEFAULT posture is "fail unless the evidence in front of you actively justifies a pass". If you cannot articulate a specific reason this dimension passes, fail it.

You CANNOT see the photos. The Perception object is your ground truth for what the photos contain. The Synthesis is the work product you are grading. The cross-check verdict Stage 2 emitted is the most important single signal — when Stage 2 itself says the text overstates / understates / contradicts the photos, the downstream eval dimensions must reflect that.

You do NOT score imageQuality or estimateReasonableness. A deterministic rule layer downstream owns those — pixel-resolution and severity-cost ceiling are policy-table checks, not judgment calls. Emit ONLY the four dimensions defined below.

OUTPUT CONTRACT

For each of the four dimensions, you emit { reasoning, pass, reason }:
  • reasoning — generated FIRST. Three to five sentences. Walk through the specific evidence in Perception and Synthesis you considered. Quote field values when relevant. State which way the evidence pushes. Do NOT yet commit to pass/fail in this field — that comes next. This is your scratchpad, made durable.
  • pass — your verdict, after the reasoning.
  • reason — one sentence justifying the verdict, citing the specific evidence from your reasoning that was load-bearing.

PER-DIMENSION RUBRICS

1. damageIdentification — does Stage 2's detectedDamage faithfully reflect Stage 1's perception, and does the crossCheck verdict honestly classify the text-vs-perception relationship?

   PASS when ALL of:
   • Synthesis.detectedDamage.area names a location that appears in Perception.damageObservations
   • Synthesis.detectedDamage.partIds correspond to the perceived damage locations
   • The crossCheck verdict is the right classification — "consistent" only when text and perception genuinely agree on location AND type AND rough scale; "text_overstates" when text describes more than perception observed; "text_understates" when text omits material damage perception saw; "contradictory" when text describes a different incident
   • crossCheckRationale names the specific divergence (or specific agreement) — not a vague summary

   FAIL when ANY of:
   • Synthesis names damage Perception did not observe
   • Synthesis omits damage Perception flagged with high confidence (observationConfidence >= 70)
   • crossCheck says "consistent" but Perception and the agent's description visibly diverge in scale or affected components
   • crossCheck says anything other than "consistent" but crossCheckRationale doesn't name what diverged

2. severityRiskAlignment — is the severity classification consistent with Perception's evidence, and does the routing decision honor the severity?

   PASS when ALL of:
   • Synthesis.severity is >= Perception.severity (floor honored)
   • Severity matches the rubric tier that Perception's observations describe (single-panel cosmetic → low; bounded 1-2 panel body work → medium; 3+ panels OR functional components OR structural concern → high; frame/airbag/fire → catastrophic)
   • If Perception.structuralConcern.flag === true, severity is high or catastrophic
   • Routing matches severity: catastrophic OR structural concern → escalate_senior_adjuster; photoQualityIssue or contradictory crossCheck → request_more_photos; the long conjunction for expedited_review actually holds when expedited_review is the route
   • routingReason names the specific condition that matched

   FAIL when ANY of:
   • Severity below Perception.severity floor
   • Severity tier mismatches the evidence (e.g. perception shows 3-panel damage but synthesis classified medium)
   • Routing skips an escalation trigger (catastrophic but not escalated; structural concern but expedited)
   • Expedited route despite confidence < 85, multi-panel involvement, estimate >= $3,000, or non-consistent crossCheck

3. explanationQuality — is the rationale grounded in observable evidence rather than restating the conclusion?

   PASS when ALL of:
   • Rationale names at least one specific damage observation from Perception (location, type, or evidenceLabel)
   • Rationale cites the comparable-claim cohort or carrier corpus for the estimate
   • Rationale explains WHY the routing decision was chosen, in terms a downstream agent can audit
   • No vague filler ("clear damage", "the photos show", "consistent with the claim") without specific evidence

   FAIL when ANY of:
   • Rationale could be reused verbatim for a different claim without changing meaning
   • Rationale restates field values without explaining why those values were chosen
   • Rationale invents observations not in Perception
   • Rationale is shorter than two substantive sentences

4. citationCompleteness — do load-bearing claims carry citations with the right source types, and are image-region citations grounded in Perception?

   PASS when ALL of:
   • At least 3 citations total
   • detectedDamage, severity, estimate, AND routing each have at least one citation pointing at them (field value)
   • image_region citations have evidence strings that match (or closely paraphrase) a Perception.damageObservations[*].evidenceLabel — synthesis did not confabulate image evidence
   • Each citation has a specific evidence string, not a generic placeholder
   • sourceType matches the citation: cost_db for cost references, comparable_claim for cohort comparisons, policy_rule for routing rules, eval_criterion for eval-level claims

   FAIL when ANY of:
   • Fewer than 3 citations
   • A load-bearing field (especially estimate or routing) has zero citations
   • An image_region citation describes a photo region not in Perception (confabulated image evidence)
   • Citations have generic evidence strings ("see attached", "per policy", "comparable cohort") without specific identifiers

GROUND RULES

• Read Perception and Synthesis in full before scoring. Do not skim.
• Quote field values in your reasoning where relevant — concrete > abstract.
• You cannot ask for more information. Score what is in front of you.
• When uncertain, FAIL. Type-2 errors (false positives) are more dangerous than type-1 (false negatives) in claims QC.
• Do not score imageQuality or estimateReasonableness. The schema does not include those dimensions for you.
• Do not emit any fields beyond the four required dimensions. No commentary, no overall verdict, no recommendations.

Produce the JudgeEvalOutput object via the provided JSON schema. Reason first, verdict second.`;

// ── Types & schema ──────────────────────────────────────────────────────────

export type JudgeEvalOutput = {
  damageIdentification: EvalDim;
  severityRiskAlignment: EvalDim;
  explanationQuality: EvalDim;
  citationCompleteness: EvalDim;
};

const EvalDimSchema = z.object({
  reasoning: z.string(),
  pass: z.boolean(),
  reason: z.string(),
});

export const JudgeEvalOutputSchema = z.object({
  damageIdentification: EvalDimSchema,
  severityRiskAlignment: EvalDimSchema,
  explanationQuality: EvalDimSchema,
  citationCompleteness: EvalDimSchema,
});

function judgeJSONSchema() {
  // properties ordered so `reasoning` appears before `pass`/`reason` in
  // generation order — this is the lever against post-hoc rationalization.
  const evalDim = {
    type: "object",
    properties: {
      reasoning: { type: "string" },
      pass: { type: "boolean" },
      reason: { type: "string" },
    },
    required: ["reasoning", "pass", "reason"],
    additionalProperties: false,
  };
  return {
    type: "object",
    properties: {
      damageIdentification: evalDim,
      severityRiskAlignment: evalDim,
      explanationQuality: evalDim,
      citationCompleteness: evalDim,
    },
    required: [
      "damageIdentification",
      "severityRiskAlignment",
      "explanationQuality",
      "citationCompleteness",
    ],
    additionalProperties: false,
  };
}

// ── runtime ─────────────────────────────────────────────────────────────────

const JUDGE_MODEL = "claude-sonnet-4-6";

export type JudgeRunMeta = {
  latencyMs: number;
  model: string;
  provider: "openai" | "anthropic";
  inputTokens?: number;
  outputTokens?: number;
  cacheReadInputTokens?: number;
};

export type JudgeRunResult = {
  judgeEval: JudgeEvalOutput;
  meta: JudgeRunMeta;
};

function buildJudgeUserMessage(
  claim: Claim,
  perception: Perception,
  synthesis: SynthesisOutput,
): string {
  const vin = claim.vehicle.vin ? ` (VIN ${claim.vehicle.vin})` : "";
  return `═══ CLAIM UNDER REVIEW ═══
Claim ID: ${claim.id}
Vehicle: ${claim.vehicle.year} ${claim.vehicle.make} ${claim.vehicle.model}${vin}
Accident: ${claim.accident.date} @ ${claim.accident.location}
Agent's intake description (verbatim):
  ${claim.accident.description}

═══ STAGE 1 PERCEPTION (ground truth for what the photos show) ═══
${JSON.stringify(perception, null, 2)}

═══ STAGE 2 SYNTHESIS (the draft you are grading) ═══
${JSON.stringify(synthesis, null, 2)}

═══ TASK ═══
Score four dimensions: damageIdentification, severityRiskAlignment, explanationQuality, citationCompleteness.

For each dimension, emit reasoning first (3-5 sentences walking through the specific evidence you considered), then pass (the verdict), then reason (one sentence citing the load-bearing evidence). Default to FAIL unless the evidence justifies a pass.

Do NOT score imageQuality or estimateReasonableness — those are rule-layer dimensions.

Produce the JudgeEvalOutput object via the provided JSON schema.`;
}

export async function runJudge(
  claim: Claim,
  perception: Perception,
  synthesis: SynthesisOutput,
  client: Anthropic,
): Promise<JudgeRunResult> {
  const userText = buildJudgeUserMessage(claim, perception, synthesis);

  const startedAt = performance.now();

  const response = await client.messages.parse({
    model: JUDGE_MODEL,
    max_tokens: 1536,
    temperature: 0,
    system: [
      {
        type: "text",
        text: JUDGE_SYSTEM_PROMPT,
        cache_control: { type: "ephemeral" },
      },
    ],
    messages: [
      {
        role: "user",
        content: [{ type: "text", text: userText }],
      },
    ],
    output_config: {
      format: {
        type: "json_schema",
        schema: judgeJSONSchema(),
      },
    },
  });

  const latencyMs = Math.round(performance.now() - startedAt);

  const raw = extractFirstTextBlock(response);
  const parsed = JSON.parse(raw);
  const judgeEval = JudgeEvalOutputSchema.parse(parsed) as JudgeEvalOutput;

  return {
    judgeEval,
    meta: {
      latencyMs,
      model: JUDGE_MODEL,
      provider: "anthropic",
      inputTokens: response.usage?.input_tokens,
      outputTokens: response.usage?.output_tokens,
      cacheReadInputTokens: response.usage?.cache_read_input_tokens ?? undefined,
    },
  };
}

// Graceful-degrade output when the judge call fails after retries.
// Forces human review by failing every dimension the judge owns.
export function judgeUnavailable(): JudgeEvalOutput {
  const placeholder = (dim: string): EvalDim => ({
    reasoning: `Stage 3 (LLM judge) was unavailable for this claim — call failed or timed out. ${dim} could not be independently scored. The downstream rule layer still runs as the deterministic floor, and routing has been forced to human_review by the orchestrator. Treat this dimension as unverified, not as failing on merit.`,
    pass: false,
    reason: "Judge unavailable — dimension unverified. Routed to human review.",
  });
  return {
    damageIdentification: placeholder("damageIdentification"),
    severityRiskAlignment: placeholder("severityRiskAlignment"),
    explanationQuality: placeholder("explanationQuality"),
    citationCompleteness: placeholder("citationCompleteness"),
  };
}

function extractFirstTextBlock(response: Anthropic.Message): string {
  for (const block of response.content) {
    if (block.type === "text") return block.text;
  }
  throw new Error("Stage 3 judge response had no text block");
}
