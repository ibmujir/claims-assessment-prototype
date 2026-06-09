import { resetClaimForTesting } from "@/lib/store";

// POST /api/reset — testing endpoint to wipe a claim's AI artifacts so it
// can be re-run through the pipeline. Preserves claim metadata + photos.
// Not gated by env — this is a prototype demo tool, not production.

export async function POST(req: Request) {
  let body: { claimId?: string };
  try {
    body = (await req.json()) as { claimId?: string };
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const { claimId } = body;
  if (!claimId) {
    return Response.json({ error: "Missing claimId" }, { status: 400 });
  }
  const updated = resetClaimForTesting(claimId);
  if (!updated) {
    return Response.json(
      { error: `Claim ${claimId} not found` },
      { status: 404 },
    );
  }
  return Response.json({
    status: updated.status,
    auditLogEntries: updated.auditLog.length,
  });
}
