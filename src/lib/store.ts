import seed from "./seed/claims.json";
import type {
  Assessment,
  AuditEntry,
  Claim,
  ClaimStatus,
  CostBreakdown,
  Decision,
  Perception,
} from "./types";

type SeedClaim = Omit<Claim, "auditLog"> & {
  _demoRole?: string;
  _demoTerminalState?: "approved" | "complete" | "customer_feedback";
};

const HIGH_CONFIDENCE_AUTO_APPROVE = 85;

function hydrateSeedClaim(raw: SeedClaim): Claim {
  const { _demoRole: demoRole, _demoTerminalState: terminal, ...rest } = raw;
  const base: Claim = { ...rest, auditLog: [] };
  // Ready-to-run demo claims stay in the Submitted column with no assessment
  // so the live demo can trigger AI explicitly and watch it render.
  if (demoRole === "ready_to_run") {
    return { ...base, status: "submitted", assessment: undefined };
  }
  // Auto-populate the canned assessment on boot. The product value is the
  // pre-computed recommendation visible in the inbox — gating it behind a
  // "Run" click defeats that. Live mode is still available via the
  // workbench Re-run button.
  if (!base.cannedAssessment) return base;

  // Promote canned perception onto the live `perception` slot so the
  // workbench's Vision Pass panel renders for canned claims that have
  // hand-authored Stage 1 output.
  if (base.cannedPerception && !base.perception) {
    base.perception = base.cannedPerception;
  }

  const assessment = base.cannedAssessment;
  const assessedAt = base.submittedAt;
  const assessmentEntry: AuditEntry = {
    at: assessedAt,
    actor: "system",
    event: "ai_assessment_generated",
    payload: {
      mode: "canned",
      recommendedAction: assessment.recommendedAction,
    },
  };

  // Auto-approve the expedite happy-path so the kanban shows the orchestration
  // routing claims straight to Approved without a human click. Senior-adjuster
  // escalations and lower-confidence routes still land in Needs Review.
  const eligibleAutoApprove =
    assessment.recommendedAction === "expedited_review" &&
    assessment.confidence >= HIGH_CONFIDENCE_AUTO_APPROVE;

  if (!eligibleAutoApprove) {
    // Senior-adjuster escalations short-circuit to the escalation column on
    // intake so the agent doesn't have to manually re-route the obvious cases.
    if (assessment.recommendedAction === "escalate_senior_adjuster") {
      return {
        ...base,
        assessment,
        status: "escalated",
        auditLog: [
          assessmentEntry,
          {
            at: assessedAt,
            actor: "system",
            event: "auto_escalated_to_senior_adjuster",
            payload: { reason: assessment.routingReason },
          },
        ],
      };
    }
    return {
      ...base,
      assessment,
      status: "assessed",
      auditLog: [assessmentEntry],
    };
  }

  const approvedAt = assessedAt;
  const approvedClaim: Claim = {
    ...base,
    assessment,
    status: "approved",
    decision: {
      action: "approve",
      decidedAt: approvedAt,
      note: "Auto-approved by orchestration (expedite policy, high confidence).",
    },
    auditLog: [
      assessmentEntry,
      {
        at: approvedAt,
        actor: "system",
        event: "auto_approved",
        payload: {
          policy: "expedite",
          confidence: assessment.confidence,
        },
      },
      {
        at: approvedAt,
        actor: "system",
        event: "approval_email_sent",
        payload: {
          to: base.policyholder.name,
          repairBudget: assessment.estimate.point,
        },
      },
    ],
  };

  if (terminal === "customer_feedback") {
    return {
      ...approvedClaim,
      status: "awaiting_evidence",
      auditLog: [
        ...approvedClaim.auditLog,
        {
          at: approvedAt,
          actor: "system",
          event: "repair_estimate_flagged",
          payload: {
            reason: "Shop estimate exceeds approved budget by >15%.",
          },
        },
      ],
    };
  }

  if (terminal === "complete") {
    return {
      ...approvedClaim,
      status: "complete",
      auditLog: [
        ...approvedClaim.auditLog,
        {
          at: approvedAt,
          actor: "agent",
          event: "receipts_received",
          payload: { amount: assessment.estimate.point },
        },
        {
          at: approvedAt,
          actor: "system",
          event: "claim_closed",
        },
      ],
    };
  }

  return approvedClaim;
}

// Pin the store to globalThis so every route bundle shares one instance.
// Without this, Turbopack's per-route bundling gives API routes and pages
// independent stores and decisions never propagate to the inbox render.
const globalForStore = globalThis as unknown as {
  __claimsStore?: Map<string, Claim>;
  __claimCounter?: { next: number };
};

const claims: Map<string, Claim> =
  globalForStore.__claimsStore ??
  new Map(
    (seed.claims as SeedClaim[]).map((raw) => {
      const claim = hydrateSeedClaim(raw);
      return [claim.id, claim];
    }),
  );

globalForStore.__claimsStore = claims;

// New-claim IDs start at 2001 to avoid collision with seeded 1042-1046.
const counter = globalForStore.__claimCounter ?? { next: 2001 };
globalForStore.__claimCounter = counter;

export function nextClaimId(): string {
  return `CLM-${counter.next++}`;
}

export function getAllClaims(): Claim[] {
  return Array.from(claims.values()).sort((a, b) =>
    a.submittedAt < b.submittedAt ? 1 : -1,
  );
}

export function getClaim(id: string): Claim | undefined {
  return claims.get(id);
}

