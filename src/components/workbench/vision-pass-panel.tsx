"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";
import { SEVERITY_LABEL, SEVERITY_TONE_FILLED } from "@/lib/severity";
import type {
  CrossCheckVerdict,
  DamageObservation,
  DamageType,
  Perception,
} from "@/lib/types";

// ── Vision Pass panel ───────────────────────────────────────────────────────
// Renders Stage 1 (Perception) output and Stage 2 (cross-check) verdict.
// This is the visible "show your work" panel in the workbench — interviewers
// can point at it and see what the vision model concluded BEFORE it read the
// agent's claim text. The cross-check verdict is the bridge: did the photos
// and the text agree, or did the synthesizer find a divergence?

const DAMAGE_TYPE_LABEL: Record<DamageType, string> = {
  scratch: "Scratch",
  paint_transfer: "Paint transfer",
  dent: "Dent",
  crease: "Crease",
  puncture: "Puncture",
  crack: "Crack",
  shattered_glass: "Shattered glass",
  deformation: "Deformation",
  panel_displacement: "Panel displacement",
  fluid_leak: "Fluid leak",
  airbag_deployed: "Airbag deployed",
  fire_damage: "Fire damage",
  missing_part: "Missing part",
  other: "Other",
};

const CROSS_CHECK_LABEL: Record<CrossCheckVerdict, string> = {
  consistent: "Text ↔ photos consistent",
  text_overstates: "Agent text overstates",
  text_understates: "Agent text understates",
  contradictory: "Text vs photos contradict",
};

const CROSS_CHECK_TONE: Record<CrossCheckVerdict, string> = {
  consistent: "bg-emerald-100 text-emerald-900 ring-emerald-200",
  text_overstates: "bg-amber-100 text-amber-900 ring-amber-200",
  text_understates: "bg-amber-100 text-amber-900 ring-amber-200",
  contradictory: "bg-rose-100 text-rose-900 ring-rose-200",
};

const CROSS_CHECK_GLYPH: Record<CrossCheckVerdict, string> = {
  consistent: "=",
  text_overstates: ">",
  text_understates: "<",
  contradictory: "≠",
};

type Props = {
  perception: Perception;
  crossCheck?: CrossCheckVerdict;
  crossCheckRationale?: string;
};

