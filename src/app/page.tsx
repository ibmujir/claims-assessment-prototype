import Link from "next/link";
import { ClaimCardAction } from "@/components/claim-card-action";
import { RunAIButton } from "@/components/run-ai-button";
import { getAllClaims } from "@/lib/store";
import { SEVERITY_LABEL, SEVERITY_TONE_BORDERED } from "@/lib/severity";
import type {
  Claim,
  ClaimStatus,
  RecommendedAction,
} from "@/lib/types";

// In-memory store mutates on every decision — never cache the inbox render.
export const dynamic = "force-dynamic";

const HIGH_CONFIDENCE_AUTO_APPROVE = 85;

type ColumnId =
  | "submitted"
  | "needs_review"
  | "escalation"
  | "approved"
  | "customer_feedback"
  | "complete";

type ColumnDef = {
  id: ColumnId;
  title: string;
  caption: string;
  accent: string; // tailwind classes for the header bar
  badge: string; // tailwind classes for the count pill
};

const COLUMNS: ColumnDef[] = [
  {
    id: "submitted",
    title: "Submitted",
    caption: "Intake received — orchestrator running",
    accent: "border-slate-300 bg-slate-50",
    badge: "bg-slate-200 text-slate-700",
  },
  {
    id: "needs_review",
    title: "Needs Review",
    caption: "Senior adjuster queue — AI recommendation ready",
    accent: "border-amber-300 bg-amber-50",
    badge: "bg-amber-200 text-amber-800",
  },
  {
    id: "escalation",
    title: "Senior Adjuster Escalation",
    caption: "Catastrophic / total-loss — manual handling",
    accent: "border-red-300 bg-red-50",
    badge: "bg-red-200 text-red-800",
  },
  {
    id: "approved",
    title: "Approved",
    caption: "Repair budget emailed to policyholder",
    accent: "border-emerald-300 bg-emerald-50",
    badge: "bg-emerald-200 text-emerald-800",
  },
  {
    id: "customer_feedback",
    title: "Customer Feedback",
    caption: "Exception — receipts / estimate flagged",
    accent: "border-orange-300 bg-orange-50",
    badge: "bg-orange-200 text-orange-800",
  },
  {
    id: "complete",
    title: "Complete",
    caption: "Receipts received · claim closed",
    accent: "border-sky-300 bg-sky-50",
    badge: "bg-sky-200 text-sky-800",
  },
];

const ACTION_LABEL: Record<RecommendedAction, string> = {
  expedited_review: "Expedite",
  human_review: "Human review",
  request_more_photos: "Request photos",
  escalate_senior_adjuster: "Escalate",
};

function classifyClaim(c: Claim): ColumnId {
  const s: ClaimStatus = c.status;
  if (s === "submitted") return "submitted";
  if (s === "escalated") return "escalation";
  if (s === "awaiting_evidence") return "customer_feedback";
  if (s === "complete") return "complete";
  if (s === "approved" || s === "edited") return "approved";
  // assessed — route by AI recommendation, since orchestration would already
  // have shunted high-confidence expedites into Approved on intake.
  if (c.assessment?.recommendedAction === "escalate_senior_adjuster") {
    return "escalation";
  }
  return "needs_review";
}

function formatSubmitted(iso: string) {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));
}

function compactCurrency(n: number) {
  if (n >= 10000) return `$${Math.round(n / 1000)}K`;
  if (n >= 1000) return `$${(n / 1000).toFixed(1)}K`;
  return `$${n}`;
}

