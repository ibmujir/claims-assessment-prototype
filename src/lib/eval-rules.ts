import { imageSize } from "image-size";
import type {
  Assessment,
  EvalDim,
  RecommendedAction,
  Severity,
} from "./types";

const MIN_WIDTH = 800;
const MIN_HEIGHT = 600;

// Per the routing policy in the system prompt: low severity expedites at
// $3K, medium caps the auto-handle envelope at $5K, high/catastrophic carry
// no ceiling (those are escalation paths anyway).
const SEVERITY_ESTIMATE_CEILING: Record<Severity, number | null> = {
  low: 3000,
  medium: 5000,
  high: null,
  catastrophic: null,
};

function fmtMoney(n: number) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(n);
}

function imageQualityRule(width: number, height: number): EvalDim {
  const reasoning = `Deterministic rule check: image dimensions (${width}×${height}px) compared against the ${MIN_WIDTH}×${MIN_HEIGHT} minimum required for assessable detail. This is a pixel-count gate, not a judgment call — the LLM judge does not score this dimension.`;
  if (width >= MIN_WIDTH && height >= MIN_HEIGHT) {
    return {
      reasoning,
      pass: true,
      reason: `Image is ${width}×${height}px (rule check: meets ${MIN_WIDTH}×${MIN_HEIGHT} minimum).`,
    };
  }
  return {
    reasoning,
    pass: false,
    reason: `Image is ${width}×${height}px — below the ${MIN_WIDTH}×${MIN_HEIGHT} minimum for assessable detail (rule check).`,
  };
}

function estimateCeilingRule(
  severity: Severity,
  pointEstimate: number,
): EvalDim {
  const ceiling = SEVERITY_ESTIMATE_CEILING[severity];
  const reasoning = `Deterministic rule check: severity-cost ceiling for ${severity} severity is ${ceiling === null ? "uncapped (escalation paths handle these routes)" : fmtMoney(ceiling)}, compared against the point estimate ${fmtMoney(pointEstimate)}. This is a policy-table lookup, not a judgment call — the LLM judge does not score this dimension.`;
  if (ceiling === null) {
    return {
      reasoning,
      pass: true,
      reason: `No estimate ceiling applies to ${severity} severity (rule check).`,
    };
  }
  if (pointEstimate <= ceiling) {
    return {
      reasoning,
      pass: true,
      reason: `Estimate ${fmtMoney(pointEstimate)} is within the ${fmtMoney(ceiling)} ceiling for ${severity} severity (rule check).`,
    };
  }
  return {
    reasoning,
    pass: false,
    reason: `Estimate ${fmtMoney(pointEstimate)} exceeds the ${fmtMoney(ceiling)} ceiling for ${severity} severity (rule check).`,
  };
}

// Apply the two rule-based eval dimensions on top of the LLM's output.
// Adjusts recommendedAction + routingReason if a rule failure forces a
// safer route than what the LLM picked. This is the governance layer in
// PRD §5 — recommendation coverage is broad, but routing is gated.
export function applyRuleBasedEvals(
  assessment: Assessment,
  imageBytes: Buffer,
): { assessment: Assessment; overrides: string[] } {
  const overrides: string[] = [];
  let width = 0;
  let height = 0;
  try {
    const dims = imageSize(new Uint8Array(imageBytes));
    width = dims.width ?? 0;
    height = dims.height ?? 0;
  } catch {
    // Couldn't read dimensions — mark image quality as failing on that basis.
  }

  const imageQuality = imageQualityRule(width, height);
  const estimateReasonableness = estimateCeilingRule(
    assessment.severity,
    assessment.estimate.point,
  );

  if (imageQuality.pass !== assessment.eval.imageQuality.pass) {
    overrides.push("imageQuality");
  }
  if (
    estimateReasonableness.pass !==
    assessment.eval.estimateReasonableness.pass
  ) {
    overrides.push("estimateReasonableness");
  }

  let recommendedAction: RecommendedAction = assessment.recommendedAction;
  let routingReason = assessment.routingReason;

  if (!imageQuality.pass) {
    recommendedAction = "request_more_photos";
    routingReason = `Request more photos: ${imageQuality.reason}`;
  } else if (
    !estimateReasonableness.pass &&
    (recommendedAction === "expedited_review")
  ) {
    recommendedAction = "human_review";
    routingReason = `Human review: ${estimateReasonableness.reason}`;
  }

  return {
    assessment: {
      ...assessment,
      eval: {
        ...assessment.eval,
        imageQuality,
        estimateReasonableness,
      },
      recommendedAction,
      routingReason,
    },
    overrides,
  };
}
