import { AssessmentSchema } from "@/lib/assessment-schema";
import { setCostBreakdown } from "@/lib/store";

type Body = { claimId?: string; breakdown?: unknown };

// Extract just the CostBreakdown shape for validation.
const CostBreakdownSchema = AssessmentSchema.shape.costBreakdown;

export async function POST(req: Request) {
  let body: Body;
  try {
    body = (await req.json()) as Body;
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const { claimId, breakdown } = body;
  if (!claimId) {
    return Response.json({ error: "Missing claimId" }, { status: 400 });
  }

  const parsed = CostBreakdownSchema.safeParse(breakdown);
  if (!parsed.success || !parsed.data) {
    return Response.json(
      {
        error: "Invalid breakdown payload",
        details: parsed.success ? "missing breakdown" : parsed.error.message,
      },
      { status: 400 },
    );
  }

  const updated = setCostBreakdown(claimId, parsed.data);
  if (!updated) {
    return Response.json(
      { error: `Claim ${claimId} not found or has no assessment yet` },
      { status: 404 },
    );
  }

  return Response.json({
    status: updated.status,
    subtotal: parsed.data.subtotal,
    totalEstimate: parsed.data.totalEstimate,
    netPayable: parsed.data.netPayable,
  });
}