export default function InboxPage() {
  const claims = getAllClaims();
  const buckets = new Map<ColumnId, Claim[]>(
    COLUMNS.map((c) => [c.id, [] as Claim[]]),
  );
  for (const c of claims) buckets.get(classifyClaim(c))!.push(c);

  const approvedToday = (buckets.get("approved") ?? []).length;
  const escalationCount = (buckets.get("escalation") ?? []).length;

  return (
    <div className="space-y-6">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            Claims pipeline
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {claims.length} claim{claims.length === 1 ? "" : "s"} in flight ·{" "}
            <span className="font-medium text-emerald-700">
              {approvedToday} approved
            </span>
            {escalationCount > 0 && (
              <>
                {" "}
                ·{" "}
                <span className="font-medium text-red-700">
                  {escalationCount} on senior adjuster
                </span>
              </>
            )}
            . Every stage transition is logged.
          </p>
        </div>
        <Link
          href="/create"
          className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white shadow-sm transition-colors hover:bg-slate-700"
        >
          <span aria-hidden>+</span> New claim
        </Link>
      </div>

      <div className="-mx-6 overflow-x-auto px-6 pb-2">
        <div className="flex min-w-max gap-4">
          {COLUMNS.map((col) => {
            const items = buckets.get(col.id) ?? [];
            return (
              <section
                key={col.id}
                className="flex w-72 flex-none flex-col rounded-lg border bg-white shadow-sm"
              >
                <header
                  className={`flex items-start justify-between gap-2 rounded-t-lg border-b px-3 py-2 ${col.accent}`}
                >
                  <div className="min-w-0">
                    <h2 className="text-sm font-semibold tracking-tight">
                      {col.title}
                    </h2>
                    <p className="mt-0.5 text-[11px] leading-tight text-slate-600">
                      {col.caption}
                    </p>
                  </div>
                  <span
                    className={`inline-flex h-5 min-w-[1.25rem] items-center justify-center rounded-full px-1.5 text-[11px] font-semibold tabular-nums ${col.badge}`}
                  >
                    {items.length}
                  </span>
                </header>
                <div className="flex-1 space-y-2 p-2">
                  {items.length === 0 ? (
                    <EmptyState columnId={col.id} />
                  ) : (
                    items.map((c) => (
                      <ClaimCard key={c.id} claim={c} column={col.id} />
                    ))
                  )}
                </div>
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function ClaimCard({ claim, column }: { claim: Claim; column: ColumnId }) {
  const a = claim.assessment;
  const inlineApprove =
    column === "needs_review" &&
    !!a &&
    a.recommendedAction === "expedited_review" &&
    a.confidence >= HIGH_CONFIDENCE_AUTO_APPROVE;
  const canComplete = column === "approved";
  const canRunAI = column === "submitted" && !a;
  const photoCount = claim.photoUrls?.length ?? 1;

  return (
    <Link
      href={`/claims/${claim.id}`}
      className="block rounded-md border border-slate-200 bg-white p-3 transition hover:border-slate-400 hover:shadow-sm"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="font-mono text-[11px] text-slate-500">
            {claim.id}
          </div>
          <div className="mt-0.5 truncate text-sm font-medium">
            {claim.policyholder.name}
          </div>
          <div className="truncate text-xs text-slate-500">
            {claim.vehicle.year} {claim.vehicle.make} {claim.vehicle.model}
          </div>
        </div>
        {a && (
          <span
            className={`inline-flex shrink-0 items-center rounded-md border px-1.5 py-0.5 text-[10px] font-medium ${SEVERITY_TONE_BORDERED[a.severity]}`}
          >
            {SEVERITY_LABEL[a.severity]}
          </span>
        )}
      </div>

      {a ? (
        <div className="mt-2 space-y-1">
          <div className="truncate text-xs text-slate-700">
            {a.detectedDamage.area}
          </div>
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium tabular-nums">
              {compactCurrency(a.estimate.point)}
            </span>
            <span className="text-slate-500 tabular-nums">
              {Math.round(a.confidence)}% conf
            </span>
          </div>
          {column === "needs_review" && (
            <div className="text-[11px] text-slate-500">
              Route: {ACTION_LABEL[a.recommendedAction]}
            </div>
          )}
        </div>
      ) : canRunAI ? (
        <div className="mt-2 flex items-center gap-1.5 text-[11px] text-slate-500">
          <span className="font-mono">{photoCount}</span> photo
          {photoCount === 1 ? "" : "s"} · ready to assess
        </div>
      ) : (
        <div className="mt-2 text-xs italic text-slate-400">
          Orchestrator assessing…
        </div>
      )}

      <div className="mt-2 flex items-center justify-between text-[10px] text-slate-400">
        <span>{formatSubmitted(claim.submittedAt)}</span>
        <StatusFootnote column={column} />
      </div>

      {(inlineApprove || canComplete || canRunAI) && (
        <div className="mt-2 border-t border-slate-100 pt-2">
          {canRunAI && <RunAIButton claimId={claim.id} variant="inline" />}
          {inlineApprove && (
            <ClaimCardAction
              claimId={claim.id}
              action="approve"
              label="Approve"
              pendingLabel="Approving…"
            />
          )}
          {canComplete && (
            <ClaimCardAction
              claimId={claim.id}
              action="complete"
              label="Mark receipts received"
              pendingLabel="Closing…"
              variant="outline"
            />
          )}
        </div>
      )}
    </Link>
  );
}

function StatusFootnote({ column }: { column: ColumnId }) {
  const text: Record<ColumnId, string> = {
    submitted: "Awaiting AI",
    needs_review: "Adjuster review",
    escalation: "Senior queue",
    approved: "Email sent",
    customer_feedback: "Exception",
    complete: "Closed",
  };
  return <span className="uppercase tracking-wider">{text[column]}</span>;
}

function EmptyState({ columnId }: { columnId: ColumnId }) {
  const text: Record<ColumnId, string> = {
    submitted: "No new intakes",
    needs_review: "Queue clear",
    escalation: "None on senior queue",
    approved: "Nothing approved yet",
    customer_feedback: "No exceptions — repairs on track",
    complete: "No claims closed today",
  };
  return (
    <div className="rounded-md border border-dashed border-slate-200 p-3 text-center text-[11px] text-slate-400">
      {text[columnId]}
    </div>
  );
}