export function VisionPassPanel({
  perception,
  crossCheck,
  crossCheckRationale,
}: Props) {
  const [open, setOpen] = useState(true);

  const obsCount = perception.damageObservations.length;
  const hasQualityIssue = perception.photoQualityIssue !== null;
  const hasStructural = perception.structuralConcern.flag;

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
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="font-serif text-[16px] font-medium text-slate-900">
            Vision pass
          </span>
          <span className="font-mono text-[10.5px] uppercase tracking-[0.06em] text-slate-500">
            Stage 1 · blind to text
          </span>
          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium ring-1",
              SEVERITY_TONE_FILLED[perception.severity],
            )}
          >
            <span className="inline-block h-1.5 w-1.5 rounded-full bg-current" />
            {SEVERITY_LABEL[perception.severity]}
          </span>
          {hasStructural && (
            <span className="rounded-md bg-rose-100 px-2 py-0.5 text-[11px] font-medium text-rose-900">
              ⚠ Structural concern
            </span>
          )}
          {hasQualityIssue && (
            <span className="rounded-md bg-orange-100 px-2 py-0.5 text-[11px] font-medium text-orange-900">
              ⚠ Photo quality
            </span>
          )}
        </div>
        <div className="flex items-center gap-3 font-mono text-[12px] text-slate-600">
          <span>
            {obsCount} {obsCount === 1 ? "observation" : "observations"}
          </span>
          <span className="text-stone-400">·</span>
          <span>{Math.round(perception.overallConfidence)}% confidence</span>
        </div>
      </summary>

      <div className="border-t border-stone-200 px-5 pt-4 pb-5">
        {/* Severity rationale */}
        <div className="mb-4 rounded-md border border-dashed border-stone-200 bg-stone-50/60 px-3 py-2">
          <div className="font-mono text-[10.5px] uppercase tracking-[0.06em] text-slate-500">
            Severity rationale
          </div>
          <p className="mt-0.5 text-[13px] leading-relaxed text-slate-900">
            {perception.severityRationale}
          </p>
        </div>

        {/* Cross-check verdict — the bridge from Stage 1 to Stage 2 */}
        {crossCheck && (
          <div className="mb-4">
            <div className="font-mono text-[10.5px] uppercase tracking-[0.06em] text-slate-500">
              Cross-check (Stage 2 — text vs photos)
            </div>
            <div className="mt-1.5 flex items-start gap-3">
              <span
                className={cn(
                  "inline-flex flex-none items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium ring-1",
                  CROSS_CHECK_TONE[crossCheck],
                )}
              >
                <span className="font-mono text-[14px] leading-none">
                  {CROSS_CHECK_GLYPH[crossCheck]}
                </span>
                {CROSS_CHECK_LABEL[crossCheck]}
              </span>
              {crossCheckRationale && (
                <p className="text-[13px] leading-relaxed text-slate-700">
                  {crossCheckRationale}
                </p>
              )}
            </div>
          </div>
        )}

        {/* Structural concern detail (only when flagged) */}
        {hasStructural && (
          <div className="mb-4 rounded-md border border-rose-200 bg-rose-50/60 px-3 py-2">
            <div className="font-mono text-[10.5px] uppercase tracking-[0.06em] text-rose-900">
              Structural concern · floors severity at HIGH
            </div>
            <p className="mt-0.5 text-[13px] leading-relaxed text-rose-900">
              {perception.structuralConcern.reason}
            </p>
          </div>
        )}

        {/* Photo quality issue (only when flagged) */}
        {hasQualityIssue && (
          <div className="mb-4 rounded-md border border-orange-200 bg-orange-50/60 px-3 py-2">
            <div className="font-mono text-[10.5px] uppercase tracking-[0.06em] text-orange-900">
              Photo quality issue
            </div>
            <p className="mt-0.5 text-[13px] leading-relaxed text-orange-900">
              {perception.photoQualityIssue}
            </p>
          </div>
        )}

        {/* Damage observations */}
        <div>
          <div className="font-mono text-[10.5px] uppercase tracking-[0.06em] text-slate-500">
            Damage observations
          </div>
          {obsCount === 0 ? (
            <p className="mt-1 text-[13px] italic text-slate-500">
              No damage observations — vision pass could not surface assessable
              damage (see photo-quality flag above).
            </p>
          ) : (
            <ul className="mt-2 grid gap-1.5">
              {perception.damageObservations.map((obs, idx) => (
                <li key={idx}>
                  <ObservationRow obs={obs} />
                </li>
              ))}
            </ul>
          )}
        </div>

        <p className="mt-4 border-t border-dashed border-stone-200 pt-3 text-[11px] italic text-slate-500">
          The vision pass runs blind to the agent&apos;s claim text. Its
          severity classification is a <strong>floor</strong> for synthesis —
          downstream stages may escalate but cannot lower.
        </p>
      </div>
    </details>
  );
}

function ObservationRow({ obs }: { obs: DamageObservation }) {
  const conf = Math.round(obs.observationConfidence);
  const confTone =
    conf >= 80
      ? "text-emerald-700"
      : conf >= 60
        ? "text-amber-700"
        : "text-rose-700";

  return (
    <div className="grid grid-cols-[1fr_auto] items-start gap-3 rounded-md border border-stone-200 bg-white px-3 py-2 text-[13px]">
      <div>
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span className="font-medium text-slate-900">{obs.location}</span>
          <span className="rounded bg-stone-100 px-1.5 py-0.5 font-mono text-[10.5px] uppercase tracking-wide text-slate-700">
            {DAMAGE_TYPE_LABEL[obs.damageType]}
          </span>
          <span className="text-slate-600">· {obs.approximateSize}</span>
          {obs.structuralComponentInvolved && (
            <span className="rounded bg-rose-50 px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase text-rose-900">
              structural
            </span>
          )}
        </div>
        <div className="mt-1 font-mono text-[11px] text-slate-500">
          ⌖ {obs.evidenceLabel}
        </div>
      </div>
      <div className={cn("font-mono text-[11.5px]", confTone)}>{conf}%</div>
    </div>
  );
}
