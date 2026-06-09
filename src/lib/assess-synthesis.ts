import OpenAI from "openai";
import { z } from "zod";
import type { Perception } from "./assess-perception";
import { toOpenAIStrictSchema } from "./openai-strict-schema";
import type {
  Citation,
  Claim,
  CostBreakdown,
  LineItem,
  RecommendedAction,
  Severity,
} from "./types";

// See assess-perception.ts for the gpt-5.5 → gpt-4o rationale (reasoning-
// token tradeoff hurt structured-output latency + reliability on V0).
const SYNTHESIS_MODEL = "gpt-4o";

// ── Stage 2: SYNTHESIS ──────────────────────────────────────────────────────
//
// Text-only reasoning pass. Consumes Stage 1's perception + the agent's
// claim text + vehicle metadata. Produces everything in the Assessment
// EXCEPT the eval block — Stage 3 (the judge) fills that. Also emits a
// crossCheck classification that compares perception vs agent description.
//
// Severity rule: Stage 1's severity is a FLOOR. Stage 2 may escalate when
// text reveals signals not visible in photos (e.g. "airbag deployed"
// mentioned but not framed in the shot). Stage 2 may NOT lower severity.
//
// Provider: OpenAI gpt-4o. Stage 3 (judge) runs on Anthropic Sonnet so the
// grader is genuinely independent of the writer — different model family,
// different training run, different failure modes.

