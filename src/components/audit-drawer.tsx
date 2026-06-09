"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import type { AuditEntry } from "@/lib/types";

const EVENT_LABEL: Record<string, string> = {
  ai_assessment_generated: "AI assessment generated",
  agent_approve: "Agent approved claim",
  agent_edit: "Agent edited assessment",
  agent_request_photos: "Agent requested more photos",
  agent_escalate: "Agent escalated to senior adjuster",
  eval_rules_applied: "Rule-layer overrides applied",
  stage1_perception: "Stage 1 · Vision pass",
  stage2_synthesis: "Stage 2 · Synthesis",
  stage3_eval: "Stage 3 · LLM judge",
  claim_created: "Claim created",
  auto_escalated_to_senior_adjuster: "Auto-escalated to senior adjuster",
  auto_approved: "Auto-approved (expedite policy)",
  approval_email_sent: "Approval email sent",
  receipts_received: "Receipts received",
  claim_closed: "Claim closed",
  repair_estimate_flagged: "Repair estimate flagged",
  intake_edited_before_assessment: "Intake edited before assessment",
  breakdown_edited: "Cost breakdown edited",
};

const ACTION_DISPLAY: Record<string, string> = {
  expedited_review: "Expedited review",
  human_review: "Human review",
  request_more_photos: "Request more photos",
  escalate_senior_adjuster: "Escalate to senior adjuster",
};

const CROSS_CHECK_LABEL: Record<string, string> = {
  consistent: "Text ↔ photos consistent",
  text_overstates: "Agent text overstates",
  text_understates: "Agent text understates",
  contradictory: "Text vs photos contradict",
};

// Events that belong to the 3-stage AI pipeline — these get the indigo
// "pipeline" tag and the rich payload renderer. Everything else uses the
// generic key-value fallback.
const PIPELINE_EVENTS = new Set([
  "stage1_perception",
  "stage2_synthesis",
  "stage3_eval",
  "eval_rules_applied",
]);

function humanizeEvent(event: string): string {
  return EVENT_LABEL[event] ?? event;
}

function formatAt(iso: string) {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
  }).format(new Date(iso));
}

function fmtTokens(n: number | undefined): string | null {
  if (n == null) return null;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
}

function fmtLatency(ms: number | undefined): string | null {
  if (ms == null) return null;
  if (ms >= 1000) return `${(ms / 1000).toFixed(1)}s`;
  return `${ms}ms`;
}

function asObject(p: unknown): Record<string, unknown> | null {
  if (!p || typeof p !== "object") return null;
  return p as Record<string, unknown>;
}

function formatGenericPayload(payload: unknown): string | null {
  const obj = asObject(payload);
  if (!obj) return null;
  const parts: string[] = [];
  if (typeof obj.mode === "string") parts.push(`Mode: ${obj.mode}`);
  if (typeof obj.recommendedAction === "string") {
    parts.push(
      `Recommended: ${ACTION_DISPLAY[obj.recommendedAction] ?? obj.recommendedAction}`,
    );
  }
  if (typeof obj.note === "string" && obj.note.length > 0) {
    parts.push(`Note: ${obj.note}`);
  }
  if (obj.hasEdits === true) parts.push("Includes edits");
  if (typeof obj.reason === "string" && obj.reason.length > 0) {
    parts.push(obj.reason);
  }
  return parts.length > 0 ? parts.join(" · ") : null;
}

