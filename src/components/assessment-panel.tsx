"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { SEVERITY_LABEL } from "@/lib/severity";
import type {
  Assessment,
  Citation,
  CitationField,
  CitationSourceType,
  Decision,
  EvalDim,
  EvalResult,
  RecommendedAction,
} from "@/lib/types";

type Mode = "canned" | "live";
type PanelState =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "success"; assessment: Assessment }
  | { kind: "error"; message: string };

type DecisionAction = Decision["action"];

const ACTION_LABEL: Record<RecommendedAction, string> = {
  expedited_review: "Expedited review",
  human_review: "Human review",
  request_more_photos: "Request more photos",
  escalate_senior_adjuster: "Escalate to senior adjuster",
};

const ACTION_STYLE: Record<RecommendedAction, string> = {
  expedited_review: "bg-emerald-100 text-emerald-900 border-emerald-200",
  human_review: "bg-amber-100 text-amber-900 border-amber-200",
  request_more_photos: "bg-orange-100 text-orange-900 border-orange-200",
  escalate_senior_adjuster: "bg-red-100 text-red-900 border-red-200",
};

const CITATION_FIELD_LABEL: Record<CitationField, string> = {
  detected_damage: "Detected damage",
  severity: "Severity",
  estimate: "Estimate",
  routing: "Routing",
  next_step: "Next step",
};

const SOURCE_TYPE_LABEL: Record<CitationSourceType, string> = {
  image_region: "Image region",
  cost_db: "Cost database",
  comparable_claim: "Comparable claims",
  policy_rule: "Policy rule",
  eval_criterion: "Eval criterion",
};

const EVAL_DIM_LABEL: Record<keyof EvalResult, string> = {
  imageQuality: "Image quality",
  damageIdentification: "Damage identification",
  estimateReasonableness: "Estimate reasonableness",
  severityRiskAlignment: "Severity / risk alignment",
  explanationQuality: "Explanation quality",
  citationCompleteness: "Citation completeness",
};

const DECISION_LABEL: Record<DecisionAction, string> = {
  approve: "Approved",
  edit: "Edited",
  request_photos: "Photos requested",
  escalate: "Escalated to senior adjuster",
};

const DECISION_TONE: Record<DecisionAction, string> = {
  approve: "text-emerald-700",
  edit: "text-slate-700",
  request_photos: "text-orange-700",
  escalate: "text-red-700",
};

function currency(n: number) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(n);
}

function formatDecidedAt(iso: string) {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));
}

