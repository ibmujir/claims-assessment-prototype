import { readFile } from "node:fs/promises";
import path from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import { runPerception } from "./assess-perception";
import { runSynthesis } from "./assess-synthesis";
import {
  judgeUnavailable,
  runJudge,
  type JudgeEvalOutput,
} from "./assess-eval";
import { AssessmentSchema } from "./assessment-schema";
import { applyRuleBasedEvals } from "./eval-rules";
import { appendAudit, setPerception } from "./store";
import type { Assessment, Claim, EvalDim, EvalResult } from "./types";

// ── runCanned: deterministic demo path ──────────────────────────────────────

export const CANNED_DELAY_MS = 1200;

export async function runCanned(claim: Claim): Promise<Assessment> {
  if (!claim.cannedAssessment) {
    throw new Error(`Claim ${claim.id} has no cannedAssessment`);
  }
  await new Promise((r) => setTimeout(r, CANNED_DELAY_MS));
  return claim.cannedAssessment;
}

// ── runLive: 3-stage orchestrator ───────────────────────────────────────────
//
// Stage 1 PERCEPTION (OpenAI gpt-5.5, vision, ~2.5s)
//   blind to text → Perception (severity floor for downstream)
// Stage 2 SYNTHESIS  (OpenAI gpt-5.5, text, ~2.5s)
//   perception + agent text → synthesis + crossCheck
// Stage 3 JUDGE      (Anthropic claude-sonnet-4-6, text, ~1.5s)
//   perception + synthesis → 4-dim eval (cross-family judge)
// Rules layer        (deterministic, ~5ms)
//   image + estimate ceiling → overrides on 2 dims
//
// Cross-family setup: the model that produces the answer (OpenAI) is not
// in the same family as the model that grades it (Anthropic). Different
// training run, different failure modes, structurally independent.
//
// Audit events: stage1_perception, stage2_synthesis, stage3_eval,
// eval_rules_applied. Each captures latency + token usage for the demo's
// per-stage trace panel.

