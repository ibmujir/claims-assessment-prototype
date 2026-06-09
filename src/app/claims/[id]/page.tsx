import { notFound } from "next/navigation";
import { ClaimWorkbench } from "@/components/workbench/workbench";
import { getClaim } from "@/lib/store";

// In-memory store mutates — re-render workbench on every request.
export const dynamic = "force-dynamic";

export default async function ClaimWorkbenchPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const claim = getClaim(id);
  if (!claim) notFound();
  return <ClaimWorkbench claim={claim} />;
}