export function AuditDrawer({ entries }: { entries: AuditEntry[] }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  const pipelineCount = entries.filter((e) =>
    PIPELINE_EVENTS.has(e.event),
  ).length;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-600 hover:border-slate-300 hover:bg-slate-50"
      >
        Audit log
        <span className="rounded-full bg-slate-100 px-1.5 font-mono text-[10px] text-slate-600">
          {entries.length}
        </span>
      </button>
      {open && (
        <div className="fixed inset-0 z-50">
          <button
            type="button"
            aria-label="Close audit log"
            onClick={() => setOpen(false)}
            className="absolute inset-0 bg-black/30 transition-opacity"
          />
          <aside className="absolute top-0 right-0 flex h-full w-[520px] max-w-full flex-col bg-white shadow-xl">
            <div className="flex items-center justify-between border-b px-6 py-4">
              <div>
                <h2 className="text-base font-semibold tracking-tight">
                  Audit log
                </h2>
                <p className="text-xs text-slate-500">
                  {entries.length} event{entries.length === 1 ? "" : "s"} recorded
                  {pipelineCount > 0 && (
                    <>
                      {" "}
                      ·{" "}
                      <span className="font-medium text-indigo-700">
                        {pipelineCount} pipeline
                      </span>
                    </>
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                aria-label="Close"
              >
                <span aria-hidden>✕</span>
              </button>
            </div>
            <div className="flex-1 overflow-y-auto px-6 py-4">
              {entries.length === 0 ? (
                <p className="text-sm text-slate-500">No events yet.</p>
              ) : (
                <ol className="space-y-2.5">
                  {[...entries].reverse().map((entry, idx) => (
                    <li key={idx}>
                      <AuditEntryCard entry={entry} />
                    </li>
                  ))}
                </ol>
              )}
            </div>
            <div className="border-t bg-slate-50 px-6 py-3">
              <p className="text-xs leading-relaxed text-slate-500">
                Every disagreement between Stage 2 and Stage 3 is a labeled
                training example for the next fine-tune of the carrier-specific
                VLM. Pipeline events surface latency, token usage, and
                stage-level decisions. See{" "}
                <span className="font-medium text-slate-700">PRD §8</span>.
              </p>
            </div>
          </aside>
        </div>
      )}
    </>
  );
}

function AuditEntryCard({ entry }: { entry: AuditEntry }) {
  const isPipeline = PIPELINE_EVENTS.has(entry.event);

  return (
    <div
      className={cn(
        "rounded-md border p-3",
        isPipeline
          ? "border-indigo-200 bg-indigo-50/40"
          : "border-slate-200 bg-white",
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <span
            className={cn(
              "inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wider",
              entry.actor === "agent"
                ? "border-blue-200 bg-blue-50 text-blue-700"
                : "border-slate-200 bg-slate-50 text-slate-600",
            )}
          >
            {entry.actor}
          </span>
          {isPipeline && (
            <span className="rounded-md border border-indigo-200 bg-indigo-100 px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider text-indigo-800">
              pipeline
            </span>
          )}
        </div>
        <span className="font-mono text-[11px] text-slate-500">
          {formatAt(entry.at)}
        </span>
      </div>
      <div className="mt-1.5 text-sm font-medium text-slate-900">
        {humanizeEvent(entry.event)}
      </div>
      <PipelinePayload entry={entry} />
    </div>
  );
}

function PipelinePayload({ entry }: { entry: AuditEntry }) {
  const obj = asObject(entry.payload);
  if (!obj) return null;

  switch (entry.event) {
    case "stage1_perception":
      return <Stage1Payload payload={obj} />;
    case "stage2_synthesis":
      return <Stage2Payload payload={obj} />;
    case "stage3_eval":
      return <Stage3Payload payload={obj} />;
    case "eval_rules_applied":
      return <RuleOverridesPayload payload={obj} />;
    default:
      const generic = formatGenericPayload(entry.payload);
      return generic ? (
        <div className="mt-1 text-xs text-slate-600">{generic}</div>
      ) : null;
  }
}

function Stage1Payload({ payload }: { payload: Record<string, unknown> }) {
  const sev = String(payload.severity ?? "—");
  const obs = Number(payload.observationCount ?? 0);
  const structural = payload.structuralConcern === true;
  const hasPhotoIssue = !!payload.photoQualityIssue;
  const conf = Number(payload.overallConfidence ?? 0);
  return (
    <div className="mt-2 space-y-1.5">
      <div className="flex flex-wrap gap-1.5">
        <Chip label={`severity: ${sev}`} tone={severityChipTone(sev)} />
        <Chip label={`${obs} observation${obs === 1 ? "" : "s"}`} />
        <Chip label={`${Math.round(conf)}% confidence`} />
        {structural && <Chip label="structural concern" tone="rose" />}
        {hasPhotoIssue && <Chip label="photo quality issue" tone="orange" />}
      </div>
      <CostLine payload={payload} />
    </div>
  );
}

function Stage2Payload({ payload }: { payload: Record<string, unknown> }) {
  const crossCheck = String(payload.crossCheck ?? "");
  const sev = String(payload.severity ?? "—");
  const action = String(payload.recommendedAction ?? "");
  const estimate = Number(payload.estimatePoint ?? 0);
  const conf = Number(payload.confidence ?? 0);
  const hasCost = payload.hasCostBreakdown === true;
  const floored = payload.severityFloored === true;
  return (
    <div className="mt-2 space-y-1.5">
      <div className="flex flex-wrap gap-1.5">
        {crossCheck && (
          <Chip
            label={CROSS_CHECK_LABEL[crossCheck] ?? crossCheck}
            tone={crossCheck === "consistent" ? "emerald" : "amber"}
          />
        )}
        <Chip label={`severity: ${sev}`} tone={severityChipTone(sev)} />
        {floored && (
          <Chip label="escalated above Stage 1 floor" tone="amber" />
        )}
        <Chip
          label={ACTION_DISPLAY[action] ?? action}
          tone={routingChipTone(action)}
        />
        {estimate > 0 && <Chip label={`$${estimate.toLocaleString()}`} />}
        <Chip label={`${Math.round(conf)}% confidence`} />
        {!hasCost && <Chip label="cost breakdown omitted" tone="amber" />}
      </div>
      <CostLine payload={payload} />
    </div>
  );
}

function Stage3Payload({ payload }: { payload: Record<string, unknown> }) {
  const mode = String(payload.mode ?? "live");
  if (mode === "disabled") {
    return (
      <div className="mt-2">
        <Chip label="STAGE3_JUDGE=off · skipped" tone="slate" />
      </div>
    );
  }
  if (mode === "failed") {
    return (
      <div className="mt-2 space-y-1.5">
        <Chip label="judge unavailable · fell back" tone="rose" />
        {typeof payload.error === "string" && (
          <div className="text-[11px] font-mono text-rose-700">
            {payload.error}
          </div>
        )}
      </div>
    );
  }
  const dims = asObject(payload.dimensions);
  const dimEntries = dims ? Object.entries(dims) : [];
  const passCount = dimEntries.filter(([, v]) => v === true).length;
  return (
    <div className="mt-2 space-y-1.5">
      <div className="flex flex-wrap gap-1.5">
        <Chip
          label={`judge: ${passCount}/${dimEntries.length} pass`}
          tone={passCount === dimEntries.length ? "emerald" : "amber"}
        />
        {dimEntries.map(([k, v]) => (
          <Chip
            key={k}
            label={k}
            tone={v === true ? "emerald" : "rose"}
            mono
          />
        ))}
      </div>
      <CostLine payload={payload} />
    </div>
  );
}

function RuleOverridesPayload({
  payload,
}: {
  payload: Record<string, unknown>;
}) {
  const overrides = Array.isArray(payload.overrides) ? payload.overrides : [];
  if (overrides.length === 0) return null;
  return (
    <div className="mt-2">
      <div className="text-[11px] text-slate-600">
        Rule layer overrode the LLM judge on:
      </div>
      <div className="mt-1 flex flex-wrap gap-1.5">
        {overrides.map((o, i) => (
          <Chip key={i} label={String(o)} tone="slate" mono />
        ))}
      </div>
    </div>
  );
}

function CostLine({ payload }: { payload: Record<string, unknown> }) {
  const provider = payload.provider as string | undefined;
  const model = payload.model as string | undefined;
  const latency = fmtLatency(payload.latencyMs as number | undefined);
  const inputTok = fmtTokens(payload.inputTokens as number | undefined);
  const outputTok = fmtTokens(payload.outputTokens as number | undefined);
  const cacheTok = fmtTokens(
    payload.cacheReadInputTokens as number | undefined,
  );
  const parts: string[] = [];
  if (latency) parts.push(latency);
  if (inputTok) parts.push(`${inputTok} in`);
  if (outputTok) parts.push(`${outputTok} out`);
  if (cacheTok) parts.push(`${cacheTok} cached`);
  if (parts.length === 0 && !model) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[10.5px] text-slate-500">
      {model && (
        <span
          className={cn(
            "rounded px-1.5 py-0.5 text-[10px]",
            provider === "openai"
              ? "bg-emerald-100 text-emerald-800"
              : "bg-amber-100 text-amber-900",
          )}
        >
          {model}
        </span>
      )}
      {parts.length > 0 && <span>{parts.join(" · ")}</span>}
    </div>
  );
}

type Tone = "slate" | "emerald" | "amber" | "rose" | "orange" | "indigo";

function Chip({
  label,
  tone = "slate",
  mono = false,
}: {
  label: string;
  tone?: Tone;
  mono?: boolean;
}) {
  const toneClass: Record<Tone, string> = {
    slate: "bg-slate-100 text-slate-700",
    emerald: "bg-emerald-100 text-emerald-800",
    amber: "bg-amber-100 text-amber-900",
    rose: "bg-rose-100 text-rose-900",
    orange: "bg-orange-100 text-orange-900",
    indigo: "bg-indigo-100 text-indigo-900",
  };
  return (
    <span
      className={cn(
        "rounded px-1.5 py-0.5 text-[11px]",
        toneClass[tone],
        mono && "font-mono text-[10.5px]",
      )}
    >
      {label}
    </span>
  );
}

function severityChipTone(sev: string): Tone {
  switch (sev) {
    case "low":
      return "emerald";
    case "medium":
      return "amber";
    case "high":
      return "orange";
    case "catastrophic":
      return "rose";
    default:
      return "slate";
  }
}

function routingChipTone(action: string): Tone {
  switch (action) {
    case "expedited_review":
      return "emerald";
    case "human_review":
      return "amber";
    case "request_more_photos":
      return "orange";
    case "escalate_senior_adjuster":
      return "rose";
    default:
      return "slate";
  }
}