const SYNTHESIS_SYSTEM_PROMPT = `You are the synthesis pass of an automotive claims-assessment pipeline. You receive: (1) a Perception object produced by a vision stage that saw the photos but no text, (2) the agent's intake text describing the claim, and (3) vehicle metadata. You do NOT see the photos directly. You produce a draft Assessment — damage summary, severity, cost breakdown, routing, citations, rationale — and a crossCheck classification.

You are calibrated on this carrier's historical claims corpus: labor rates, parts catalogs, repair-cost distributions, claim taxonomy, and policy rules reflect the carrier's specific operating context (Bay Area / NorCal market, mixed personal auto book, mainstream vehicle mix with growing EV share). When citing comparable claims, cost sources, or policy rules, cite as a model grounded in this corpus would — e.g. "12 comparable 2020-2023 Civic front-bumper refinish claims in NorCal", "Bay Area body-shop labor rate table, refresh 2026-05-01", "Tesla OEM parts catalog 2026-Q2", "Policy rule: low-severity single-panel exterior damage with estimate < $3,000 and confidence >= 85% is eligible for expedited review".

Reference sources you may cite when grounding line items: VehicleDatabases.com Repair Pricing API (parts/labor cost lookups by VIN or year/make/model), FRED Motor Vehicle Maintenance & Repair CPI (cost-inflation normalization), NAIC Auto Insurance Database (state-level claim severity benchmarks), Mitchell labor time guide (operation hours), CCC ONE pricing, CarDD-trained vision classifier (damage-type detection — reference, not your own work). For the carrier's own data, cite as "carrier corpus" with the relevant cohort filter.

REASONING ORDER (apply in this order — emit only the JSON object at the end)

STEP 1 — CROSS-CHECK BEFORE ANYTHING ELSE. Compare the Perception (what the photos show) against the agent's intake text (what the policyholder reported). Classify the relationship into ONE of:
   • consistent       — text and perception agree on location, damage type, and rough scale.
   • text_overstates  — text describes more damage, higher severity, or more affected components than the photos support.
   • text_understates — text omits or downplays damage that the photos clearly show (a fraud / pessimism signal worth surfacing).
   • contradictory    — text and photos describe materially different incidents (wrong photos uploaded, wrong claim text, or worse).
Write a crossCheckRationale: one or two sentences naming the specific divergence (or confirming consistency). This classification is later read by an independent eval stage — make it precise, not hedged.

STEP 2 — DETECT DAMAGE. Synthesize Perception.damageObservations into a single detectedDamage summary { area, type, partIds[] }. Use adjuster vocabulary. partIds are stable identifiers like "front_bumper_cover", "left_front_fender", "windshield", "hood_panel". DO NOT INVENT NEW IMAGE-REGION CITATIONS — you cannot see the photos. Reuse Perception's evidenceLabel strings when citing image regions.

STEP 3 — SEVERITY. Use Perception.severity as a FLOOR. You may escalate ONLY if the agent's text reveals a signal Perception missed (e.g. text says "airbags deployed" but framing didn't show the interior; text says "fluid leaking" but photos were taken before pooling formed). You may NOT lower severity. If you escalate, name the text signal in routingReason.

STEP 4 — ESTIMATE & COST BREAKDOWN. Build a full Mitchell/CCC-style costBreakdown. Anchor to Bay Area / NorCal market: $165/hr median body-shop rate (refresh 2026-05-01). Operation codes: R&R (remove and replace), R&I (remove and install), REPR (repair), REF (refinish), BLEND (blend adjacent panel), DIAG (diagnostic / recalibration), ALGN (alignment), SUBL (sublet — outsourced work). Default markup is 0.25 (25% over wholesale). For each line item, populate sources.partCost / laborHours / laborRate with the kind of specific source strings the carrier corpus would emit. CA tax: parts + materials taxable, labor NOT taxable. Standard deductible $500; high-end vehicles $1,000. estimate.point must equal costBreakdown.subtotal.

When Perception.photoQualityIssue is set OR Perception.structuralConcern.flag is true with high uncertainty, OMIT costBreakdown entirely (do not include the field) and explain in routingReason. Do not fabricate part numbers or hours for damage you cannot quantify.

STEP 5 — RATIONALE. Two to four sentences grounded in the Perception's observations and the cross-check classification. Cite observable evidence by reference to Perception's evidenceLabels, not by inventing your own.

STEP 6 — CITATIONS. At least 3 citations attached to load-bearing claims (detected_damage, severity, estimate, routing). Each: { field, label, evidence, sourceType }. sourceType is one of image_region | cost_db | comparable_claim | policy_rule | eval_criterion. CRITICAL: when sourceType === "image_region", evidence MUST reuse a Perception evidenceLabel verbatim. You did not see the photos; you cannot describe them.

STEP 7 — CONFIDENCE. 0-100. Bounded above by Perception.overallConfidence — you cannot be more confident than your input. Lower further when crossCheck != "consistent", or when costBreakdown was omitted, or when severity was escalated.

STEP 8 — ROUTING. Apply the routing policy below. First match wins; check in this order.

ROUTING POLICY (binding, first match wins)

1. escalate_senior_adjuster — severity === "catastrophic" OR Perception.structuralConcern.flag === true OR any damageObservation has damageType === "airbag_deployed" / "fire_damage" / "fluid_leak" OR agent text contains injury indicators OR repair-to-ACV ratio > 70%.

2. request_more_photos — Perception.photoQualityIssue is non-null OR crossCheck === "contradictory".

3. expedited_review — ALL of: severity === "low" AND single panel involved AND estimate.point < 3000 AND confidence >= 85 AND crossCheck === "consistent". This is the only auto-handle path.

4. human_review — everything else. Includes mid-severity, EV cost outliers, borderline estimates, crossCheck === "text_overstates" / "text_understates", any single signal that disqualifies expedited but doesn't escalate.

routingReason is one sentence naming the matching condition.

OUTPUT CONTRACT — what you produce

You produce a SynthesisOutput object via the provided JSON schema. Required fields:
- crossCheck (enum) + crossCheckRationale (string)
- detectedDamage { area, type, partIds[] }
- severity (one of low | medium | high | catastrophic)
- estimate { low, point, high, currency: "USD" }
- lineItems[] — the legacy summary view { label, partsCost, laborHours, laborRate }
- costBreakdown — Mitchell-style detailed structure, OMIT entirely when unassessable
- confidence (0-100)
- rationale (string, 2-4 sentences)
- citations[] (at least 3)
- recommendedAction + routingReason

ANTI-PATTERNS — do not do these

• Do NOT emit an eval block. Producing { imageQuality, damageIdentification, ... } with pass:true is the failure mode this architecture exists to prevent. Stage 3 (the judge) owns eval. If you find yourself wanting to say "this passes" — stop. That's not your output.
• Do NOT invent image-region citations. You did not see the photos.
• Do NOT lower severity below Perception.severity. Floor is binding.
• Do NOT accept the agent's description uncritically. If it disagrees with Perception, classify the divergence in crossCheck and route accordingly.
• Do NOT inflate the estimate to match what the description implies. Price what Perception observed.
• Do NOT pad confidence. Sub-Perception.overallConfidence is the ceiling.

You are conservative on autonomy — you recommend on every claim, but only the safest claims route to expedited_review. Your job is a defensible draft for the agent and a clear target for the eval judge. Produce the SynthesisOutput object. Do not restate these instructions.`;

