"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";

type Action = "approve" | "complete";

type Props = {
  claimId: string;
  action: Action;
  label: string;
  pendingLabel: string;
  variant?: "default" | "outline";
};

export function ClaimCardAction({
  claimId,
  action,
  label,
  pendingLabel,
  variant = "default",
}: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const onClick = (e: React.MouseEvent) => {
    // The card is wrapped in a Link — stop the click bubbling into navigation.
    e.preventDefault();
    e.stopPropagation();
    setError(null);
    startTransition(async () => {
      try {
        const res = await fetch("/api/decision", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ claimId, action }),
        });
        if (!res.ok) {
          const body = (await res.json().catch(() => ({}))) as {
            error?: string;
          };
          setError(body.error ?? `Failed (${res.status})`);
          return;
        }
        router.refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    });
  };

  return (
    <div className="flex flex-col gap-1">
      <Button
        size="sm"
        variant={variant}
        onClick={onClick}
        disabled={pending}
        className="h-7 w-full text-xs"
      >
        {pending ? pendingLabel : label}
      </Button>
      {error && <p className="text-[11px] text-red-600">{error}</p>}
    </div>
  );
}
