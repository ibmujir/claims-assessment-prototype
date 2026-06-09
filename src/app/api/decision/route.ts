import { markComplete, setDecision } from "@/lib/store";
import type { Decision } from "@/lib/types";

type ExtendedAction = Decision["action"] | "complete";

type Body = {
  claimId?: string;
  action?: ExtendedAction;
  note?: string;
  editedLineItems?: Decision["editedLineItems"];
};

const VALID_ACTIONS: ExtendedAction[] = [
  "approve",
  "edit",
  "request_photos",
  "escalate",
  "complete",
];

export async function POST(req: Request) {
  let body: Body;
  try {
    body = (await req.json()) as Body;
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const { claimId, action, note, editedLineItems } = body;
  if (!claimId || !action || !VALID_ACTIONS.includes(action)) {
    return Response.json(
      {
        error: `Missing claimId or invalid action (must be one of: ${VALID_ACTIONS.join(", ")})`,
      },
      { status: 400 },
    );
  }

  if (action === "complete") {
    const updated = markComplete(claimId);
    if (!updated) {
      return Response.json(
        { error: `Claim ${claimId} not found` },
        { status: 404 },
      );
    }
    return Response.json({ status: updated.status });
  }

  const updated = setDecision(claimId, action, note, editedLineItems);
  if (!updated) {
    return Response.json(
      { error: `Claim ${claimId} not found` },
      { status: 404 },
    );
  }

  return Response.json({
    status: updated.status,
    decision: updated.decision,
  });
}
