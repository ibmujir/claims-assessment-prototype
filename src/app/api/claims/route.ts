import { writeFile } from "node:fs/promises";
import path from "node:path";
import { runLive } from "@/lib/assess";
import { createClaim, nextClaimId, setAssessment } from "@/lib/store";
import { generateSyntheticAssessment } from "@/lib/synthetic-assessment";
import type { Assessment } from "@/lib/types";

const MAX_IMAGE_BYTES = 15 * 1024 * 1024; // 15MB
const MAX_PHOTOS = 6;

function extFromMime(mime: string): string {
  if (mime === "image/png") return "png";
  if (mime === "image/webp") return "webp";
  if (mime === "image/gif") return "gif";
  return "jpg";
}

export async function POST(req: Request) {
  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return Response.json(
      { error: "Expected multipart/form-data body." },
      { status: 400 },
    );
  }

  // Required text fields
  const policyholderName = (formData.get("policyholderName") ?? "")
    .toString()
    .trim();
  const policyNumber = (formData.get("policyNumber") ?? "")
    .toString()
    .trim();
  const vehicleYearRaw = (formData.get("vehicleYear") ?? "")
    .toString()
    .trim();
  const vehicleMake = (formData.get("vehicleMake") ?? "")
    .toString()
    .trim();
  const vehicleModel = (formData.get("vehicleModel") ?? "")
    .toString()
    .trim();
  const accidentDate = (formData.get("accidentDate") ?? "")
    .toString()
    .trim();
  const accidentLocation = (formData.get("accidentLocation") ?? "")
    .toString()
    .trim();
  const accidentDescription = (formData.get("accidentDescription") ?? "")
    .toString()
    .trim();
  const vehicleVin =
    ((formData.get("vehicleVin") ?? "").toString().trim() || undefined);

  const missing = [
    !policyholderName && "policyholderName",
    !policyNumber && "policyNumber",
    !vehicleYearRaw && "vehicleYear",
    !vehicleMake && "vehicleMake",
    !vehicleModel && "vehicleModel",
    !accidentDate && "accidentDate",
    !accidentLocation && "accidentLocation",
    !accidentDescription && "accidentDescription",
  ].filter(Boolean);
  if (missing.length > 0) {
    return Response.json(
      { error: `Missing required fields: ${missing.join(", ")}` },
      { status: 400 },
    );
  }

  const vehicleYear = Number.parseInt(vehicleYearRaw, 10);
  if (!Number.isFinite(vehicleYear) || vehicleYear < 1980 || vehicleYear > 2030) {
    return Response.json(
      { error: "vehicleYear must be a valid year between 1980 and 2030." },
      { status: 400 },
    );
  }

  // Required photos (1..MAX_PHOTOS)
  const photos = formData
    .getAll("photo")
    .filter((p): p is File => p instanceof File && p.size > 0);
  if (photos.length === 0) {
    return Response.json(
      { error: "At least one photo is required." },
      { status: 400 },
    );
  }
  if (photos.length > MAX_PHOTOS) {
    return Response.json(
      { error: `Up to ${MAX_PHOTOS} photos per claim (got ${photos.length}).` },
      { status: 400 },
    );
  }
  for (const p of photos) {
    if (p.size > MAX_IMAGE_BYTES) {
      return Response.json(
        {
          error: `Photo "${p.name}" exceeds ${MAX_IMAGE_BYTES / 1024 / 1024}MB limit.`,
        },
        { status: 413 },
      );
    }
    if (!p.type.startsWith("image/")) {
      return Response.json(
        {
          error: `Photo "${p.name}" must be an image (jpeg / png / webp / gif).`,
        },
        { status: 400 },
      );
    }
  }

  // Save each image to public/claims/. First photo keeps the legacy filename
  // (<id>.<ext>) and is the primary; additional photos get -2, -3, ... suffixes.
  const claimId = nextClaimId();
  const photoUrls: string[] = [];
  try {
    for (let i = 0; i < photos.length; i++) {
      const p = photos[i];
      const ext = extFromMime(p.type);
      const suffix = i === 0 ? "" : `-${i + 1}`;
      const filename = `${claimId.toLowerCase()}${suffix}.${ext}`;
      const filepath = path.join(process.cwd(), "public", "claims", filename);
      await writeFile(filepath, Buffer.from(await p.arrayBuffer()));
      photoUrls.push(`/claims/${filename}`);
    }
  } catch (e) {
    return Response.json(
      {
        error: `Failed to save image: ${e instanceof Error ? e.message : String(e)}`,
      },
      { status: 500 },
    );
  }
  const photoUrl = photoUrls[0];

  // Create the claim record
  const now = new Date().toISOString();
  const claim = createClaim({
    id: claimId,
    submittedAt: now,
    policyholder: { name: policyholderName, policyNumber },
    vehicle: {
      year: vehicleYear,
      make: vehicleMake,
      model: vehicleModel,
      vin: vehicleVin,
    },
    accident: {
      date: accidentDate,
      location: accidentLocation,
      description: accidentDescription,
    },
    photoUrl,
    photoUrls,
  });

  // Auto-assess: live if both model keys are set, otherwise synthetic fallback.
  let assessment: Assessment;
  let mode: "live" | "canned";
  try {
    if (process.env.OPENAI_API_KEY && process.env.ANTHROPIC_API_KEY) {
      assessment = await runLive(claim);
      mode = "live";
    } else {
      assessment = generateSyntheticAssessment({
        description: accidentDescription,
        vehicle: { year: vehicleYear, make: vehicleMake, model: vehicleModel },
      });
      mode = "canned";
    }
  } catch (e) {
    // Live call failed (network, model error, etc.) — fall back to synthetic
    // so the agent always lands on a populated workbench.
    console.error("[/api/claims] live assess failed; falling back to synthetic:", e);
    assessment = generateSyntheticAssessment({
      description: accidentDescription,
      vehicle: { year: vehicleYear, make: vehicleMake, model: vehicleModel },
    });
    mode = "canned";
  }

  setAssessment(claim.id, assessment, mode);

  return Response.json({ claimId: claim.id, assessmentMode: mode });
}
