"use client";

import Image from "next/image";
import Link from "next/link";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AuditDrawer } from "@/components/audit-drawer";
import { ResetClaimButton } from "@/components/reset-claim-button";
import { Button } from "@/components/ui/button";
import { EditableIntake } from "@/components/workbench/editable-intake";
import { VisionPassPanel } from "@/components/workbench/vision-pass-panel";
import { cn } from "@/lib/utils";
import {
  currency,
  currencyPrecise,
  laborTotalForLine,
  partsTotalForLine,
  recomputeBreakdown,
} from "@/lib/cost-math";
import { SEVERITY_LABEL, SEVERITY_TONE_FILLED } from "@/lib/severity";
import type {
  Claim,
  CostBreakdown,
  CrossCheckVerdict,
  Decision,
  EstimateLineItem,
  EvalResult,
  LaborDetail,
  OperationCode,
  RecommendedAction,
} from "@/lib/types";
import { CitePopover } from "./cite-popover";
import { EditableNumber, EditableText } from "./editable";

// ───────────────────────────────────────────────────────────────────────
// Display tables
// ───────────────────────────────────────────────────────────────────────

const OPERATION_TONE: Record<OperationCode, string> = {
  "R&R": "bg-rose-50 text-rose-800",
  "R&I": "bg-orange-50 text-orange-800",
  REPR: "bg-amber-100 text-amber-900",
  REF: "bg-indigo-100 text-indigo-900",
  BLEND: "bg-sky-100 text-sky-900",
  DIAG: "bg-slate-100 text-slate-700",
  ALGN: "bg-slate-100 text-slate-700",
  SUBL: "bg-purple-100 text-purple-900",
};

const ACTION_VERB: Record<RecommendedAction, string> = {
  expedited_review: "Approve",
  human_review: "Review",
  request_more_photos: "Hold",
  escalate_senior_adjuster: "Escalate",
};

const ACTION_CHIP_LABEL: Record<RecommendedAction, string> = {
  expedited_review: "Expedited review",
  human_review: "Human review",
  request_more_photos: "Request more photos",
  escalate_senior_adjuster: "Escalate to senior adjuster",
};

const ACTION_CHIP_TONE: Record<RecommendedAction, string> = {
  expedited_review: "bg-emerald-100 text-emerald-900",
  human_review: "bg-amber-100 text-amber-900",
  request_more_photos: "bg-orange-100 text-orange-900",
  escalate_senior_adjuster: "bg-rose-100 text-rose-900",
};

const DECISION_LABEL: Record<Decision["action"], string> = {
  approve: "Approved",
  edit: "Edits saved",
  request_photos: "Photos requested",
  escalate: "Escalated to senior adjuster",
};

const DECISION_TONE: Record<Decision["action"], string> = {
  approve: "text-emerald-700",
  edit: "text-slate-700",
  request_photos: "text-orange-700",
  escalate: "text-rose-700",
};

// Hand-mapped damage regions for the seeded photos.
// In production these coords would come from the VLM (bounding boxes).
const DAMAGE_REGIONS: Record<
  string,
  { left: string; top: string; width: string; height: string; label: string }
> = {
  "CLM-1042": {
    left: "22%",
    top: "46%",
    width: "56%",
    height: "22%",
    label: "front bumper · scratch + paint transfer",
  },
  "CLM-1043": {
    left: "55%",
    top: "55%",
    width: "30%",
    height: "22%",
    label: "rear quarter-panel · ~6in dent",
  },
};

// ───────────────────────────────────────────────────────────────────────
// Root
// ───────────────────────────────────────────────────────────────────────

