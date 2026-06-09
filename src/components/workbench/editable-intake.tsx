"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import type { FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Field, Section, TextAreaField } from "@/components/form-fields";
import type { Claim } from "@/lib/types";

// Phased progress shown while /api/assess runs. Timings approximate a 10-15s
// live-mode call; if the response lands sooner we jump straight to refresh.
const PHASES: { atMs: number; label: string }[] = [
  { atMs: 0, label: "Saving edits…" },
  { atMs: 700, label: "Reading photos…" },
  { atMs: 2000, label: "Analyzing damage with vision model…" },
  { atMs: 5500, label: "Pulling parts catalog & labor rates…" },
  { atMs: 9000, label: "Building cost estimate…" },
  { atMs: 12500, label: "Running evals & routing…" },
  { atMs: 16000, label: "Finalizing assessment…" },
];

export function EditableIntake({ claim }: { claim: Claim }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [phaseIdx, setPhaseIdx] = useState(0);
  const [resetTick, setResetTick] = useState(0); // bump to force re-mount inputs
  const formRef = useRef<HTMLFormElement | null>(null);
  const startedAtRef = useRef<number | null>(null);
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(
    () => () => {
      if (tickRef.current) clearInterval(tickRef.current);
    },
    [],
  );

  const photos =
    claim.photoUrls && claim.photoUrls.length > 0
      ? claim.photoUrls
      : [claim.photoUrl];

  const startPhases = () => {
    startedAtRef.current = performance.now();
    setPhaseIdx(0);
    if (tickRef.current) clearInterval(tickRef.current);
    tickRef.current = setInterval(() => {
      const started = startedAtRef.current;
      if (started == null) return;
      const elapsed = performance.now() - started;
      let idx = 0;
      for (let i = 0; i < PHASES.length; i++) {
        if (elapsed >= PHASES[i].atMs) idx = i;
      }
      setPhaseIdx(idx);
    }, 400);
  };
  const stopPhases = () => {
    if (tickRef.current) clearInterval(tickRef.current);
    tickRef.current = null;
    startedAtRef.current = null;
  };

  function resetEdits() {
    formRef.current?.reset();
    setResetTick((t) => t + 1);
    setError(null);
  }

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);

    const fd = new FormData(e.currentTarget);
    const yearRaw = (fd.get("vehicleYear") ?? "").toString().trim();
    const year = Number.parseInt(yearRaw, 10);
    if (!Number.isFinite(year) || year < 1980 || year > 2030) {
      setError("Vehicle year must be between 1980 and 2030.");
      return;
    }

    const vinRaw = (fd.get("vehicleVin") ?? "").toString().trim();
    const patch = {
      policyholder: {
        name: (fd.get("policyholderName") ?? "").toString().trim(),
        policyNumber: (fd.get("policyNumber") ?? "").toString().trim(),
      },
      vehicle: {
        year,
        make: (fd.get("vehicleMake") ?? "").toString().trim(),
        model: (fd.get("vehicleModel") ?? "").toString().trim(),
        vin: vinRaw === "" ? null : vinRaw,
      },
      accident: {
        date: (fd.get("accidentDate") ?? "").toString().trim(),
        location: (fd.get("accidentLocation") ?? "").toString().trim(),
        description: (fd.get("accidentDescription") ?? "").toString().trim(),
      },
    };

    startPhases();
    startTransition(async () => {
      try {
        const res = await fetch("/api/assess", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            claimId: claim.id,
            mode: "live",
            claim: patch,
          }),
        });
        if (!res.ok) {
          const body = (await res.json().catch(() => ({}))) as {
            error?: string;
          };
          setError(body.error ?? `Run failed (${res.status})`);
          stopPhases();
          return;
        }
        stopPhases();
        router.refresh();
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
        stopPhases();
      }
    });
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-6 py-8">
      <div>
        <div className="font-mono text-[10.5px] font-medium tracking-[0.08em] uppercase text-slate-500">
          Review &amp; run · {claim.id}
        </div>
        <h2 className="mt-1 font-serif text-[22px] font-medium tracking-tight text-slate-900">
          Confirm intake details, then run the agent
        </h2>
        <p className="mt-1.5 text-sm text-slate-600">
          Correct anything the policyholder mistyped before sending the case to
          the vision model. Edits are persisted to the claim record and logged
          to the audit trail.
        </p>
      </div>

      <section>
        <div className="mb-2 font-mono text-[10.5px] font-medium uppercase tracking-[0.08em] text-slate-500">
          Photos · {photos.length}
        </div>
        <div className="flex gap-2 overflow-x-auto rounded-lg border border-stone-200 bg-stone-50 p-3">
          {photos.map((url, idx) => (
            <div
              key={url}
              className="relative h-24 w-32 flex-none overflow-hidden rounded border border-stone-200 bg-slate-900"
            >
              <Image
                src={url}
                alt={`Damage photo ${idx + 1} for ${claim.id}`}
                fill
                sizes="128px"
                className="object-cover"
                unoptimized
              />
              <span className="absolute left-1 top-1 rounded bg-black/55 px-1 py-0.5 font-mono text-[9px] text-white/90">
                {idx === 0 ? "primary" : `#${idx + 1}`}
              </span>
            </div>
          ))}
        </div>
        <p className="mt-1.5 text-[11px] text-slate-500">
          Customer-provided evidence — read only at this stage.
        </p>
      </section>

      <form
        ref={formRef}
        onSubmit={onSubmit}
        key={resetTick}
        className="space-y-5 rounded-lg border border-stone-200 bg-white p-6 shadow-sm"
      >
        <Section title="Policyholder">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label="Name"
              name="policyholderName"
              required
              disabled={pending}
              defaultValue={claim.policyholder.name}
            />
            <Field
              label="Policy number"
              name="policyNumber"
              mono
              required
              disabled={pending}
              defaultValue={claim.policyholder.policyNumber}
            />
          </div>
        </Section>

        <Section title="Vehicle">
          <div className="grid gap-3 sm:grid-cols-4">
            <Field
              label="Year"
              name="vehicleYear"
              type="number"
              min={1980}
              max={2030}
              required
              disabled={pending}
              defaultValue={claim.vehicle.year}
            />
            <Field
              label="Make"
              name="vehicleMake"
              required
              disabled={pending}
              defaultValue={claim.vehicle.make}
            />
            <Field
              label="Model"
              name="vehicleModel"
              required
              disabled={pending}
              defaultValue={claim.vehicle.model}
            />
            <Field
              label="VIN"
              name="vehicleVin"
              mono
              disabled={pending}
              defaultValue={claim.vehicle.vin ?? ""}
            />
          </div>
        </Section>

        <Section title="Accident">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label="Date"
              name="accidentDate"
              type="date"
              required
              disabled={pending}
              defaultValue={claim.accident.date}
            />
            <Field
              label="Location"
              name="accidentLocation"
              required
              disabled={pending}
              defaultValue={claim.accident.location}
            />
          </div>
          <div className="mt-3">
            <TextAreaField
              label="Description"
              name="accidentDescription"
              rows={3}
              required
              disabled={pending}
              defaultValue={claim.accident.description}
            />
          </div>
        </Section>

        {pending && (
          <div className="rounded-lg border border-stone-200 bg-stone-50 px-4 py-3">
            <ul className="space-y-1.5 font-mono text-[12px]">
              {PHASES.map((p, i) => {
                const done = i < phaseIdx;
                const active = i === phaseIdx;
                return (
                  <li
                    key={p.label}
                    className={
                      done
                        ? "text-slate-400"
                        : active
                          ? "text-slate-900"
                          : "text-slate-300"
                    }
                  >
                    <span className="mr-2 inline-block w-3 text-center">
                      {done ? "✓" : active ? "›" : "·"}
                    </span>
                    {p.label}
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        {error && (
          <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-900">
            <div className="font-medium">Assessment failed</div>
            <div className="mt-0.5 text-red-800">{error}</div>
          </div>
        )}

        <div className="flex items-center justify-between gap-2 border-t pt-4">
          <p className="text-[11px] text-slate-500">
            Uses live mode when{" "}
            <span className="font-mono">OPENAI_API_KEY</span> and{" "}
            <span className="font-mono">ANTHROPIC_API_KEY</span> are set;
            otherwise falls back to the heuristic synthetic generator.
          </p>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={resetEdits}
              disabled={pending}
            >
              Reset edits
            </Button>
            <Button type="submit" disabled={pending} className="gap-2">
              {pending ? (
                <>
                  <Spinner />
                  <span>Assessing claim…</span>
                </>
              ) : (
                <>
                  <PlayIcon />
                  <span>
                    Run Agent on {photos.length} photo
                    {photos.length === 1 ? "" : "s"}
                  </span>
                </>
              )}
            </Button>
          </div>
        </div>
      </form>
    </div>
  );
}

function Spinner() {
  return (
    <svg
      aria-hidden
      className="h-3.5 w-3.5 animate-spin"
      viewBox="0 0 16 16"
      fill="none"
    >
      <circle
        cx="8"
        cy="8"
        r="6"
        stroke="currentColor"
        strokeOpacity="0.25"
        strokeWidth="2"
      />
      <path
        d="M14 8a6 6 0 0 0-6-6"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

function PlayIcon() {
  return (
    <svg
      aria-hidden
      className="h-3 w-3"
      viewBox="0 0 12 12"
      fill="currentColor"
    >
      <path d="M3 1.5v9l8-4.5L3 1.5z" />
    </svg>
  );
}