export async function runLive(claim: Claim): Promise<Assessment> {
  const openaiKey = process.env.OPENAI_API_KEY;
  const anthropicKey = process.env.ANTHROPIC_API_KEY;
  const missing: string[] = [];
  if (!openaiKey) missing.push("OPENAI_API_KEY (Stages 1+2)");
  if (!anthropicKey) missing.push("ANTHROPIC_API_KEY (Stage 3)");
  if (missing.length > 0) {
    throw new Error(
      `Missing required env vars: ${missing.join(", ")}. Add to .env.local or use canned mode.`,
    );
  }

  const photoUrls =
    claim.photoUrls && claim.photoUrls.length > 0
      ? claim.photoUrls
      : [claim.photoUrl];

  const photos = await loadPhotos(photoUrls);
  const primaryImageBytes = photos[0].bytes;

  const openaiClient = new OpenAI({ apiKey: openaiKey });
  const anthropicClient = new Anthropic({ apiKey: anthropicKey });

  // ── Stage 1: PERCEPTION ──
  const { perception, meta: perceptionMeta } = await runPerception(
    photos,
    openaiClient,
  );
  // Persist perception so the workbench Vision Pass panel can render it
  // independently of the final Assessment.
  setPerception(claim.id, perception);
  appendAudit(claim.id, {
    at: new Date().toISOString(),
    actor: "system",
    event: "stage1_perception",
    payload: {
      provider: perceptionMeta.provider,
      model: perceptionMeta.model,
      severity: perception.severity,
      observationCount: perception.damageObservations.length,
      structuralConcern: perception.structuralConcern.flag,
      photoQualityIssue: perception.photoQualityIssue,
      overallConfidence: perception.overallConfidence,
      latencyMs: perceptionMeta.latencyMs,
      inputTokens: perceptionMeta.inputTokens,
      outputTokens: perceptionMeta.outputTokens,
      cacheReadInputTokens: perceptionMeta.cacheReadInputTokens,
    },
  });

  // ── Stage 2: SYNTHESIS ──
  const { synthesis, meta: synthesisMeta } = await runSynthesis(
    claim,
    perception,
    openaiClient,
  );
  appendAudit(claim.id, {
    at: new Date().toISOString(),
    actor: "system",
    event: "stage2_synthesis",
    payload: {
      provider: synthesisMeta.provider,
      model: synthesisMeta.model,
      crossCheck: synthesis.crossCheck,
      severity: synthesis.severity,
      severityFloored: synthesis.severity !== perception.severity,
      recommendedAction: synthesis.recommendedAction,
      estimatePoint: synthesis.estimate.point,
      confidence: synthesis.confidence,
      hasCostBreakdown: !!synthesis.costBreakdown,
      latencyMs: synthesisMeta.latencyMs,
      inputTokens: synthesisMeta.inputTokens,
      outputTokens: synthesisMeta.outputTokens,
      cacheReadInputTokens: synthesisMeta.cacheReadInputTokens,
    },
  });

  // ── Stage 3: JUDGE (gated by STAGE3_JUDGE env flag) ──
  const judgeMode = resolveJudgeMode();
  let judgeEval: JudgeEvalOutput;
  let judgeAuditPayload: Record<string, unknown>;
  if (judgeMode === "off") {
    judgeEval = judgeDisabledByConfig();
    judgeAuditPayload = {
      mode: "disabled",
      reason: "STAGE3_JUDGE=off",
    };
  } else {
    try {
      const judgeResult = await runJudge(
        claim,
        perception,
        synthesis,
        anthropicClient,
      );
      judgeEval = judgeResult.judgeEval;
      judgeAuditPayload = {
        mode: "live",
        provider: judgeResult.meta.provider,
        model: judgeResult.meta.model,
        dimensions: summarizeJudgePasses(judgeEval),
        latencyMs: judgeResult.meta.latencyMs,
        inputTokens: judgeResult.meta.inputTokens,
        outputTokens: judgeResult.meta.outputTokens,
        cacheReadInputTokens: judgeResult.meta.cacheReadInputTokens,
      };
    } catch (e) {
      console.error("[assess] Stage 3 judge failed; falling back:", e);
      judgeEval = judgeUnavailable();
      judgeAuditPayload = {
        mode: "failed",
        error: e instanceof Error ? e.message : String(e),
      };
    }
  }
  appendAudit(claim.id, {
    at: new Date().toISOString(),
    actor: "system",
    event: "stage3_eval",
    payload: judgeAuditPayload,
  });

  // ── Assemble final Assessment ──
  // Rule-layer dimensions get placeholders that applyRuleBasedEvals will
  // overwrite. The placeholders pass=true so they don't poison routing if
  // rules ever fail to run (which would be a bug, not a normal path).
  const eval_: EvalResult = {
    imageQuality: ruleDimensionPlaceholder("imageQuality"),
    estimateReasonableness: ruleDimensionPlaceholder("estimateReasonableness"),
    damageIdentification: judgeEval.damageIdentification,
    severityRiskAlignment: judgeEval.severityRiskAlignment,
    explanationQuality: judgeEval.explanationQuality,
    citationCompleteness: judgeEval.citationCompleteness,
  };

  // If the judge went into the unavailable fallback, force human_review so
  // an unverified assessment never auto-routes anywhere.
  let recommendedAction = synthesis.recommendedAction;
  let routingReason = synthesis.routingReason;
  if (judgeMode === "on" && allJudgeDimsFailedWithUnavailable(judgeEval)) {
    recommendedAction = "human_review";
    routingReason = `Judge unavailable — routing forced to human review. Original synthesis route: ${synthesis.recommendedAction} (${synthesis.routingReason}).`;
  }

  const assembled: Assessment = {
    detectedDamage: synthesis.detectedDamage,
    severity: synthesis.severity,
    estimate: synthesis.estimate,
    lineItems: synthesis.lineItems,
    costBreakdown: synthesis.costBreakdown,
    confidence: synthesis.confidence,
    rationale: synthesis.rationale,
    citations: synthesis.citations,
    eval: eval_,
    recommendedAction,
    routingReason,
    crossCheck: synthesis.crossCheck,
    crossCheckRationale: synthesis.crossCheckRationale,
  };

  const validated = AssessmentSchema.parse(assembled) as Assessment;

  // ── Rule layer (runs LAST as the deterministic floor) ──
  const { assessment: ruled, overrides } = applyRuleBasedEvals(
    validated,
    primaryImageBytes,
  );
  if (overrides.length > 0) {
    appendAudit(claim.id, {
      at: new Date().toISOString(),
      actor: "system",
      event: "eval_rules_applied",
      payload: { overrides },
    });
  }

  return ruled;
}