export function ClaimWorkbench({ claim }: { claim: Claim }) {
  const router = useRouter();
  const assessment = claim.assessment;

  const initialSnapshot = useMemo(
    () =>
      assessment?.costBreakdown
        ? JSON.stringify(assessment.costBreakdown)
        : null,
    [assessment?.costBreakdown],
  );
  const [breakdown, setBreakdown] = useState<CostBreakdown | undefined>(
    assessment?.costBreakdown,
  );
  const [decision, setDecision] = useState<Decision | undefined>(claim.decision);
  const [pendingAction, setPendingAction] = useState<Decision["action"] | null>(
    null,
  );
  const [activeRegion, setActiveRegion] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const dirty = useMemo(() => {
    if (!breakdown || !initialSnapshot) return false;
    return JSON.stringify(breakdown) !== initialSnapshot;
  }, [breakdown, initialSnapshot]);

  const editedLineCount = breakdown
    ? breakdown.lineItems.filter((l) => l.edited).length
    : 0;

  function updateLine(
    idx: number,
    mut: (line: EstimateLineItem) => EstimateLineItem,
  ) {
    setBreakdown((prev) => {
      if (!prev) return prev;
      const lines = prev.lineItems.map((l, i) =>
        i === idx ? { ...mut(l), edited: true } : l,
      );
      return recomputeBreakdown({ ...prev, lineItems: lines });
    });
  }

  function updateLineLabor(idx: number, patch: Partial<LaborDetail>) {
    updateLine(idx, (line) => {
      if (!line.labor) return line;
      return { ...line, labor: { ...line.labor, ...patch } };
    });
  }

  function updateLineDescription(idx: number, description: string) {
    updateLine(idx, (line) => ({ ...line, description }));
  }

  function deleteLine(idx: number) {
    setBreakdown((prev) => {
      if (!prev) return prev;
      const lines = prev.lineItems.filter((_, i) => i !== idx);
      return recomputeBreakdown({ ...prev, lineItems: lines });
    });
  }

  function addLine() {
    setBreakdown((prev) => {
      if (!prev) return prev;
      const newLine: EstimateLineItem = {
        operation: "REPR",
        description: "New line — describe operation",
        labor: { hours: 1, category: "body", rate: 165 },
        edited: true,
      };
      return recomputeBreakdown({
        ...prev,
        lineItems: [...prev.lineItems, newLine],
      });
    });
  }

  function resetAll() {
    if (!assessment?.costBreakdown) return;
    setBreakdown(JSON.parse(JSON.stringify(assessment.costBreakdown)));
    setError(null);
  }

  async function saveBreakdown(): Promise<boolean> {
    if (!breakdown) return true;
    const res = await fetch("/api/breakdown", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ claimId: claim.id, breakdown }),
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      setError(body.error ?? `Save failed (${res.status})`);
      return false;
    }
    return true;
  }

  async function submitDecision(action: Decision["action"]) {
    setPendingAction(action);
    setError(null);
    try {
      // For approve/edit, persist any pending breakdown edits first
      // so the audit log records the actual numbers being approved.
      if ((action === "approve" || action === "edit") && dirty) {
        const ok = await saveBreakdown();
        if (!ok) return;
      }
      const res = await fetch("/api/decision", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ claimId: claim.id, action }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setError(body.error ?? `Decision failed (${res.status})`);
        return;
      }
      const result = (await res.json()) as { decision: Decision };
      setDecision(result.decision);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setPendingAction(null);
    }
  }

  return (
    <div className="-mx-6 -my-8">
      <Chrome claim={claim} editedCount={editedLineCount} decision={decision} />
      {assessment ? (
        <>
          <VerdictBar
            netPayable={breakdown?.netPayable}
            confidence={assessment.confidence}
            recommendedAction={assessment.recommendedAction}
            routingReason={assessment.routingReason}
            evalPassCount={
              Object.values(assessment.eval).filter((e) => e.pass).length
            }
            evalTotal={Object.keys(assessment.eval).length}
            vsComparable={breakdown?.vsComparable}
            crossCheck={assessment.crossCheck}
            crossCheckRationale={assessment.crossCheckRationale}
            decision={decision}
            pendingAction={pendingAction}
            dirty={dirty}
            onDecide={submitDecision}
          />
          <div className="mx-auto max-w-6xl space-y-4 px-6 py-6">
            {error && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900">
                {error}
              </div>
            )}
            <EvidenceCard
              claim={claim}
              activeRegion={activeRegion}
              setActiveRegion={setActiveRegion}
            />
            <MetadataStrip claim={claim} />
            {claim.perception && (
              <VisionPassPanel
                perception={claim.perception}
                crossCheck={assessment.crossCheck}
                crossCheckRationale={assessment.crossCheckRationale}
              />
            )}
            {breakdown && (
              <CostSection
                breakdown={breakdown}
                dirty={dirty}
                editedCount={editedLineCount}
                onUpdateLineLabor={updateLineLabor}
                onUpdateLineDescription={updateLineDescription}
                onDeleteLine={deleteLine}
                onAddLine={addLine}
                onResetAll={resetAll}
              />
            )}
            <EvalSection result={assessment.eval} />
            <Hotkeys />
          </div>
        </>
      ) : (
        <NoAssessment claim={claim} />
      )}
    </div>
  );
}

// ───────────────────────────────────────────────────────────────────────
// Chrome (top breadcrumb)
// ───────────────────────────────────────────────────────────────────────

function Chrome({
  claim,
  editedCount,
  decision,
}: {
  claim: Claim;
  editedCount: number;
  decision: Decision | undefined;
}) {
  return (
    <header className="border-b border-stone-200 bg-stone-50 px-6 py-4">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-3 gap-y-2">
        <Link
          href="/"
          className="font-mono text-[11px] uppercase tracking-wider text-slate-500 hover:text-slate-900"
        >
          ← Claims
        </Link>
        <span className="font-mono text-[12px] text-slate-500">{claim.id}</span>
        <span className="text-slate-300">·</span>
        <span className="font-serif text-[17px] font-medium text-slate-900">
          {claim.policyholder.name}
        </span>
        <span className="text-slate-300">·</span>
        <span className="text-sm text-slate-600">
          {claim.vehicle.year} {claim.vehicle.make} {claim.vehicle.model}
        </span>
        <span className="flex-1" />
        {decision ? (
          <span
            className={cn(
              "rounded-full border border-stone-200 bg-white px-3 py-1 text-xs font-medium",
              DECISION_TONE[decision.action],
            )}
          >
            {DECISION_LABEL[decision.action]}
          </span>
        ) : editedCount > 0 ? (
          <span className="rounded-full border border-amber-300 bg-amber-100 px-3 py-1 text-xs font-medium text-amber-900">
            Modified by agent · {editedCount}{" "}
            {editedCount === 1 ? "line" : "lines"}
          </span>
        ) : claim.assessment ? (
          <span className="rounded-full border border-stone-200 bg-white px-3 py-1 text-xs text-slate-600">
            Assessed
          </span>
        ) : (
          <span className="rounded-full border border-stone-200 bg-white px-3 py-1 text-xs text-slate-600">
            New
          </span>
        )}
        <ResetClaimButton
          claimId={claim.id}
          hasArtifacts={
            !!claim.assessment ||
            !!claim.perception ||
            !!claim.decision ||
            claim.auditLog.length > 1
          }
        />
        <AuditDrawer entries={claim.auditLog} />
      </div>
    </header>
  );
}