export function AssessmentPanel({
  claimId,
  initialAssessment,
  initialDecision,
}: {
  claimId: string;
  initialAssessment?: Assessment;
  initialDecision?: Decision;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("canned");
  const [state, setState] = useState<PanelState>(
    initialAssessment
      ? { kind: "success", assessment: initialAssessment }
      : { kind: "idle" },
  );
  const [decision, setDecision] = useState<Decision | undefined>(
    initialDecision,
  );

  async function runAssessment() {
    setState({ kind: "loading" });
    try {
      const res = await fetch("/api/assess", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ claimId, mode }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setState({
          kind: "error",
          message: body.error ?? `Request failed (${res.status})`,
        });
        return;
      }
      const assessment = (await res.json()) as Assessment;
      setState({ kind: "success", assessment });
      router.refresh();
    } catch (e) {
      setState({
        kind: "error",
        message: e instanceof Error ? e.message : String(e),
      });
    }
  }

  async function submitDecision(action: DecisionAction) {
    try {
      const res = await fetch("/api/decision", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ claimId, action }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        alert(body.error ?? `Decision failed (${res.status})`);
        return;
      }
      const result = (await res.json()) as { decision: Decision };
      setDecision(result.decision);
      router.refresh();
    } catch (e) {
      alert(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-2 space-y-0">
        <CardTitle className="text-base">AI assessment</CardTitle>
        <ModeToggle mode={mode} onChange={setMode} disabled={state.kind === "loading"} />
      </CardHeader>
      <CardContent className="space-y-5">
        {state.kind === "idle" && <IdleView mode={mode} onRun={runAssessment} />}
        {state.kind === "loading" && <LoadingView mode={mode} />}
        {state.kind === "error" && (
          <ErrorView message={state.message} onRetry={runAssessment} />
        )}
        {state.kind === "success" && (
          <SuccessView
            assessment={state.assessment}
            onRerun={runAssessment}
            decision={decision}
            onDecide={submitDecision}
          />
        )}
      </CardContent>
    </Card>
  );
}

function ModeToggle({
  mode,
  onChange,
  disabled,
}: {
  mode: Mode;
  onChange: (m: Mode) => void;
  disabled?: boolean;
}) {
  return (
    <div className="inline-flex rounded-md border border-slate-200 bg-slate-50 p-0.5 text-xs">
      {(["canned", "live"] as const).map((m) => (
        <button
          key={m}
          type="button"
          disabled={disabled}
          onClick={() => onChange(m)}
          className={`rounded px-2 py-1 capitalize transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
            mode === m
              ? "bg-white font-medium text-slate-900 shadow-sm"
              : "text-slate-500 hover:text-slate-700"
          }`}
        >
          {m}
        </button>
      ))}
    </div>
  );
}

function IdleView({ mode, onRun }: { mode: Mode; onRun: () => void }) {
  return (
    <>
      <p className="text-sm text-slate-600">
        Run the vision model on this claim&apos;s photo and metadata to produce
        a structured assessment.
      </p>
      <Button onClick={onRun} className="w-full">
        Run AI assessment
      </Button>
      <p className="text-xs text-slate-500">
        {mode === "canned" ? (
          <>
            Canned mode returns a pre-written assessment shaped like a
            Scale-fine-tuned production model — no API key needed.
          </>
        ) : (
          <>
            Live mode runs the 3-stage pipeline: gpt-5.5 vision + synthesis
            (OpenAI) graded by claude-sonnet-4-6 (Anthropic), a stand-in for the
            V1 fine-tune. Requires{" "}
            <code className="rounded bg-slate-100 px-1">OPENAI_API_KEY</code>,{" "}
            <code className="rounded bg-slate-100 px-1">ANTHROPIC_API_KEY</code>,{" "}
            and a real image at <code className="rounded bg-slate-100 px-1">public/claims/</code>.
          </>
        )}
      </p>
    </>
  );
}

function LoadingView({ mode }: { mode: Mode }) {
  return (
    <div className="space-y-3 py-2 text-center">
      <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-slate-200 border-t-slate-600" />
      <p className="text-sm text-slate-600">
        Running {mode === "live" ? "live model pipeline" : "canned assessment"}…
      </p>
    </div>
  );
}

function ErrorView({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) {
  return (
    <div className="space-y-3">
      <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-900">
        <div className="font-medium">Assessment failed</div>
        <div className="mt-1 text-red-800">{message}</div>
      </div>
      <Button variant="outline" onClick={onRetry} className="w-full">
        Retry
      </Button>
    </div>
  );
}

function SuccessView({
  assessment,
  onRerun,
  decision,
  onDecide,
}: {
  assessment: Assessment;
  onRerun: () => void;
  decision: Decision | undefined;
  onDecide: (action: DecisionAction) => void;
}) {
  const a = assessment;
  return (
    <div className="space-y-5">
      <section>
        <div className="text-xs uppercase tracking-wider text-slate-500">
          Detected damage
        </div>
        <div className="mt-1 font-medium">{a.detectedDamage.area}</div>
        <div className="text-sm text-slate-600">{a.detectedDamage.type}</div>
        <div className="mt-2 inline-flex items-center gap-1.5">
          <Badge variant="outline">{SEVERITY_LABEL[a.severity]} severity</Badge>
        </div>
      </section>

      <EstimateBar
        low={a.estimate.low}
        point={a.estimate.point}
        high={a.estimate.high}
      />

      <ConfidenceBar value={a.confidence} />

      <section>
        <div className="text-xs uppercase tracking-wider text-slate-500">
          Recommended action
        </div>
        <div
          className={`mt-2 inline-flex items-center rounded-md border px-2.5 py-1 text-sm font-medium ${ACTION_STYLE[a.recommendedAction]}`}
        >
          {ACTION_LABEL[a.recommendedAction]}
        </div>
        <p className="mt-2 text-xs text-slate-600">{a.routingReason}</p>
      </section>

      <section>
        <div className="text-xs uppercase tracking-wider text-slate-500">
          Rationale
        </div>
        <p className="mt-1 text-sm leading-relaxed">{a.rationale}</p>
      </section>

      <CitationsStrip citations={a.citations} />

      <EvalPanel result={a.eval} />

      <DecisionRow decision={decision} onDecide={onDecide} />

      <Button
        variant="outline"
        onClick={onRerun}
        className="w-full text-xs text-slate-500"
        size="sm"
      >
        Re-run AI assessment
      </Button>
    </div>
  );
}

function EstimateBar({
  low,
  point,
  high,
}: {
  low: number;
  point: number;
  high: number;
}) {
  const span = Math.max(high - low, 1);
  const pointPct = ((point - low) / span) * 100;
  return (
    <section>
      <div className="text-xs uppercase tracking-wider text-slate-500">
        Estimate range
      </div>
      <div className="mt-1 flex items-baseline justify-between text-sm">
        <span className="font-mono text-slate-500">{currency(low)}</span>
        <span className="text-base font-semibold">{currency(point)}</span>
        <span className="font-mono text-slate-500">{currency(high)}</span>
      </div>
      <div className="relative mt-2 h-2 rounded-full bg-slate-100">
        <div
          className="absolute top-1/2 h-3 w-3 -translate-y-1/2 -translate-x-1/2 rounded-full border-2 border-white bg-slate-900 shadow-sm"
          style={{ left: `${pointPct}%` }}
        />
      </div>
    </section>
  );
}

function ConfidenceBar({ value }: { value: number }) {
  const tone =
    value >= 80
      ? "bg-emerald-500"
      : value >= 60
        ? "bg-amber-500"
        : "bg-red-500";
  return (
    <section>
      <div className="flex items-baseline justify-between">
        <div className="text-xs uppercase tracking-wider text-slate-500">
          Confidence
        </div>
        <div className="text-sm font-mono tabular-nums">
          {Math.round(value)}%
        </div>
      </div>
      <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-100">
        <div
          className={`h-full ${tone} transition-all`}
          style={{ width: `${Math.max(0, Math.min(100, value))}%` }}
        />
      </div>
    </section>
  );
}

function CitationsStrip({ citations }: { citations: Citation[] }) {
  const [expandedIdx, setExpandedIdx] = useState<number | null>(null);

  if (citations.length === 0) return null;

  const byField = new Map<CitationField, { citation: Citation; idx: number }[]>();
  citations.forEach((c, idx) => {
    const existing = byField.get(c.field) ?? [];
    existing.push({ citation: c, idx });
    byField.set(c.field, existing);
  });

  const expanded = expandedIdx !== null ? citations[expandedIdx] : null;

  return (
    <section>
      <div className="text-xs uppercase tracking-wider text-slate-500">
        Citations
      </div>
      <div className="mt-2 space-y-2">
        {Array.from(byField.entries()).map(([field, entries]) => (
          <div key={field} className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-medium text-slate-500 min-w-[110px]">
              {CITATION_FIELD_LABEL[field]}
            </span>
            {entries.map(({ citation, idx }) => (
              <button
                key={idx}
                type="button"
                onClick={() =>
                  setExpandedIdx((cur) => (cur === idx ? null : idx))
                }
                className={`rounded-md border px-2 py-1 text-xs transition-colors ${
                  expandedIdx === idx
                    ? "border-slate-400 bg-slate-100 text-slate-900"
                    : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
                }`}
              >
                {citation.label}
              </button>
            ))}
          </div>
        ))}
      </div>
      {expanded && (
        <div className="mt-3 rounded-md border border-slate-200 bg-slate-50 p-3">
          <div className="flex items-baseline justify-between gap-2">
            <div className="text-xs font-medium text-slate-500">
              {SOURCE_TYPE_LABEL[expanded.sourceType]}
            </div>
            <button
              type="button"
              onClick={() => setExpandedIdx(null)}
              className="text-xs text-slate-400 hover:text-slate-600"
            >
              close
            </button>
          </div>
          <div className="mt-1 text-sm font-medium">{expanded.label}</div>
          <div className="mt-1.5 text-sm text-slate-700">{expanded.evidence}</div>
        </div>
      )}
    </section>
  );
}

function EvalPanel({ result }: { result: EvalResult }) {
  const [expanded, setExpanded] = useState(false);
  const entries = Object.entries(result) as [keyof EvalResult, EvalDim][];
  const passCount = entries.filter(([, d]) => d.pass).length;
  const total = entries.length;
  const allPass = passCount === total;

  return (
    <section>
      <button
        type="button"
        onClick={() => setExpanded((e) => !e)}
        className="flex w-full items-center justify-between gap-2 rounded-md border border-slate-200 px-3 py-2 text-left hover:bg-slate-50"
      >
        <div>
          <div className="text-xs uppercase tracking-wider text-slate-500">
            Eval
          </div>
          <div className="mt-0.5 text-sm">
            <span
              className={
                allPass ? "font-medium text-emerald-700" : "font-medium text-amber-700"
              }
            >
              {passCount}/{total} pass
            </span>
            {!allPass && (
              <span className="text-slate-500">
                {" "}
                · {total - passCount} criteria failed
              </span>
            )}
          </div>
        </div>
        <span
          className={`text-slate-400 transition-transform ${expanded ? "rotate-180" : ""}`}
          aria-hidden
        >
          ▾
        </span>
      </button>
      {expanded && (
        <ul className="mt-2 space-y-1.5">
          {entries.map(([key, dim]) => (
            <li
              key={key}
              className={`flex items-start gap-2 rounded-md border px-3 py-2 text-sm ${
                dim.pass
                  ? "border-slate-200 bg-white"
                  : "border-red-200 bg-red-50"
              }`}
            >
              <span
                className={`mt-0.5 flex h-4 w-4 flex-none items-center justify-center rounded-full text-[10px] font-bold ${
                  dim.pass
                    ? "bg-emerald-100 text-emerald-700"
                    : "bg-red-100 text-red-700"
                }`}
                aria-hidden
              >
                {dim.pass ? "✓" : "✕"}
              </span>
              <div className="flex-1">
                <div className="font-medium text-slate-900">
                  {EVAL_DIM_LABEL[key]}
                </div>
                <div
                  className={`mt-0.5 text-xs ${dim.pass ? "text-slate-600" : "text-red-900"}`}
                >
                  {dim.reason}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function DecisionRow({
  decision,
  onDecide,
}: {
  decision: Decision | undefined;
  onDecide: (action: DecisionAction) => void;
}) {
  const [pendingAction, setPendingAction] = useState<DecisionAction | null>(
    null,
  );

  async function handle(action: DecisionAction) {
    setPendingAction(action);
    try {
      await onDecide(action);
    } finally {
      setPendingAction(null);
    }
  }

  return (
    <section className="rounded-md border border-slate-200 bg-slate-50 p-3">
      <div className="text-xs uppercase tracking-wider text-slate-500">
        Agent decision
      </div>
      {decision ? (
        <div className="mt-2">
          <div
            className={`text-sm font-medium ${DECISION_TONE[decision.action]}`}
          >
            {decision.action === "approve" && "✓ "}
            {DECISION_LABEL[decision.action]}
          </div>
          <div className="mt-0.5 text-xs text-slate-500">
            {formatDecidedAt(decision.decidedAt)}
            {decision.note && <span> · {decision.note}</span>}
          </div>
        </div>
      ) : (
        <div className="mt-2 flex flex-wrap gap-2">
          <Button
            size="sm"
            onClick={() => handle("approve")}
            disabled={pendingAction !== null}
          >
            {pendingAction === "approve" ? "Approving…" : "Approve"}
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => handle("edit")}
            disabled={pendingAction !== null}
          >
            {pendingAction === "edit" ? "Saving…" : "Edit"}
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => handle("request_photos")}
            disabled={pendingAction !== null}
          >
            {pendingAction === "request_photos" ? "Sending…" : "Request more photos"}
          </Button>
          <Button
            size="sm"
            variant="destructive"
            onClick={() => handle("escalate")}
            disabled={pendingAction !== null}
          >
            {pendingAction === "escalate" ? "Escalating…" : "Escalate"}
          </Button>
        </div>
      )}
    </section>
  );
}