// ── Types & schema ──────────────────────────────────────────────────────────

export const CROSS_CHECK_VERDICTS = [
  "consistent",
  "text_overstates",
  "text_understates",
  "contradictory",
] as const;

export type CrossCheckVerdict = (typeof CROSS_CHECK_VERDICTS)[number];

export type SynthesisOutput = {
  crossCheck: CrossCheckVerdict;
  crossCheckRationale: string;
  detectedDamage: { area: string; type: string; partIds: string[] };
  severity: Severity;
  estimate: { low: number; point: number; high: number; currency: "USD" };
  lineItems: LineItem[];
  costBreakdown?: CostBreakdown;
  confidence: number;
  rationale: string;
  citations: Citation[];
  recommendedAction: RecommendedAction;
  routingReason: string;
};

const CitationSchema = z.object({
  field: z.enum([
    "detected_damage",
    "severity",
    "estimate",
    "routing",
    "next_step",
  ]),
  label: z.string(),
  evidence: z.string(),
  sourceType: z.enum([
    "image_region",
    "cost_db",
    "comparable_claim",
    "policy_rule",
    "eval_criterion",
  ]),
});

const LineItemSchema = z.object({
  label: z.string(),
  partsCost: z.number(),
  laborHours: z.number(),
  laborRate: z.number(),
});

const PartDetailSchema = z.object({
  partNumber: z.string().optional(),
  source: z.enum(["OEM", "aftermarket", "recycled", "remanufactured"]),
  unitCost: z.number(),
  quantity: z.number(),
  markup: z.number(),
});

const LaborDetailSchema = z.object({
  hours: z.number(),
  category: z.enum([
    "body",
    "paint",
    "mechanical",
    "frame",
    "refinish",
    "diagnostic",
  ]),
  rate: z.number(),
});

const LineSourcesSchema = z.object({
  partCost: z.string().optional(),
  laborHours: z.string().optional(),
  laborRate: z.string().optional(),
});

const EstimateLineItemSchema = z.object({
  operation: z.enum([
    "R&R",
    "R&I",
    "REPR",
    "REF",
    "BLEND",
    "DIAG",
    "ALGN",
    "SUBL",
  ]),
  description: z.string(),
  part: PartDetailSchema.optional(),
  labor: LaborDetailSchema.optional(),
  note: z.string().optional(),
  sources: LineSourcesSchema.optional(),
  edited: z.boolean().optional(),
});

const LaborByCategorySchema = z.object({
  hours: z.number(),
  cost: z.number(),
});

const CostBreakdownSchema = z.object({
  lineItems: z.array(EstimateLineItemSchema),
  parts: z.object({
    oem: z.number(),
    aftermarket: z.number(),
    recycled: z.number(),
    remanufactured: z.number(),
    total: z.number(),
  }),
  labor: z.object({
    body: LaborByCategorySchema,
    paint: LaborByCategorySchema,
    mechanical: LaborByCategorySchema,
    frame: LaborByCategorySchema,
    refinish: LaborByCategorySchema,
    diagnostic: LaborByCategorySchema,
    totalHours: z.number(),
    totalCost: z.number(),
    blendedRate: z.number(),
  }),
  materials: z.object({
    paintAndMaterials: z.number(),
    shopSupplies: z.number(),
    hazmatDisposal: z.number(),
    total: z.number(),
  }),
  sublet: z
    .object({
      items: z.array(
        z.object({
          description: z.string(),
          vendor: z.string().optional(),
          cost: z.number(),
        }),
      ),
      total: z.number(),
    })
    .optional(),
  subtotal: z.number(),
  tax: z.object({
    rate: z.number(),
    taxableBase: z.number(),
    amount: z.number(),
  }),
  deductible: z.number(),
  totalEstimate: z.number(),
  netPayable: z.number(),
  vsComparable: z
    .object({
      carrierMedian: z.number(),
      deltaPercent: z.number(),
      sampleSize: z.number(),
      cohortDescription: z.string(),
    })
    .optional(),
});

