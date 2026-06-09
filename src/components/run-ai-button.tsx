"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";

type Variant = "inline" | "cta";

type Props = {
  claimId: string;
  variant?: Variant;
  photoCount?: number;
};

// Indicative progress phases mapped to the 3-stage pipeline. Timings are
// tuned for live-mode wall-clock (~6-9s end-to-end across the gpt-5.5 +
// claude-sonnet-4-6 pipeline); if the
// response lands sooner we jump straight to "Done" and refresh.
const PHASES: { atMs: number; label: string }[] = [
  { atMs: 0, label: "Reading photos…" },
  { atMs: 500, label: "Stage 1 · Vision pass (blind to text)…" },
  { atMs: 3000, label: "Stage 2 · Synthesis + cross-check vs claim text…" },
  { atMs: 6000, label: "Stage 3 · Independent LLM judge…" },
  { atMs: 8000, label: "Rule layer · image + estimate ceiling checks…" },
  { atMs: 9500, label: "Finalizing assessment…" },
];

export function RunAIButton({
  claimId,
  variant = "inline",
  photoCount,
}: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [phaseIdx, setPhaseIdx] = useState(0);
  const startedAtRef = useRef<number | null>(null);
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    return () => {
      if (tickRef.current) clearInterval(tickRef.current);
    };
  }, []);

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

  const onClick = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setError(null);
    startPhases();
    startTransition(async () => {
      try {
        const res = await fetch("/api/assess", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ claimId, mode: "live" }),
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
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
        stopPhases();
      }
    });
  };

  const phaseLabel = PHASES[phaseIdx]?.label ?? "Working…";

  if (variant === "inline") {
    return (
      <div className="flex flex-col gap-1">
        <Button
          size="sm"
          onClick={onClick}
          disabled={pending}
          className="h-7 w-full gap-1.5 text-xs"
        >
          {pending ? (
            <>
              <Spinner />
              <span className="truncate">Assessing…</span>
            </>
          ) : (
            <>
              <PlayIcon />
              <span>Run Agent</span>
            </>
          )}
        </Button>
        {error && <p className="text-[11px] text-red-600">{error}</p>}
      </div>
    );
  }

  // cta variant — large, with phased progress
  return (
    <div className="flex flex-col items-stretch gap-3">
      <Button
        onClick={onClick}
        disabled={pending}
        className="h-11 gap-2 text-sm"
      >
        {pending ? (
          <>
            <Spinner />
            <span>Assessing claim…</span>
          </>
        ) : (
          <>
            <PlayIcon />
            <span>
              Run Agent
              {photoCount ? ` on ${photoCount} photo${photoCount === 1 ? "" : "s"}` : ""}
            </span>
          </>
        )}
      </Button>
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
      <circle cx="8" cy="8" r="6" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2" />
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