export function updateClaim(id: string, patch: Partial<Claim>): Claim | undefined {
  const existing = claims.get(id);
  if (!existing) return undefined;
  const next: Claim = { ...existing, ...patch };
  claims.set(id, next);
  return next;
}

export type NewClaimInput = {
  id: string;
  submittedAt: string;
  policyholder: { name: string; policyNumber: string };
  vehicle: { year: number; make: string; model: string; vin?: string };
  accident: { date: string; location: string; description: string };
  photoUrl: string;
  photoUrls?: string[];
};

export function createClaim(input: NewClaimInput): Claim {
  const claim: Claim = {
    id: input.id,
    submittedAt: input.submittedAt,
    policyholder: input.policyholder,
    vehicle: input.vehicle,
    accident: input.accident,
    photoUrl: input.photoUrl,
    photoUrls: input.photoUrls,
    status: "submitted",
    auditLog: [
      {
        at: input.submittedAt,
        actor: "agent",
        event: "claim_created",
        payload: { source: "agent_intake_form" },
      },
    ],
  };
  claims.set(claim.id, claim);
  return claim;
}

export function appendAudit(id: string, entry: AuditEntry): Claim | undefined {
  const existing = claims.get(id);
  if (!existing) return undefined;
  const next: Claim = { ...existing, auditLog: [...existing.auditLog, entry] };
  claims.set(id, next);
  return next;
}

export function setPerception(
  id: string,
  perception: Perception,
): Claim | undefined {
  const existing = claims.get(id);
  if (!existing) return undefined;
  const next: Claim = { ...existing, perception };
  claims.set(id, next);
  return next;
}

// Reset a claim back to its pre-AI state for testing — same metadata and
// photos, no assessment / perception / decision, audit log compacted to a
// single "reset_for_testing" event. Canned seed data on the claim is left
// intact in case the agent re-runs in canned mode.
export function resetClaimForTesting(id: string): Claim | undefined {
  const existing = claims.get(id);
  if (!existing) return undefined;
  const now = new Date().toISOString();
  const next: Claim = {
    ...existing,
    status: "submitted",
    assessment: undefined,
    perception: existing.cannedPerception, // keep canned perception if seeded
    decision: undefined,
    auditLog: [
      {
        at: now,
        actor: "agent",
        event: "reset_for_testing",
        payload: {
          clearedAssessment: !!existing.assessment,
          clearedPerception: !!existing.perception && !existing.cannedPerception,
          clearedDecision: !!existing.decision,
          priorAuditEntryCount: existing.auditLog.length,
        },
      },
    ],
  };
  claims.set(id, next);
  return next;
}

export function setAssessment(
  id: string,
  assessment: Assessment,
  mode: "canned" | "live",
): Claim | undefined {
  const existing = claims.get(id);
  if (!existing) return undefined;
  const next: Claim = {
    ...existing,
    assessment,
    status: "assessed",
    auditLog: [
      ...existing.auditLog,
      {
        at: new Date().toISOString(),
        actor: "system",
        event: "ai_assessment_generated",
        payload: { mode, recommendedAction: assessment.recommendedAction },
      },
    ],
  };
  claims.set(id, next);
  return next;
}

export function setCostBreakdown(
  id: string,
  breakdown: CostBreakdown,
): Claim | undefined {
  const existing = claims.get(id);
  if (!existing || !existing.assessment) return undefined;
  const now = new Date().toISOString();
  const next: Claim = {
    ...existing,
    assessment: {
      ...existing.assessment,
      costBreakdown: breakdown,
    },
    auditLog: [
      ...existing.auditLog,
      {
        at: now,
        actor: "agent",
        event: "breakdown_edited",
        payload: {
          subtotal: breakdown.subtotal,
          totalEstimate: breakdown.totalEstimate,
          netPayable: breakdown.netPayable,
        },
      },
    ],
  };
  claims.set(id, next);
  return next;
}

export function setStatus(id: string, status: ClaimStatus): Claim | undefined {
  const existing = claims.get(id);
  if (!existing) return undefined;
  const next: Claim = { ...existing, status };
  claims.set(id, next);
  return next;
}

const ACTION_TO_STATUS: Record<Decision["action"], ClaimStatus> = {
  approve: "approved",
  edit: "edited",
  request_photos: "awaiting_evidence",
  escalate: "escalated",
};

export function markComplete(id: string): Claim | undefined {
  const existing = claims.get(id);
  if (!existing) return undefined;
  if (existing.status !== "approved" && existing.status !== "edited") {
    return existing;
  }
  const now = new Date().toISOString();
  const next: Claim = {
    ...existing,
    status: "complete",
    auditLog: [
      ...existing.auditLog,
      {
        at: now,
        actor: "agent",
        event: "receipts_received",
        payload: { amount: existing.assessment?.estimate.point },
      },
      {
        at: now,
        actor: "system",
        event: "claim_closed",
      },
    ],
  };
  claims.set(id, next);
  return next;
}

export function setDecision(
  id: string,
  action: Decision["action"],
  note?: string,
  editedLineItems?: Decision["editedLineItems"],
): Claim | undefined {
  const existing = claims.get(id);
  if (!existing) return undefined;
  const now = new Date().toISOString();
  const decision: Decision = {
    action,
    decidedAt: now,
    note,
    editedLineItems,
  };
  const next: Claim = {
    ...existing,
    decision,
    status: ACTION_TO_STATUS[action],
    auditLog: [
      ...existing.auditLog,
      {
        at: now,
        actor: "agent",
        event: `agent_${action}`,
        payload: { note, hasEdits: !!editedLineItems },
      },
    ],
  };
  claims.set(id, next);
  return next;
}
