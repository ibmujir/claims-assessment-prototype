import { runCanned, runLive } from "@/lib/assess";
import {
  appendAudit,
  getClaim,
  setAssessment,
  updateClaim,
} from "@/lib/store";
import { generateSyntheticAssessment } from "@/lib/synthetic-assessment";
import type { Assessment, Claim } from "@/lib/types";

type ClaimPatch = {
  policyholder?: { name?: string; policyNumber?: string };
  vehicle?: {
    year?: number;
    make?: string;
    model?: string;
    vin?: string | null;
  };
  accident?: { date?: string; location?: string; description?: string };
};

type Body = {
  claimId?: string;
  mode?: "canned" | "live";
  claim?: ClaimPatch;
};

function applyEdits(claim: Claim, patch: ClaimPatch): {
  next: Claim;
  changed: string[];
} {
  const changed: string[] = [];
  const next: Claim = { ...claim };

  if (patch.policyholder) {
    const merged = { ...claim.policyholder, ...patch.policyholder };
    if (JSON.stringify(merged) !== JSON.stringify(claim.policyholder)) {
      next.policyholder = merged;
      changed.push("policyholder");
    }
  }
  if (patch.vehicle) {
    const { vin: vinPatch, ...restPatch } = patch.vehicle;
    const merged: Claim["vehicle"] = { ...claim.vehicle, ...restPatch };
    if (vinPatch === null) {
      delete merged.vin;
    } else if (typeof vinPatch === "string") {
      merged.vin = vinPatch;
    }
    if (JSON.stringify(merged) !== JSON.stringify(claim.vehicle)) {
      next.vehicle = merged;
      changed.push("vehicle");
    }
  }
  if (patch.accident) {
    const merged = { ...claim.accident, ...patch.accident };
    if (JSON.stringify(merged) !== JSON.stringify(claim.accident)) {
      next.accident = merged;
      changed.push("accident");
    }
  }
  return { next, changed };
}

export async function POST(req: Request) {
  let body: Body;
  try {
    body = (await req.json()) as Body;
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const { claimId, mode } = body;
  if (!claimId || (mode !== "canned" && mode !== "live")) {
    return Response.json(
      { error: "Missing claimId or invalid mode (must be 'canned' or 'live')" },
      { status: 400 },
    );
  }

  let claim = getClaim(claimId);
  if (!claim) {
    return Response.json({ error: `Claim ${claimId} not found` }, { status: 404 });
  }

  // Apply any pre-run metadata edits from the intake-review form. We persist
  // these before assessment so the audit log records what the agent actually
  // sent to the model.
  if (body.claim) {
    const { next, changed } = applyEdits(claim, body.claim);
    if (changed.length > 0) {
      const updated = updateClaim(claimId, {
        policyholder: next.policyholder,
        vehicle: next.vehicle,
        accident: next.accident,
      });
      if (updated) claim = updated;
      appendAudit(claimId, {
        at: new Date().toISOString(),
        actor: "agent",
        event: "intake_edited_before_assessment",
        payload: { fields: changed },
      });
    }
  }

  const requestedMode =
    process.env.DEMO_MODE === "canned" ? "canned" : mode;

  const synth = (): Assessment =>
    generateSyntheticAssessment({
      description: claim.accident.description,
      vehicle: claim.vehicle,
    });

  let assessment: Assessment;
  let actualMode: "canned" | "live";
  try {
    if (requestedMode === "live") {
      if (!process.env.OPENAI_API_KEY || !process.env.ANTHROPIC_API_KEY) {
        assessment = synth();
        actualMode = "canned";
      } else {
        assessment = await runLive(claim);
        actualMode = "live";
      }
    } else if (claim.cannedAssessment) {
      assessment = await runCanned(claim);
      actualMode = "canned";
    } else {
      assessment = synth();
      actualMode = "canned";
    }
  } catch (e) {
    console.error("[/api/assess] primary path failed; falling back:", e);
    if (claim.cannedAssessment) {
      assessment = claim.cannedAssessment;
    } else {
      assessment = synth();
    }
    actualMode = "canned";
  }

  setAssessment(claim.id, assessment, actualMode);
  return Response.json({ assessment, mode: actualMode });
}