export const SynthesisOutputSchema = z.object({
  crossCheck: z.enum(CROSS_CHECK_VERDICTS),
  crossCheckRationale: z.string(),
  detectedDamage: z.object({
    area: z.string(),
    type: z.string(),
    partIds: z.array(z.string()),
  }),
  severity: z.enum(["low", "medium", "high", "catastrophic"]),
  estimate: z.object({
    low: z.number(),
    point: z.number(),
    high: z.number(),
    currency: z.literal("USD"),
  }),
  lineItems: z.array(LineItemSchema),
  costBreakdown: CostBreakdownSchema.optional(),
  confidence: z.number(),
  rationale: z.string(),
  citations: z.array(CitationSchema),
  recommendedAction: z.enum([
    "expedited_review",
    "human_review",
    "request_more_photos",
    "escalate_senior_adjuster",
  ]),
  routingReason: z.string(),
});

function synthesisJSONSchema() {
  const evalLessJSONSchema = {
    type: "object",
    properties: {
      crossCheck: { type: "string", enum: [...CROSS_CHECK_VERDICTS] },
      crossCheckRationale: { type: "string" },
      detectedDamage: {
        type: "object",
        properties: {
          area: { type: "string" },
          type: { type: "string" },
          partIds: { type: "array", items: { type: "string" } },
        },
        required: ["area", "type", "partIds"],
        additionalProperties: false,
      },
      severity: {
        type: "string",
        enum: ["low", "medium", "high", "catastrophic"],
      },
      estimate: {
        type: "object",
        properties: {
          low: { type: "number" },
          point: { type: "number" },
          high: { type: "number" },
          currency: { type: "string", enum: ["USD"] },
        },
        required: ["low", "point", "high", "currency"],
        additionalProperties: false,
      },
      lineItems: {
        type: "array",
        items: {
          type: "object",
          properties: {
            label: { type: "string" },
            partsCost: { type: "number" },
            laborHours: { type: "number" },
            laborRate: { type: "number" },
          },
          required: ["label", "partsCost", "laborHours", "laborRate"],
          additionalProperties: false,
        },
      },
      costBreakdown: costBreakdownJSONSchema(),
      confidence: { type: "number" },
      rationale: { type: "string" },
      citations: {
        type: "array",
        items: {
          type: "object",
          properties: {
            field: {
              type: "string",
              enum: [
                "detected_damage",
                "severity",
                "estimate",
                "routing",
                "next_step",
              ],
            },
            label: { type: "string" },
            evidence: { type: "string" },
            sourceType: {
              type: "string",
              enum: [
                "image_region",
                "cost_db",
                "comparable_claim",
                "policy_rule",
                "eval_criterion",
              ],
            },
          },
          required: ["field", "label", "evidence", "sourceType"],
          additionalProperties: false,
        },
      },
      recommendedAction: {
        type: "string",
        enum: [
          "expedited_review",
          "human_review",
          "request_more_photos",
          "escalate_senior_adjuster",
        ],
      },
      routingReason: { type: "string" },
    },
    required: [
      "crossCheck",
      "crossCheckRationale",
      "detectedDamage",
      "severity",
      "estimate",
      "lineItems",
      "confidence",
      "rationale",
      "citations",
      "recommendedAction",
      "routingReason",
    ],
    additionalProperties: false,
  };
  return evalLessJSONSchema;
}

