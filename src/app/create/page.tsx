import { NewClaimForm } from "@/components/new-claim-form";

export default function CreatePage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">
          New claim intake
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Capture policyholder, vehicle, and accident details. Submitting kicks
          off the AI assessment and drops you into the workbench for that claim.
        </p>
      </div>
      <NewClaimForm />
    </div>
  );
}
