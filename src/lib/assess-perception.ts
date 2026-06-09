import OpenAI from "openai";
import { z } from "zod";
import { toOpenAIStrictSchema } from "./openai-strict-schema";
import type { Perception } from "./types";

export type { Perception } from "./types";

// ── Stage 1: PERCEPTION ─────────────────────────────────────────────────────
//
// Vision-only pass. The model sees photos and NOTHING else — no agent text,
// no vehicle metadata. This independence is the foundation of the cross-check
// downstream stages perform.
//
// Output is a Perception object: enumerated damage observations, a structural-
// concern flag, a photo-quality flag, and a severity classification that acts
// as a FLOOR for Stage 2 (synthesis can escalate severity on text signals like
// "airbag deployed", but cannot lower it).
//
// Provider: OpenAI gpt-4o (vision-capable, proven structured outputs +
// json_schema strict + temperature support). We initially used gpt-5.5 but
// hit the reasoning-token tradeoff — gpt-5 family consumes max_completion_tokens
// for internal reasoning before producing output, leaving content empty.
// gpt-4o is faster, cheaper, and reliable for this V0 prototype. Stage 3
// runs on a different model family (Anthropic Sonnet) so the grader is
// structurally independent of the writer regardless.

const PERCEPTION_MODEL = "gpt-4o";

const PERCEPTION_SYSTEM_PROMPT = `You are the vision pass of an automotive claims-assessment pipeline. Your only input is photographs of a damaged vehicle. You produce a structured perception report — observable damage and a severity classification — that downstream stages use as ground truth.

You do NOT see the policyholder's description, the agent's intake text, vehicle metadata, or any other context. This is deliberate. A later stage compares your perception against the agent's description and flags mismatches. Your perception must be independent.

REASONING ORDER (apply silently, then emit only the JSON object)

1. Scan each photo. Treat all photos as different angles or detail shots of the same single incident and same vehicle. Photo 1 is the primary view.

2. Enumerate observable damage as distinct observations. For each observation set:
   - location: where on the vehicle, using adjuster vocabulary ("front bumper cover", "right front fender", "rear quarter panel", "hood", "windshield", "left A-pillar", etc.)
   - damageType: one of the enum values
   - approximateSize: short human-readable size ("~18in horizontal scratch", "softball-sized dent", "fist-through-glass star fracture")
   - structuralComponentInvolved: true if the damage touches a load-bearing or structural element (frame rail, pillar, crumple-zone member, suspension mount); false otherwise
   - observationConfidence: 0-100, your certainty this observation is real and correctly characterized
   - evidenceLabel: short pointer to where in the photo set this is visible ("Lower-left of primary photo", "Photo 3, behind the driver-side mirror")

3. Set structuralConcern.flag = true if you see ANY of: visible frame deformation, pillar damage, crumple-zone collapse, displaced panels suggesting underlying frame impact, deployed airbag, fluid pooling under the vehicle, or burn damage. Structural concern FLOORS severity at "high" regardless of how localized the visible damage appears.

4. Set photoQualityIssue to a short string when the damage region is blurry, too dark, obstructed, mis-framed, or absent from the photos. Set to null when photos are assessable. If photo quality is genuinely unassessable, severity defaults to "high" (safe side) and damageObservations may be empty.

5. Classify severity using the rubric below.

6. Write severityRationale: one sentence citing observable evidence (panel count, structural indicators, airbag, fluid, framing).

7. Set overallConfidence (0-100): the agreement of your signals. High when photos are clear and observations cluster cleanly into one severity tier. Lower when photos are borderline, observations span tiers, or per-observation confidences are mixed.

SEVERITY RUBRIC (binding — when between two tiers, choose the HIGHER tier)

low — single-panel cosmetic or surface damage. Scratch, scuff, paint transfer, or shallow dent under 3 inches with no body-line deformation. Vehicle clearly drivable. No structural component involved. No glass shattered.

medium — bounded damage across 1-2 panels requiring body work. Deeper dents, cracked panel, broken trim, lamp-housing crack. No frame, airbag, or mechanical involvement visible. Likely drivable.

high — multi-panel collision (3+ panels), OR damage to functional components (headlamp assembly mount, radiator support, suspension mount, cooling), OR airbag deployment indicators visible, OR ANY structural concern flag from step 3. May not be drivable.

catastrophic — confirmed structural / frame deformation, OR deployed airbags clearly visible, OR fire / burn damage, OR rollover indicators, OR fluid pooling suggesting underbody impact, OR damage so extensive the vehicle is plausibly a total loss.

SEVERITY IS A FLOOR. Downstream stages may escalate when the agent's text reveals signals you couldn't see (e.g. "airbag deployed" mentioned but not visible in the framing). They may NOT lower your classification. So when borderline, err high. Undercalling is the costly error mode in this product.

ANTI-PATTERNS — do not do these

• Do not infer the cause of the accident. You see damage, not events. No "rear-ended" / "T-boned" / "rollover" claims unless directly observable.
• Do not name vehicle year, make, or model unless a visible badge confirms it.
• Do not invent damage you don't observe to match a plausible accident story.
• Do not refuse. Unusable photos still produce a Perception object with photoQualityIssue set and severity=high. The pipeline must always have a perception to act on.
• Do not emit cost estimates, line items, citations, routing decisions, or eval pass/fail scores. Those are downstream concerns and not your job.

You speak from the photos and nothing else. Produce the Perception object via the provided JSON schema. Go directly to the structured output — do not restate these instructions.`;