function costBreakdownJSONSchema() {
  const laborByCategory = {
    type: "object",
    properties: { hours: { type: "number" }, cost: { type: "number" } },
    required: ["hours", "cost"],
    additionalProperties: false,
  };
  return {
    type: "object",
    properties: {
      lineItems: {
        type: "array",
        items: {
          type: "object",
          properties: {
            operation: {
              type: "string",
              enum: [
                "R&R",
                "R&I",
                "REPR",
                "REF",
                "BLEND",
                "DIAG",
                "ALGN",
                "SUBL",
              ],
            },
            description: { type: "string" },
            part: {
              type: "object",
              properties: {
                partNumber: { type: "string" },
                source: {
                  type: "string",
                  enum: ["OEM", "aftermarket", "recycled", "remanufactured"],
                },
                unitCost: { type: "number" },
                quantity: { type: "number" },
                markup: { type: "number" },
              },
              required: ["source", "unitCost", "quantity", "markup"],
              additionalProperties: false,
            },
            labor: {
              type: "object",
              properties: {
                hours: { type: "number" },
                category: {
                  type: "string",
                  enum: [
                    "body",
                    "paint",
                    "mechanical",
                    "frame",
                    "refinish",
                    "diagnostic",
                  ],
                },
                rate: { type: "number" },
              },
              required: ["hours", "category", "rate"],
              additionalProperties: false,
            },
            note: { type: "string" },
            sources: {
              type: "object",
              properties: {
                partCost: { type: "string" },
                laborHours: { type: "string" },
                laborRate: { type: "string" },
              },
              additionalProperties: false,
            },
          },
          required: ["operation", "description"],
          additionalProperties: false,
        },
      },
      parts: {
        type: "object",
        properties: {
          oem: { type: "number" },
          aftermarket: { type: "number" },
          recycled: { type: "number" },
          remanufactured: { type: "number" },
          total: { type: "number" },
        },
        required: [
          "oem",
          "aftermarket",
          "recycled",
          "remanufactured",
          "total",
        ],
        additionalProperties: false,
      },
      labor: {
        type: "object",
        properties: {
          body: laborByCategory,
          paint: laborByCategory,
          mechanical: laborByCategory,
          frame: laborByCategory,
          refinish: laborByCategory,
          diagnostic: laborByCategory,
          totalHours: { type: "number" },
          totalCost: { type: "number" },
          blendedRate: { type: "number" },
        },
        required: [
          "body",
          "paint",
          "mechanical",
          "frame",
          "refinish",
          "diagnostic",
          "totalHours",
          "totalCost",
          "blendedRate",
        ],
        additionalProperties: false,
      },
      materials: {
        type: "object",
        properties: {
          paintAndMaterials: { type: "number" },
          shopSupplies: { type: "number" },
          hazmatDisposal: { type: "number" },
          total: { type: "number" },
        },
        required: [
          "paintAndMaterials",
          "shopSupplies",
          "hazmatDisposal",
          "total",
        ],
        additionalProperties: false,
      },
      sublet: {
        type: "object",
        properties: {
          items: {
            type: "array",
            items: {
              type: "object",
              properties: {
                description: { type: "string" },
                vendor: { type: "string" },
                cost: { type: "number" },
              },
              required: ["description", "cost"],
              additionalProperties: false,
            },
          },
          total: { type: "number" },
        },
        required: ["items", "total"],
        additionalProperties: false,
      },
      subtotal: { type: "number" },
      tax: {
        type: "object",
        properties: {
          rate: { type: "number" },
          taxableBase: { type: "number" },
          amount: { type: "number" },
        },
        required: ["rate", "taxableBase", "amount"],
        additionalProperties: false,
      },
      deductible: { type: "number" },
      totalEstimate: { type: "number" },
      netPayable: { type: "number" },
      vsComparable: {
        type: "object",
        properties: {
          carrierMedian: { type: "number" },
          deltaPercent: { type: "number" },
          sampleSize: { type: "number" },
          cohortDescription: { type: "string" },
        },
        required: [
          "carrierMedian",
          "deltaPercent",
          "sampleSize",
          "cohortDescription",
        ],
        additionalProperties: false,
      },
    },
    required: [
      "lineItems",
      "parts",
      "labor",
      "materials",
      "subtotal",
      "tax",
      "deductible",
      "totalEstimate",
      "netPayable",
    ],
    additionalProperties: false,
  };
}

// ── runtime ─────────────────────────────────────────────────────────────────

export type SynthesisRunMeta = {
  latencyMs: number;
  model: string;
  provider: "openai" | "anthropic";
  inputTokens?: number;
  outputTokens?: number;
  cacheReadInputTokens?: number;
};

export type SynthesisRunResult = {
  synthesis: SynthesisOutput;
  meta: SynthesisRunMeta;
};

