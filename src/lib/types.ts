export type ClaimStatus =
  | "submitted"
  | "assessed"
  | "approved"
  | "edited"
  | "escalated"
  | "awaiting_evidence"
  | "complete";

export type RecommendedAction =
  | "expedited_review"
  | "human_review"
  | "request_more_photos"
  | "escalate_senior_adjuster";

export type Severity = "low" | "medium" | "high" | "catastrophic";

export type CitationSourceType =
  | "image_region"
  | "cost_db"
  | "comparable_claim"
  | "policy_rule"
  | "eval_criterion";

export type CitationField =
  | "detected_damage"
  | "severity"
  | "estimate"
  | "routing"
  | "next_step";

export type Citation = {
  field: CitationField;
  label: string;
  evidence: string;
  sourceType: CitationSourceType;
};

// `reasoning` is generated FIRST in JSON output order to force chain-of-thought
// before the pass/reason verdict. This kills the post-hoc rationalization bias
// the eval judge would otherwise have when scoring its own conclusions.
export type EvalDim = { reasoning: string; pass: boolean; reason: string };

export type CrossCheckVerdict =
  | "consistent"
  | "text_overstates"
  | "text_understates"
  | "contradictory";

export type EvalResult = {
  imageQuality: EvalDim;
  damageIdentification: EvalDim;
  estimateReasonableness: EvalDim;
  severityRiskAlignment: EvalDim;
  explanationQuality: EvalDim;
  citationCompleteness: EvalDim;
};

// ── Stage 1 perception types (blind vision pass) ────────────────────────────
export type DamageType =
  | "scratch"
  | "paint_transfer"
  | "dent"
  | "crease"
  | "puncture"
  | "crack"
  | "shattered_glass"
  | "deformation"
  | "panel_displacement"
  | "fluid_leak"
  | "airbag_deployed"
  | "fire_damage"
  | "missing_part"
  | "other";

export type DamageObservation = {
  location: string;
  damageType: DamageType;
  approximateSize: string;
  structuralComponentInvolved: boolean;
  observationConfidence: number;
  evidenceLabel: string;
};

export type Perception = {
  damageObservations: DamageObservation[];
  structuralConcern: { flag: boolean; reason: string };
  photoQualityIssue: string | null;
  severity: Severity;
  severityRationale: string;
  overallConfidence: number;
};

export type LineItem = {
  label: string;
  partsCost: number;
  laborHours: number;
  laborRate: number;
};

// ── Rich cost-breakdown types (Mitchell / CCC / Audatex shape) ──
export type PartSource = "OEM" | "aftermarket" | "recycled" | "remanufactured";
export type LaborCategory =
  | "body"
  | "paint"
  | "mechanical"
  | "frame"
  | "refinish"
  | "diagnostic";
export type OperationCode =
  | "R&R"
  | "R&I"
  | "REPR"
  | "REF"
  | "BLEND"
  | "DIAG"
  | "ALGN"
  | "SUBL";

export type PartDetail = {
  partNumber?: string;
  source: PartSource;
  unitCost: number;
  quantity: number;
  markup: number; // 0.25 = 25% markup over unitCost*quantity
};

export type LaborDetail = {
  hours: number;
  category: LaborCategory;
  rate: number;
};

export type LineSources = {
  partCost?: string;
  laborHours?: string;
  laborRate?: string;
};

export type EstimateLineItem = {
  operation: OperationCode;
  description: string;
  part?: PartDetail;
  labor?: LaborDetail;
  note?: string;
  sources?: LineSources;
  edited?: boolean;
};

export type LaborByCategory = { hours: number; cost: number };

export type SubletItem = {
  description: string;
  vendor?: string;
  cost: number;
};

export type CostBreakdown = {
  lineItems: EstimateLineItem[];
  parts: {
    oem: number;
    aftermarket: number;
    recycled: number;
    remanufactured: number;
    total: number; // includes markup
  };
  labor: {
    body: LaborByCategory;
    paint: LaborByCategory;
    mechanical: LaborByCategory;
    frame: LaborByCategory;
    refinish: LaborByCategory;
    diagnostic: LaborByCategory;
    totalHours: number;
    totalCost: number;
    blendedRate: number;
  };
  materials: {
    paintAndMaterials: number;
    shopSupplies: number;
    hazmatDisposal: number;
    total: number;
  };
  sublet?: {
    items: SubletItem[];
    total: number;
  };
  subtotal: number; // parts.total + labor.totalCost + materials.total + sublet?.total
  tax: {
    rate: number; // 0.0925
    taxableBase: number; // varies by state — CA taxes parts + materials, not labor
    amount: number;
  };
  deductible: number;
  totalEstimate: number; // subtotal + tax
  netPayable: number; // totalEstimate - deductible
  vsComparable?: {
    carrierMedian: number;
    deltaPercent: number; // positive = above median
    sampleSize: number;
    cohortDescription: string;
  };
};

export type Assessment = {
  detectedDamage: { area: string; type: string; partIds: string[] };
  severity: Severity;
  estimate: { low: number; point: number; high: number; currency: "USD" };
  lineItems: LineItem[];
  costBreakdown?: CostBreakdown;
  confidence: number;
  rationale: string;
  citations: Citation[];
  eval: EvalResult;
  recommendedAction: RecommendedAction;
  routingReason: string;
  // Stage 2 cross-check verdict. Optional because canned seed assessments
  // pre-date the 3-stage pipeline; populated on every live assessment.
  crossCheck?: CrossCheckVerdict;
  crossCheckRationale?: string;
};

export type Decision = {
  action: "approve" | "edit" | "request_photos" | "escalate";
  editedLineItems?: LineItem[];
  note?: string;
  decidedAt: string;
};

export type AuditEntry = {
  at: string;
  actor: "system" | "agent";
  event: string;
  payload?: unknown;
};

export type ImageCredit = {
  author: string;
  license: string;
  source: string;
  sourcePage: string;
};

export type Claim = {
  id: string;
  submittedAt: string;
  policyholder: { name: string; policyNumber: string };
  vehicle: { year: number; make: string; model: string; vin?: string };
  accident: { date: string; location: string; description: string };
  photoUrl: string;
  photoUrls?: string[];
  imageCredit?: ImageCredit;
  status: ClaimStatus;
  assessment?: Assessment;
  decision?: Decision;
  auditLog: AuditEntry[];
  cannedAssessment?: Assessment;
  // Stage 1 perception output. Populated by the orchestrator after the vision
  // pass runs; promoted from `cannedPerception` during seed hydration for
  // canned demo claims that pre-author their vision-pass output.
  perception?: Perception;
  cannedPerception?: Perception;
};