// ───────────────────────────────────────────────────────────────────────
// Sticky verdict bar
// ───────────────────────────────────────────────────────────────────────

const CROSS_CHECK_CHIP_LABEL: Record<CrossCheckVerdict, string> = {
  consistent: "Text ↔ photos consistent",
  text_overstates: "Agent text overstates",
  text_understates: "Agent text understates",
  contradictory: "Text vs photos contradict",
};

const CROSS_CHECK_CHIP_TONE: Record<CrossCheckVerdict, string> = {
  consistent: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  text_overstates: "bg-amber-50 text-amber-800 ring-amber-200",
  text_understates: "bg-amber-50 text-amber-800 ring-amber-200",
  contradictory: "bg-rose-50 text-rose-800 ring-rose-200",
};

function VerdictBar({
  netPayable,
  confidence,
  recommendedAction,
  routingReason,
  evalPassCount,
  evalTotal,
  vsComparable,
  crossCheck,
  crossCheckRationale,
  decision,
  pendingAction,
  dirty,
  onDecide,
}: {
  netPayable: number | undefined;
  confidence: number;
  recommendedAction: RecommendedAction;
  routingReason: string;
  evalPassCount: number;
  evalTotal: number;
  vsComparable?: CostBreakdown["vsComparable"];
  crossCheck?: CrossCheckVerdict;
  crossCheckRationale?: string;
  decision: Decision | undefined;
  pendingAction: Decision["action"] | null;
  dirty: boolean;
  onDecide: (a: Decision["action"]) => void;
}) {
  const verb = ACTION_VERB[recommendedAction];
  const verbTone =
    recommendedAction === "expedited_review"
      ? "text-emerald-700"
      : recommendedAction === "escalate_senior_adjuster"
        ? "text-rose-700"
        : "text-amber-700";

  const deltaAbs = vsComparable ? Math.abs(vsComparable.deltaPercent) : 0;
  const deltaTone =
    deltaAbs < 5
      ? "text-emerald-700"
      : deltaAbs < 15
        ? "text-amber-700"
        : "text-rose-700";

  return (
    <div className="sticky top-0 z-20 border-b border-stone-200 bg-white px-6 py-4 shadow-[0_1px_3px_rgba(20,20,20,0.04)]">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <h2 className="font-serif text-[22px] leading-tight font-medium tracking-tight text-slate-900">
              <span className={cn("font-semibold", verbTone)}>{verb}</span>{" "}
              {netPayable != null ? (
                <strong className="tabular-nums">
                  {currencyPrecise(netPayable)}
                </strong>
              ) : (
                <span className="text-slate-400">—</span>
              )}{" "}
              <span className="font-normal text-slate-600">net payout</span>
            </h2>
            <div className="flex items-center gap-2 font-mono text-xs text-slate-500">
              <span className="inline-block h-1.5 w-20 overflow-hidden rounded-full bg-stone-200">
                <span
                  className="block h-full bg-emerald-600"
                  style={{ width: `${Math.max(0, Math.min(100, confidence))}%` }}
                />
              </span>
              {Math.round(confidence)}% confidence
            </div>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600">
            <span
              className={cn(
                "rounded px-2 py-0.5 font-medium",
                ACTION_CHIP_TONE[recommendedAction],
              )}
            >
              {ACTION_CHIP_LABEL[recommendedAction]}
            </span>
            {crossCheck && (
              <span
                title={crossCheckRationale ?? ""}
                className={cn(
                  "cursor-help rounded px-2 py-0.5 font-medium ring-1",
                  CROSS_CHECK_CHIP_TONE[crossCheck],
                )}
              >
                {CROSS_CHECK_CHIP_LABEL[crossCheck]}
              </span>
            )}
            <span>
              {evalPassCount}/{evalTotal} eval pass
            </span>
            {vsComparable && (
              <>
                <span className="text-stone-400">·</span>
                <span>
                  Estimate{" "}
                  <span className={cn("font-mono font-medium", deltaTone)}>
                    {vsComparable.deltaPercent >= 0 ? "+" : ""}
                    {vsComparable.deltaPercent.toFixed(1)}%
                  </span>{" "}
                  vs carrier median
                </span>
              </>
            )}
            <span className="hidden sm:inline text-stone-400">·</span>
            <span className="hidden sm:inline italic text-slate-500">
              {routingReason}
            </span>
          </div>
        </div>

        {decision ? (
          <div className={cn("text-right text-sm font-medium", DECISION_TONE[decision.action])}>
            ✓ {DECISION_LABEL[decision.action]}
            <div className="mt-0.5 font-mono text-[10.5px] text-slate-500">
              {new Date(decision.decidedAt).toLocaleString(undefined, {
                month: "short",
                day: "numeric",
                hour: "numeric",
                minute: "2-digit",
              })}
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              onClick={() => onDecide("approve")}
              disabled={pendingAction !== null}
            >
              {pendingAction === "approve"
                ? "Approving…"
                : dirty
                  ? "Save & approve"
                  : "Approve"}
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => onDecide("edit")}
              disabled={pendingAction !== null || !dirty}
              title={dirty ? "Save edits without approving" : "No pending edits"}
            >
              {pendingAction === "edit" ? "Saving…" : "Save edits"}
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => onDecide("request_photos")}
              disabled={pendingAction !== null}
            >
              {pendingAction === "request_photos"
                ? "Sending…"
                : "Request more photos"}
            </Button>
            <Button
              size="sm"
              variant="destructive"
              onClick={() => onDecide("escalate")}
              disabled={pendingAction !== null}
            >
              {pendingAction === "escalate" ? "Escalating…" : "Escalate"}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

// ───────────────────────────────────────────────────────────────────────
// Evidence card — photo + AI reasoning paired
// ───────────────────────────────────────────────────────────────────────

function EvidenceCard({
  claim,
  activeRegion,
  setActiveRegion,
}: {
  claim: Claim;
  activeRegion: string | null;
  setActiveRegion: (r: string | null) => void;
}) {
  const a = claim.assessment;
  const photos = useMemo(
    () =>
      claim.photoUrls && claim.photoUrls.length > 0
        ? claim.photoUrls
        : [claim.photoUrl],
    [claim.photoUrls, claim.photoUrl],
  );
  const [selectedIdx, setSelectedIdx] = useState(0);
  const activePhoto = photos[Math.min(selectedIdx, photos.length - 1)] ?? photos[0];

  if (!a) return null;
  const region = DAMAGE_REGIONS[claim.id];
  const imageRegionCite = a.citations.find(
    (c) => c.sourceType === "image_region",
  );
  // Damage-region overlay only makes sense on the primary photo (idx 0) —
  // hand-mapped coords are tied to that specific image.
  const showOverlay =
    selectedIdx === 0 && !!region && activeRegion === "image_region";
  const multi = photos.length > 1;

  return (
    <section className="grid overflow-hidden rounded-xl border border-stone-200 bg-white shadow-[0_1px_3px_rgba(20,20,20,0.04)] lg:grid-cols-[1.05fr_1fr]">
      <div className="flex flex-col bg-slate-900 lg:min-h-[420px]">
        <div className="relative aspect-[4/3] w-full flex-1 lg:aspect-auto">
          <Image
            key={activePhoto}
            src={activePhoto}
            alt={`Damage photo ${selectedIdx + 1} of ${photos.length} for ${claim.id}`}
            fill
            sizes="(min-width: 1024px) 56vw, 100vw"
            className="object-cover"
            unoptimized
          />
          {region && selectedIdx === 0 && (
            <div
              className={cn(
                "pointer-events-none absolute rounded-md border-2 border-amber-300 bg-amber-300/10 shadow-[0_0_0_2px_rgba(0,0,0,0.35)] transition-opacity duration-200",
                showOverlay ? "opacity-100" : "opacity-0",
              )}
              style={{
                left: region.left,
                top: region.top,
                width: region.width,
                height: region.height,
              }}
            >
              <span className="absolute -top-7 left-0 inline-flex items-center rounded-md bg-amber-300 px-2 py-0.5 font-mono text-[10.5px] font-medium text-slate-900">
                {region.label}
              </span>
            </div>
          )}
          {multi && (
            <div className="absolute right-3 top-3 rounded bg-black/55 px-2 py-1 font-mono text-[10.5px] text-white/90 backdrop-blur-sm">
              {selectedIdx + 1} / {photos.length}
            </div>
          )}
          {claim.imageCredit && selectedIdx === 0 && (
            <div className="absolute bottom-3 left-3 rounded bg-black/40 px-2 py-1 font-mono text-[10.5px] text-white/80 backdrop-blur-sm">
              photo · {claim.imageCredit.author}
            </div>
          )}
        </div>
        {multi && (
          <div className="flex gap-2 overflow-x-auto border-t border-white/10 bg-slate-950/60 px-3 py-2">
            {photos.map((url, idx) => {
              const active = idx === selectedIdx;
              return (
                <button
                  key={url}
                  type="button"
                  onClick={() => setSelectedIdx(idx)}
                  aria-label={`View photo ${idx + 1}`}
                  aria-pressed={active}
                  className={cn(
                    "relative h-14 w-20 flex-none overflow-hidden rounded ring-1 transition",
                    active
                      ? "ring-2 ring-amber-300"
                      : "ring-white/15 hover:ring-white/40",
                  )}
                >
                  <Image
                    src={url}
                    alt=""
                    fill
                    sizes="80px"
                    className="object-cover"
                    unoptimized
                  />
                  {idx === 0 && (
                    <span className="absolute left-0.5 top-0.5 rounded bg-slate-900/85 px-1 font-mono text-[8.5px] uppercase tracking-wide text-white">
                      primary
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="flex flex-col gap-4 p-6">
        <div>
          <SectionKicker>Detected damage</SectionKicker>
          <h3 className="mt-1 font-serif text-[18px] font-medium leading-snug text-slate-900">
            {a.detectedDamage.area} — {a.detectedDamage.type}
          </h3>
          <p className="mt-1 text-sm text-slate-600">
            Parts: {a.detectedDamage.partIds.join(", ")}
          </p>
          <span
            className={cn(
              "mt-3 inline-flex items-center gap-2 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1",
              SEVERITY_TONE_FILLED[a.severity],
            )}
          >
            <span className="inline-block h-1.5 w-1.5 rounded-full bg-current" />
            {SEVERITY_LABEL[a.severity]}
          </span>
        </div>

        <div>
          <SectionKicker>Rationale</SectionKicker>
          <p className="mt-1 text-sm leading-relaxed text-slate-900">
            {a.rationale}
          </p>
        </div>

        <div>
          <SectionKicker>Citations</SectionKicker>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {a.citations.map((c, i) => (
              <button
                key={i}
                type="button"
                onMouseEnter={() => {
                  if (c.sourceType === "image_region") {
                    setActiveRegion("image_region");
                    if (selectedIdx !== 0) setSelectedIdx(0);
                  }
                }}
                onMouseLeave={() =>
                  c.sourceType === "image_region" && setActiveRegion(null)
                }
                onFocus={() => {
                  if (c.sourceType === "image_region") {
                    setActiveRegion("image_region");
                    if (selectedIdx !== 0) setSelectedIdx(0);
                  }
                }}
                onBlur={() =>
                  c.sourceType === "image_region" && setActiveRegion(null)
                }
                title={c.evidence}
                className={cn(
                  "rounded-md border bg-stone-50 px-2.5 py-1 text-xs text-slate-700 transition-colors hover:border-amber-300 hover:bg-amber-50",
                  c.sourceType === "image_region" && activeRegion === "image_region"
                    ? "border-amber-400 bg-amber-50"
                    : "border-stone-200",
                )}
              >
                {c.sourceType === "image_region" && <span className="mr-1">⌖</span>}
                {c.label}
              </button>
            ))}
          </div>
          {imageRegionCite && region && (
            <p className="mt-2 text-[11px] italic text-slate-500">
              Hover the image-region citation to highlight the damage on the
              photo.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}

function SectionKicker({ children }: { children: React.ReactNode }) {
  return (
    <div className="font-mono text-[10.5px] font-medium tracking-[0.08em] uppercase text-slate-500">
      {children}
    </div>
  );
}

// ───────────────────────────────────────────────────────────────────────
// Metadata strip
// ───────────────────────────────────────────────────────────────────────

function MetadataStrip({ claim }: { claim: Claim }) {
  return (
    <section className="grid gap-4 rounded-xl border border-stone-200 bg-stone-50/70 px-5 py-4 sm:grid-cols-2 lg:grid-cols-4">
      <Meta label="Policy" value={claim.policyholder.policyNumber} mono />
      <Meta label="VIN" value={claim.vehicle.vin ?? "—"} mono />
      <Meta label="Accident date" value={claim.accident.date} mono />
      <Meta label="Location" value={claim.accident.location} />
      <div className="sm:col-span-2 lg:col-span-4 border-t border-dashed border-stone-300 pt-3">
        <p className="font-serif text-sm italic text-slate-600">
          &ldquo;{claim.accident.description}&rdquo;
        </p>
      </div>
    </section>
  );
}

function Meta({
  label,
  value,
  mono = false,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div>
      <div className="font-mono text-[10.5px] tracking-[0.06em] uppercase text-slate-500">
        {label}
      </div>
      <div className={cn("mt-0.5 text-sm text-slate-900", mono && "font-mono")}>
        {value}
      </div>
    </div>
  );
}

// ───────────────────────────────────────────────────────────────────────
// Cost section
// ───────────────────────────────────────────────────────────────────────

function CostSection({
  breakdown,
  dirty,
  editedCount,
  onUpdateLineLabor,
  onUpdateLineDescription,
  onDeleteLine,
  onAddLine,
  onResetAll,
}: {
  breakdown: CostBreakdown;
  dirty: boolean;
  editedCount: number;
  onUpdateLineLabor: (idx: number, patch: Partial<LaborDetail>) => void;
  onUpdateLineDescription: (idx: number, desc: string) => void;
  onDeleteLine: (idx: number) => void;
  onAddLine: () => void;
  onResetAll: () => void;
}) {
  const [open, setOpen] = useState(true);

  return (
    <details
      open={open}
      onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}
      className="overflow-hidden rounded-xl border border-stone-200 bg-white shadow-[0_1px_3px_rgba(20,20,20,0.04)]"
    >
      <summary className="grid cursor-pointer grid-cols-[auto_1fr_auto] items-center gap-4 px-5 py-4 marker:hidden [&::-webkit-details-marker]:hidden">
        <svg
          aria-hidden
          width="14"
          height="14"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          className={cn(
            "text-slate-400 transition-transform",
            open && "rotate-90",
          )}
        >
          <path d="M6 4l4 4-4 4" />
        </svg>
        <span className="font-serif text-[16px] font-medium text-slate-900">
          Cost breakdown
        </span>
        <div className="flex items-center gap-4 font-mono text-[12px] text-slate-600">
          <span>
            {breakdown.lineItems.length} lines ·{" "}
            {breakdown.labor.totalHours.toFixed(1)} labor hrs
          </span>
          <span>
            <span className="font-medium text-slate-900">
              {currencyPrecise(breakdown.totalEstimate)}
            </span>{" "}
            total →{" "}
            <span className="font-medium text-emerald-700">
              {currencyPrecise(breakdown.netPayable)}
            </span>{" "}
            net
          </span>
        </div>
      </summary>

      <div className="border-t border-stone-200 px-5 pt-3 pb-5">
        <div className="mb-3 flex flex-wrap items-center gap-3 text-[12px]">
          <span className="text-slate-500">
            Hover any value for its source · click hours, rate, or description
            to edit
          </span>
          <span className="flex-1" />
          {dirty && (
            <>
              <span className="font-mono text-amber-700">
                {editedCount} {editedCount === 1 ? "line" : "lines"} modified
              </span>
              <button
                type="button"
                onClick={onResetAll}
                className="text-amber-700 underline underline-offset-2 hover:text-amber-900"
              >
                Reset to AI defaults
              </button>
            </>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-[13px]">
            <thead>
              <tr className="border-b border-stone-200 text-left font-mono text-[10.5px] font-medium uppercase tracking-[0.06em] text-slate-500">
                <th className="px-2 py-2 w-[58px]">Op</th>
                <th className="px-2 py-2">Description</th>
                <th className="px-2 py-2 w-[110px]">Category</th>
                <th className="px-2 py-2 w-[100px] text-right">Hrs</th>
                <th className="px-2 py-2 w-[100px] text-right">Rate</th>
                <th className="px-2 py-2 w-[110px] text-right">Line $</th>
                <th className="px-2 py-2 w-[40px]"></th>
              </tr>
            </thead>
            <tbody>
              {breakdown.lineItems.map((line, idx) => (
                <LineRow
                  key={idx}
                  idx={idx}
                  line={line}
                  onUpdateLineLabor={onUpdateLineLabor}
                  onUpdateLineDescription={onUpdateLineDescription}
                  onDeleteLine={onDeleteLine}
                />
              ))}
              <tr>
                <td colSpan={7} className="pt-3">
                  <button
                    type="button"
                    onClick={onAddLine}
                    className="rounded-md border border-dashed border-stone-300 px-3 py-1.5 text-xs text-slate-600 transition-colors hover:border-slate-700 hover:bg-stone-50 hover:text-slate-900"
                  >
                    + Add line item
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <div className="mt-5 grid gap-1.5 text-[13px] text-slate-700">
          <TotalsRow
            label={
              <>
                Labor ({breakdown.labor.totalHours.toFixed(1)} hrs @{" "}
                {currency(breakdown.labor.blendedRate)}/hr blended)
              </>
            }
            value={currencyPrecise(breakdown.labor.totalCost)}
            highlight={dirty}
          />
          <TotalsRow
            label={
              <>
                Materials &amp; shop supplies{" "}
                <CitePopover
                  kicker="Materials · source"
                  body={
                    <>
                      Paint &amp; materials{" "}
                      {currency(breakdown.materials.paintAndMaterials)}, shop
                      supplies {currency(breakdown.materials.shopSupplies)},
                      hazmat {currency(breakdown.materials.hazmatDisposal)}.
                    </>
                  }
                  footer="Mitchell paint-and-materials formula · per-panel"
                  side="bottom-left"
                >
                  <span className="font-mono text-[10.5px] text-slate-500">
                    (sources)
                  </span>
                </CitePopover>
              </>
            }
            value={currencyPrecise(breakdown.materials.total)}
          />
          <TotalsRow
            label={
              <>
                Tax ({(breakdown.tax.rate * 100).toFixed(2)}% on{" "}
                {currency(breakdown.tax.taxableBase)} taxable base)
              </>
            }
            value={currencyPrecise(breakdown.tax.amount)}
          />
          <TotalsRow
            label="Total estimate"
            value={currencyPrecise(breakdown.totalEstimate)}
            strong
          />
          <TotalsRow
            label="Less deductible (per policy)"
            value={`−${currency(breakdown.deductible)}`}
          />
          <div className="mt-1 grid grid-cols-[1fr_auto] items-baseline gap-3 border-t border-stone-300 pt-2">
            <span className="font-medium text-slate-900">Net payable</span>
            <span className="font-mono text-base font-semibold tabular-nums text-emerald-700">
              {currencyPrecise(breakdown.netPayable)}
            </span>
          </div>
        </div>

        {breakdown.vsComparable && (
          <Comparables data={breakdown.vsComparable} totalEstimate={breakdown.totalEstimate} />
        )}
      </div>
    </details>
  );
}

function LineRow({
  idx,
  line,
  onUpdateLineLabor,
  onUpdateLineDescription,
  onDeleteLine,
}: {
  idx: number;
  line: EstimateLineItem;
  onUpdateLineLabor: (idx: number, patch: Partial<LaborDetail>) => void;
  onUpdateLineDescription: (idx: number, desc: string) => void;
  onDeleteLine: (idx: number) => void;
}) {
  const lineTotal = laborTotalForLine(line) + partsTotalForLine(line);
  const opTone = OPERATION_TONE[line.operation] ?? "bg-stone-100 text-slate-700";

  return (
    <tr
      className={cn(
        "group/row border-b border-stone-100 align-top transition-colors",
        line.edited && "bg-amber-50/40",
      )}
    >
      <td className="px-2 py-3">
        <span
          className={cn(
            "inline-block rounded px-1.5 py-0.5 font-mono text-[10.5px] font-medium tracking-wider",
            opTone,
          )}
        >
          {line.operation}
        </span>
      </td>
      <td className="px-2 py-3">
        <EditableText
          value={line.description}
          onCommit={(v) => onUpdateLineDescription(idx, v)}
          modified={line.edited}
        />
      </td>
      <td className="px-2 py-3 text-slate-600">
        {line.labor ? labelize(line.labor.category) : "—"}
      </td>
      <td className="px-2 py-3 text-right">
        {line.labor ? (
          line.sources?.laborHours ? (
            <CitePopover
              kicker="Labor hours · source"
              body={line.sources.laborHours}
            >
              <EditableNumber
                value={line.labor.hours}
                onCommit={(v) => onUpdateLineLabor(idx, { hours: v })}
                step={0.5}
                modified={line.edited}
                format={(v) => v.toFixed(1)}
              />
            </CitePopover>
          ) : (
            <EditableNumber
              value={line.labor.hours}
              onCommit={(v) => onUpdateLineLabor(idx, { hours: v })}
              step={0.5}
              modified={line.edited}
              format={(v) => v.toFixed(1)}
            />
          )
        ) : (
          <span className="text-slate-300">—</span>
        )}
      </td>
      <td className="px-2 py-3 text-right">
        {line.labor ? (
          line.sources?.laborRate ? (
            <CitePopover
              kicker="Labor rate · source"
              body={line.sources.laborRate}
            >
              <EditableNumber
                value={line.labor.rate}
                onCommit={(v) => onUpdateLineLabor(idx, { rate: v })}
                step={5}
                modified={line.edited}
                prefix="$"
                format={(v) => String(Math.round(v))}
              />
            </CitePopover>
          ) : (
            <EditableNumber
              value={line.labor.rate}
              onCommit={(v) => onUpdateLineLabor(idx, { rate: v })}
              step={5}
              modified={line.edited}
              prefix="$"
              format={(v) => String(Math.round(v))}
            />
          )
        ) : (
          <span className="text-slate-300">—</span>
        )}
      </td>
      <td className="px-2 py-3 text-right font-mono font-medium tabular-nums text-slate-900">
        {currencyPrecise(lineTotal)}
      </td>
      <td className="px-2 py-3 text-right">
        <button
          type="button"
          onClick={() => onDeleteLine(idx)}
          aria-label="Delete line"
          className="rounded p-1 text-slate-400 opacity-0 transition group-hover/row:opacity-100 hover:bg-rose-50 hover:text-rose-700"
        >
          ✕
        </button>
      </td>
    </tr>
  );
}

function TotalsRow({
  label,
  value,
  strong = false,
  highlight = false,
}: {
  label: React.ReactNode;
  value: string;
  strong?: boolean;
  highlight?: boolean;
}) {
  return (
    <div className="grid grid-cols-[1fr_auto] items-baseline gap-3">
      <span className={cn("text-slate-600", strong && "font-medium text-slate-900")}>
        {label}
      </span>
      <span
        className={cn(
          "font-mono tabular-nums text-slate-700",
          strong && "font-semibold text-slate-900",
          highlight && "rounded bg-amber-100/60 px-2",
        )}
      >
        {value}
      </span>
    </div>
  );
}

function Comparables({
  data,
  totalEstimate,
}: {
  data: NonNullable<CostBreakdown["vsComparable"]>;
  totalEstimate: number;
}) {
  const deltaTone =
    Math.abs(data.deltaPercent) < 5
      ? "bg-emerald-100 text-emerald-800"
      : Math.abs(data.deltaPercent) < 15
        ? "bg-amber-100 text-amber-800"
        : "bg-rose-100 text-rose-800";
  return (
    <div className="mt-4 flex flex-wrap items-center gap-4 rounded-lg border border-stone-200 bg-stone-50 px-4 py-3 text-[13px] text-slate-700">
      <span>vs. comparable claims:</span>
      <span>
        carrier median{" "}
        <span className="font-mono font-medium text-slate-900">
          {currency(data.carrierMedian)}
        </span>
      </span>
      <span>
        this estimate{" "}
        <span className="font-mono font-medium text-slate-900">
          {currencyPrecise(totalEstimate)}
        </span>
      </span>
      <span
        className={cn(
          "rounded px-2 py-0.5 font-mono text-xs font-medium",
          deltaTone,
        )}
      >
        {data.deltaPercent >= 0 ? "+" : ""}
        {data.deltaPercent.toFixed(1)}% vs median
      </span>
      <span className="ml-auto text-[11px] text-slate-500">
        {data.sampleSize} settled claims · {data.cohortDescription}
      </span>
    </div>
  );
}

// ───────────────────────────────────────────────────────────────────────
// Eval section
// ───────────────────────────────────────────────────────────────────────

const EVAL_LABEL: Record<string, string> = {
  imageQuality: "Image quality acceptable",
  damageIdentification: "Damage region detected",
  estimateReasonableness: "Estimate vs. comparables",
  severityRiskAlignment: "Severity classifier in range",
  explanationQuality: "Explanation quality",
  citationCompleteness: "Citation completeness",
};

// Which dimensions are owned by the deterministic rule layer (eval-rules.ts)
// vs. the LLM judge (Stage 3). Used to badge each row so reviewers can see
// at a glance which evaluator scored which dimension.
const RULE_OWNED_EVAL: Record<keyof EvalResult, boolean> = {
  imageQuality: true,
  estimateReasonableness: true,
  damageIdentification: false,
  severityRiskAlignment: false,
  explanationQuality: false,
  citationCompleteness: false,
};

function EvalSection({ result }: { result: EvalResult }) {
  const entries = Object.entries(result) as [
    keyof EvalResult,
    { reasoning?: string; pass: boolean; reason: string },
  ][];
  const passCount = entries.filter(([, d]) => d.pass).length;
  const total = entries.length;
  const [open, setOpen] = useState(false);

  return (
    <details
      open={open}
      onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}
      className="overflow-hidden rounded-xl border border-stone-200 bg-white shadow-[0_1px_3px_rgba(20,20,20,0.04)]"
    >
      <summary className="grid cursor-pointer grid-cols-[auto_1fr_auto] items-center gap-4 px-5 py-4 marker:hidden [&::-webkit-details-marker]:hidden">
        <svg
          aria-hidden
          width="14"
          height="14"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          className={cn("text-slate-400 transition-transform", open && "rotate-90")}
        >
          <path d="M6 4l4 4-4 4" />
        </svg>
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className="font-serif text-[16px] font-medium text-slate-900">
            Eval results
          </span>
          <span className="font-mono text-[10.5px] uppercase tracking-[0.06em] text-slate-500">
            Stage 3 judge + rule layer
          </span>
        </div>
        <div className="flex items-center gap-4 font-mono text-[12px] text-slate-600">
          <span
            className={cn(
              "font-medium",
              passCount === total ? "text-emerald-700" : "text-amber-700",
            )}
          >
            {passCount} / {total} pass
          </span>
        </div>
      </summary>
      <div className="border-t border-stone-200 px-5 pt-3 pb-5">
        <p className="mb-3 text-[11.5px] italic text-slate-500">
          Rule-owned dimensions (image quality, estimate reasonableness) are
          scored deterministically. Judge-owned dimensions are scored by an
          independent LLM judge with reasoning emitted before the verdict.
        </p>
        <ul className="grid gap-2">
          {entries.map(([key, dim]) => (
            <li
              key={key}
              className="overflow-hidden rounded-md border border-stone-200"
            >
              <EvalDimRow
                label={EVAL_LABEL[key] ?? key}
                ruleOwned={RULE_OWNED_EVAL[key]}
                pass={dim.pass}
                reason={dim.reason}
                reasoning={dim.reasoning}
              />
            </li>
          ))}
        </ul>
      </div>
    </details>
  );
}

function EvalDimRow({
  label,
  ruleOwned,
  pass,
  reason,
  reasoning,
}: {
  label: string;
  ruleOwned: boolean;
  pass: boolean;
  reason: string;
  reasoning?: string;
}) {
  const [showReasoning, setShowReasoning] = useState(false);
  const hasReasoning = !!reasoning && reasoning.trim().length > 0;

  return (
    <div>
      <div className="grid grid-cols-[18px_1fr_auto] items-start gap-2 px-3 py-2 text-[13px]">
        <span
          className={cn(
            "mt-0.5 inline-flex h-4 w-4 items-center justify-center rounded-full text-[10px] font-bold",
            pass
              ? "bg-emerald-100 text-emerald-700"
              : "bg-rose-100 text-rose-700",
          )}
        >
          {pass ? "✓" : "✕"}
        </span>
        <div>
          <div className="flex flex-wrap items-baseline gap-x-2">
            <span className="font-medium text-slate-900">{label}</span>
            <span
              className={cn(
                "rounded px-1.5 py-0.5 font-mono text-[9.5px] uppercase tracking-wide",
                ruleOwned
                  ? "bg-slate-100 text-slate-600"
                  : "bg-indigo-50 text-indigo-700",
              )}
            >
              {ruleOwned ? "rule" : "judge"}
            </span>
          </div>
          <div
            className={cn(
              "mt-0.5 text-[12px]",
              pass ? "text-slate-500" : "text-rose-700",
            )}
          >
            {reason}
          </div>
        </div>
        {hasReasoning && (
          <button
            type="button"
            onClick={() => setShowReasoning((v) => !v)}
            className="rounded border border-stone-200 px-1.5 py-0.5 font-mono text-[10px] text-slate-600 hover:border-slate-400 hover:bg-stone-50 hover:text-slate-900"
            aria-expanded={showReasoning}
          >
            {showReasoning ? "Hide reasoning" : "Reasoning"}
          </button>
        )}
      </div>
      {hasReasoning && showReasoning && (
        <div className="border-t border-dashed border-stone-200 bg-stone-50/60 px-3 py-2 text-[12px] leading-relaxed text-slate-700">
          <div className="mb-0.5 font-mono text-[10px] uppercase tracking-[0.06em] text-slate-500">
            Chain of thought · generated before the verdict
          </div>
          {reasoning}
        </div>
      )}
    </div>
  );
}

// ───────────────────────────────────────────────────────────────────────
// No assessment fallback
// ───────────────────────────────────────────────────────────────────────

function NoAssessment({ claim }: { claim: Claim }) {
  return <EditableIntake claim={claim} />;
}

// ───────────────────────────────────────────────────────────────────────
// Hotkey footer hint
// ───────────────────────────────────────────────────────────────────────

function Hotkeys() {
  return (
    <div className="mt-3 flex flex-wrap items-center gap-4 text-[11px] text-slate-500">
      <span>
        <Kbd>A</Kbd> approve
      </span>
      <span>
        <Kbd>R</Kbd> request photos
      </span>
      <span>
        <Kbd>⇧ Esc</Kbd> escalate
      </span>
      <span className="ml-auto">
        Decisions write to <span className="font-mono">audit_log</span>
      </span>
    </div>
  );
}

function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="rounded border border-stone-300 border-b-2 bg-white px-1.5 py-0.5 font-mono text-[10.5px] text-slate-600">
      {children}
    </kbd>
  );
}

function labelize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