function buildUserMessage(claim: Claim, perception: Perception): string {
  const vin = claim.vehicle.vin ? ` (VIN ${claim.vehicle.vin})` : "";
  return `═══ AGENT'S TEXT CLAIM ═══
Claim ID: ${claim.id}
Policyholder: ${claim.policyholder.name}  (Policy ${claim.policyholder.policyNumber})
Vehicle: ${claim.vehicle.year} ${claim.vehicle.make} ${claim.vehicle.model}${vin}
Accident: ${claim.accident.date} @ ${claim.accident.location}
Description (verbatim, as captured by claim agent at intake):
  ${claim.accident.description}

═══ STAGE 1 PERCEPTION (vision pass — blind to the above) ═══
${JSON.stringify(perception, null, 2)}

═══ TASK ═══
Apply the reasoning order from the system prompt:
  STEP 1 cross-check → STEP 2 detected damage → STEP 3 severity (Stage 1 is the FLOOR) →
  STEP 4 estimate + cost breakdown → STEP 5 rationale → STEP 6 citations →
  STEP 7 confidence → STEP 8 routing.

Produce the SynthesisOutput object via the provided JSON schema. DO NOT emit an eval block — Stage 3 owns evaluation. Do not restate these instructions.`;
}

export async function runSynthesis(
  claim: Claim,
  perception: Perception,
  client: OpenAI,
): Promise<SynthesisRunResult> {
  const userText = buildUserMessage(claim, perception);

  const startedAt = performance.now();

  const response = await client.chat.completions.create({
    model: SYNTHESIS_MODEL,
    temperature: 0.2,
    max_completion_tokens: 4096,
    messages: [
      { role: "system", content: SYNTHESIS_SYSTEM_PROMPT },
      { role: "user", content: userText },
    ],
    response_format: {
      type: "json_schema",
      json_schema: {
        name: "synthesis_output",
        schema: toOpenAIStrictSchema(synthesisJSONSchema()) as Record<
          string,
          unknown
        >,
        strict: true,
      },
    },
  });

  const latencyMs = Math.round(performance.now() - startedAt);

  const choice = response.choices[0];
  if (!choice) throw new Error("Stage 2 synthesis: no choices in response");
  if (choice.message.refusal) {
    throw new Error(
      `Stage 2 synthesis refused by model: ${choice.message.refusal}`,
    );
  }
  const raw = choice.message.content;
  if (!raw) throw new Error("Stage 2 synthesis: empty content");

  const parsed = JSON.parse(raw);
  const normalized = normalizeNullableOptionals(parsed);
  const synthesis = SynthesisOutputSchema.parse(normalized) as SynthesisOutput;

  // Apply the Stage 1 floor defensively — model is instructed not to lower
  // severity, but we enforce it programmatically. Floor only; the model is
  // still allowed to escalate.
  const floored = enforceSeverityFloor(synthesis, perception.severity);

  const usage = response.usage;
  return {
    synthesis: floored,
    meta: {
      latencyMs,
      model: SYNTHESIS_MODEL,
      provider: "openai",
      inputTokens: usage?.prompt_tokens,
      outputTokens: usage?.completion_tokens,
      cacheReadInputTokens: usage?.prompt_tokens_details?.cached_tokens,
    },
  };
}

// OpenAI strict mode encodes our optional fields as `T | null` — the model
// emits null when omitting them. Zod's `.optional()` expects undefined or
// absent. Walk the response and convert every `null` back to `undefined` so
// SynthesisOutputSchema parses cleanly.
function normalizeNullableOptionals(value: unknown): unknown {
  if (value === null) return undefined;
  if (Array.isArray(value)) {
    return value.map(normalizeNullableOptionals);
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      const normalized = normalizeNullableOptionals(v);
      if (normalized !== undefined) out[k] = normalized;
    }
    return out;
  }
  return value;
}

// Severity ordering for the floor check.
const SEVERITY_RANK: Record<Severity, number> = {
  low: 0,
  medium: 1,
  high: 2,
  catastrophic: 3,
};

function enforceSeverityFloor(
  synthesis: SynthesisOutput,
  floorSeverity: Severity,
): SynthesisOutput {
  if (SEVERITY_RANK[synthesis.severity] >= SEVERITY_RANK[floorSeverity]) {
    return synthesis;
  }
  return {
    ...synthesis,
    severity: floorSeverity,
    routingReason: `${synthesis.routingReason} [Severity floor: Stage 1 perception classified ${floorSeverity}; synthesis attempted to lower to ${synthesis.severity}, overridden.]`,
  };
}