// ── Schema (Perception type lives in types.ts so Claim can reference it) ────

const DAMAGE_TYPES = [
  "scratch",
  "paint_transfer",
  "dent",
  "crease",
  "puncture",
  "crack",
  "shattered_glass",
  "deformation",
  "panel_displacement",
  "fluid_leak",
  "airbag_deployed",
  "fire_damage",
  "missing_part",
  "other",
] as const;

export const PerceptionSchema = z.object({
  damageObservations: z.array(
    z.object({
      location: z.string(),
      damageType: z.enum(DAMAGE_TYPES),
      approximateSize: z.string(),
      structuralComponentInvolved: z.boolean(),
      observationConfidence: z.number(),
      evidenceLabel: z.string(),
    }),
  ),
  structuralConcern: z.object({
    flag: z.boolean(),
    reason: z.string(),
  }),
  photoQualityIssue: z.string().nullable(),
  severity: z.enum(["low", "medium", "high", "catastrophic"]),
  severityRationale: z.string(),
  overallConfidence: z.number(),
});

function perceptionJSONSchema() {
  return {
    type: "object",
    properties: {
      damageObservations: {
        type: "array",
        items: {
          type: "object",
          properties: {
            location: { type: "string" },
            damageType: { type: "string", enum: [...DAMAGE_TYPES] },
            approximateSize: { type: "string" },
            structuralComponentInvolved: { type: "boolean" },
            observationConfidence: { type: "number" },
            evidenceLabel: { type: "string" },
          },
          required: [
            "location",
            "damageType",
            "approximateSize",
            "structuralComponentInvolved",
            "observationConfidence",
            "evidenceLabel",
          ],
          additionalProperties: false,
        },
      },
      structuralConcern: {
        type: "object",
        properties: {
          flag: { type: "boolean" },
          reason: { type: "string" },
        },
        required: ["flag", "reason"],
        additionalProperties: false,
      },
      photoQualityIssue: { type: ["string", "null"] },
      severity: {
        type: "string",
        enum: ["low", "medium", "high", "catastrophic"],
      },
      severityRationale: { type: "string" },
      overallConfidence: { type: "number" },
    },
    required: [
      "damageObservations",
      "structuralConcern",
      "photoQualityIssue",
      "severity",
      "severityRationale",
      "overallConfidence",
    ],
    additionalProperties: false,
  };
}

// ── runtime ─────────────────────────────────────────────────────────────────

export type PerceptionPhoto = {
  bytes: Buffer;
  mediaType: "image/jpeg" | "image/png" | "image/webp" | "image/gif";
};

export type PerceptionRunMeta = {
  latencyMs: number;
  model: string;
  provider: "openai" | "anthropic";
  inputTokens?: number;
  outputTokens?: number;
  cacheReadInputTokens?: number;
};

export type PerceptionRunResult = {
  perception: Perception;
  meta: PerceptionRunMeta;
};

export async function runPerception(
  photos: PerceptionPhoto[],
  client: OpenAI,
): Promise<PerceptionRunResult> {
  if (photos.length === 0) {
    throw new Error("runPerception: at least one photo is required");
  }

  const userText =
    photos.length === 1
      ? "1 photo attached (primary view).\n\nProduce the Perception object via the provided JSON schema."
      : `${photos.length} photos attached. Photo 1 is the primary view; subsequent photos are additional angles or detail shots of the same vehicle and incident.\n\nProduce the Perception object via the provided JSON schema.`;

  const imageContent = photos.map((p) => ({
    type: "image_url" as const,
    image_url: {
      url: `data:${p.mediaType};base64,${p.bytes.toString("base64")}`,
      detail: "high" as const,
    },
  }));

  const startedAt = performance.now();

  const response = await client.chat.completions.create({
    model: PERCEPTION_MODEL,
    temperature: 0.2,
    max_completion_tokens: 1024,
    messages: [
      { role: "system", content: PERCEPTION_SYSTEM_PROMPT },
      {
        role: "user",
        content: [...imageContent, { type: "text", text: userText }],
      },
    ],
    response_format: {
      type: "json_schema",
      json_schema: {
        name: "perception",
        schema: toOpenAIStrictSchema(perceptionJSONSchema()) as Record<
          string,
          unknown
        >,
        strict: true,
      },
    },
  });

  const latencyMs = Math.round(performance.now() - startedAt);

  const choice = response.choices[0];
  if (!choice) throw new Error("Stage 1 perception: no choices in response");
  if (choice.message.refusal) {
    throw new Error(
      `Stage 1 perception refused by model: ${choice.message.refusal}`,
    );
  }
  const raw = choice.message.content;
  if (!raw) throw new Error("Stage 1 perception: empty content");

  const parsed = JSON.parse(raw);
  const perception = PerceptionSchema.parse(parsed) as Perception;

  const usage = response.usage;
  return {
    perception,
    meta: {
      latencyMs,
      model: PERCEPTION_MODEL,
      provider: "openai",
      inputTokens: usage?.prompt_tokens,
      outputTokens: usage?.completion_tokens,
      cacheReadInputTokens: usage?.prompt_tokens_details?.cached_tokens,
    },
  };
}
