"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

// Testing-only control: wipes the AI assessment + pipeline audit entries
// off a claim so the same claim can be re-run through the pipeline. Keeps
// the claim metadata, photos, and any seeded canned assessment intact.

export function ResetClaimButton({
  claimId,
  hasArtifacts,
}: {
  claimId: string;
  hasArtifacts: boolean;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onClick() {
    if (
      !window.confirm(
        "Reset this claim?\n\nThis wipes the assessment, perception, decision, and pipeline audit entries so the claim can be re-run through the AI pipeline. Claim metadata and photos are preserved.",
      )
    ) {
      return;
    }
    setError(null);
    setPending(true);
    try {
      const res = await fetch("/api/reset", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ claimId }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setError(body.error ?? `Reset failed (${res.status})`);
        return;
      }
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex items-center gap-1">
      <button
        type="button"
        onClick={onClick}
        disabled={pending || !hasArtifacts}
        title={
          hasArtifacts
            ? "Testing: reset claim to pre-AI state and re-run the pipeline"
            : "Nothing to reset — claim has no AI artifacts yet"
        }
        className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs text-amber-900 hover:border-amber-300 hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-50"
      >
        <span aria-hidden>↺</span>
        <span>{pending ? "Resetting…" : "Reset"}</span>
      </button>
      {error && (
        <span className="text-[11px] text-rose-700" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}