// ── helpers ─────────────────────────────────────────────────────────────────

type LoadedPhoto = {
  bytes: Buffer;
  mediaType: "image/jpeg" | "image/png" | "image/webp" | "image/gif";
  url: string;
};

async function loadPhotos(photoUrls: string[]): Promise<LoadedPhoto[]> {
  const photos: LoadedPhoto[] = [];
  for (const url of photoUrls) {
    const imagePath = path.join(process.cwd(), "public", url);
    let bytes: Buffer;
    try {
      bytes = await readFile(imagePath);
    } catch {
      throw new Error(
        `Image not found at public${url}. Drop a real photo there or use canned mode.`,
      );
    }
    photos.push({ bytes, mediaType: inferMediaType(url), url });
  }
  return photos;
}

export function inferMediaType(
  photoUrl: string,
): "image/jpeg" | "image/png" | "image/webp" | "image/gif" {
  const lower = photoUrl.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".gif")) return "image/gif";
  return "image/jpeg";
}

function resolveJudgeMode(): "on" | "off" {
  // Default ON. Set STAGE3_JUDGE=off in env to bypass the judge stage
  // entirely (demo-day insurance if the judge model is flaky live).
  return process.env.STAGE3_JUDGE === "off" ? "off" : "on";
}

function ruleDimensionPlaceholder(dim: string): EvalDim {
  return {
    reasoning: `${dim} is owned by the deterministic rule layer (eval-rules.ts), not the LLM judge. This placeholder will be overwritten by applyRuleBasedEvals downstream — if you see this verbatim in a final assessment, the rule layer did not run.`,
    pass: true,
    reason: "Placeholder — rule layer will overwrite.",
  };
}

function judgeDisabledByConfig(): JudgeEvalOutput {
  const note = (dim: string): EvalDim => ({
    reasoning: `STAGE3_JUDGE=off is set. The judge stage was skipped for this run, so ${dim} was not independently scored. Synthesis routing applies as-is; the rule layer still runs as the deterministic floor. Treat this dimension as unverified, not as confirmed.`,
    pass: true,
    reason: "Judge disabled by STAGE3_JUDGE=off. Dimension unverified.",
  });
  return {
    damageIdentification: note("damageIdentification"),
    severityRiskAlignment: note("severityRiskAlignment"),
    explanationQuality: note("explanationQuality"),
    citationCompleteness: note("citationCompleteness"),
  };
}

function allJudgeDimsFailedWithUnavailable(judge: JudgeEvalOutput): boolean {
  return (
    !judge.damageIdentification.pass &&
    !judge.severityRiskAlignment.pass &&
    !judge.explanationQuality.pass &&
    !judge.citationCompleteness.pass &&
    judge.damageIdentification.reason.includes("Judge unavailable")
  );
}

function summarizeJudgePasses(judge: JudgeEvalOutput): Record<string, boolean> {
  return {
    damageIdentification: judge.damageIdentification.pass,
    severityRiskAlignment: judge.severityRiskAlignment.pass,
    explanationQuality: judge.explanationQuality.pass,
    citationCompleteness: judge.citationCompleteness.pass,
  };
}
