import { z } from "zod";

const Citation = z.object({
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

const EvalDim = z.object({
  // Order matters for JSON-schema-constrained generation: reasoning FIRST so
  // the judge writes its analysis before committing to pass/reason. This is
  // the lever that prevents post-hoc rationalization.
  reasoning: z.string(),
  pass: z.boolean(),
  reason: z.string(),
});

const EvalResult = z.object({
  imageQuality: EvalDim,
  damageIdentification: EvalDim,
  estimateReasonableness: EvalDim,
  severityRiskAlignment: EvalDim,
  explanationQuality: EvalDim,
  citationCompleteness: EvalDim,
});

const LineItem = z.object({
  label: z.string(),
  partsCost: z.number(),
  laborHours: z.number(),
  laborRate: z.number(),
});

const PartDetail = z.object({
  partNumber: z.string().optional(),
  source: z.enum(["OEM", "aftermarket", "recycled", "remanufactured"]),
  unitCost: z.number(),
  quantity: z.number(),
  markup: z.number(),
});

const LaborDetail = z.object({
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
  part: PartDetail.optional(),
  labor: LaborDetail.optional(),
  note: z.string().optional(),
  sources: LineSourcesSchema.optional(),
  edited: z.boolean().optional(),
});

const LaborByCategory = z.object({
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
    body: LaborByCategory,
    paint: LaborByCategory,
    mechanical: LaborByCategory,
    frame: LaborByCategory,
    refinish: LaborByCategory,
    diagnostic: LaborByCategory,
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

export const AssessmentSchema = z.object({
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
  lineItems: z.array(LineItem),
  costBreakdown: CostBreakdownSchema.optional(),
  confidence: z.number(),
  rationale: z.string(),
  citations: z.array(Citation),
  eval: EvalResult,
  recommendedAction: z.enum([
    "expedited_review",
    "human_review",
    "request_more_photos",
    "escalate_senior_adjuster",
  ]),
  routingReason: z.string(),
  crossCheck: z
    .enum([
      "consistent",
      "text_overstates",
      "text_understates",
      "contradictory",
    ])
    .optional(),
  crossCheckRationale: z.string().optional(),
});

export type AssessmentValidated = z.infer<typeof AssessmentSchema>;
