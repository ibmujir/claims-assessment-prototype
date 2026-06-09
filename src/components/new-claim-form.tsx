"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import type { FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Field, Section, TextAreaField } from "@/components/form-fields";

type Status =
  | { kind: "idle" }
  | { kind: "submitting" }
  | { kind: "error"; message: string };

type PendingPhoto = { id: string; file: File; previewUrl: string };

const MAX_PHOTOS = 6;
const MAX_BYTES = 15 * 1024 * 1024;

export function NewClaimForm() {
  const router = useRouter();
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const [photos, setPhotos] = useState<PendingPhoto[]>([]);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const formRef = useRef<HTMLFormElement | null>(null);

  function resetForm() {
    photos.forEach((p) => URL.revokeObjectURL(p.previewUrl));
    setPhotos([]);
    setPhotoError(null);
    setStatus({ kind: "idle" });
    formRef.current?.reset();
  }

  function onPhotoChange(e: React.ChangeEvent<HTMLInputElement>) {
    const picked = Array.from(e.currentTarget.files ?? []);
    e.currentTarget.value = "";
    if (picked.length === 0) return;

    setPhotoError(null);
    const oversize = picked.find((f) => f.size > MAX_BYTES);
    if (oversize) {
      setPhotoError(`"${oversize.name}" exceeds ${MAX_BYTES / 1024 / 1024}MB.`);
      return;
    }
    const wrongType = picked.find((f) => !f.type.startsWith("image/"));
    if (wrongType) {
      setPhotoError(`"${wrongType.name}" isn't an image.`);
      return;
    }

    setPhotos((prev) => {
      const room = MAX_PHOTOS - prev.length;
      if (room <= 0) {
        setPhotoError(`Maximum ${MAX_PHOTOS} photos.`);
        return prev;
      }
      const accepted = picked.slice(0, room);
      if (picked.length > room) {
        setPhotoError(
          `Only added ${accepted.length} — ${MAX_PHOTOS}-photo limit.`,
        );
      }
      const next = accepted.map((file, i) => ({
        id: `${Date.now()}-${i}-${file.name}`,
        file,
        previewUrl: URL.createObjectURL(file),
      }));
      return [...prev, ...next];
    });
  }

  function removePhoto(id: string) {
    setPhotos((prev) => {
      const target = prev.find((p) => p.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((p) => p.id !== id);
    });
    setPhotoError(null);
  }

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (photos.length === 0) {
      setPhotoError("Add at least one photo.");
      return;
    }
    setStatus({ kind: "submitting" });
    const formData = new FormData(e.currentTarget);
    formData.delete("photo");
    for (const p of photos) formData.append("photo", p.file, p.file.name);

    try {
      const res = await fetch("/api/claims", {
        method: "POST",
        body: formData,
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setStatus({
          kind: "error",
          message: body.error ?? `Submission failed (${res.status})`,
        });
        return;
      }
      const { claimId } = (await res.json()) as { claimId: string };
      router.push(`/claims/${claimId}`);
    } catch (e) {
      setStatus({
        kind: "error",
        message: e instanceof Error ? e.message : String(e),
      });
    }
  }

  const submitting = status.kind === "submitting";

  return (
    <form
      ref={formRef}
      onSubmit={onSubmit}
      className="space-y-5 rounded-lg border border-stone-200 bg-white p-6 shadow-sm"
    >
      <Section title="Policyholder">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            label="Name"
            name="policyholderName"
            placeholder="e.g. Alex Rivera"
            required
            disabled={submitting}
          />
          <Field
            label="Policy number"
            name="policyNumber"
            placeholder="POL-12345"
            mono
            required
            disabled={submitting}
          />
        </div>
      </Section>

      <Section title="Vehicle">
        <div className="grid gap-3 sm:grid-cols-4">
          <Field
            label="Year"
            name="vehicleYear"
            type="number"
            placeholder="2023"
            min={1980}
            max={2030}
            required
            disabled={submitting}
          />
          <Field
            label="Make"
            name="vehicleMake"
            placeholder="Honda"
            required
            disabled={submitting}
          />
          <Field
            label="Model"
            name="vehicleModel"
            placeholder="Civic"
            required
            disabled={submitting}
          />
          <Field
            label="VIN"
            name="vehicleVin"
            placeholder="(optional)"
            mono
            disabled={submitting}
          />
        </div>
      </Section>

      <Section title="Accident">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            label="Date"
            name="accidentDate"
            type="date"
            required
            disabled={submitting}
          />
          <Field
            label="Location"
            name="accidentLocation"
            placeholder="e.g. Whole Foods parking lot, Berkeley CA"
            required
            disabled={submitting}
          />
        </div>
        <div className="mt-3">
          <TextAreaField
            label="Description"
            name="accidentDescription"
            rows={3}
            placeholder="What happened? Include any relevant details (impact direction, speed, injuries, other parties)."
            required
            disabled={submitting}
          />
        </div>
      </Section>

      <Section title="Damage photos">
        <div className="rounded-md border border-dashed border-slate-300 bg-slate-50 p-4">
          <div className="flex items-center justify-between gap-3">
            <input
              ref={fileInputRef}
              type="file"
              name="photo"
              accept="image/jpeg,image/png,image/webp,image/gif"
              multiple
              disabled={submitting || photos.length >= MAX_PHOTOS}
              onChange={onPhotoChange}
              className="block w-full text-sm text-slate-600 file:mr-3 file:rounded-md file:border-0 file:bg-slate-900 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-white hover:file:bg-slate-700 disabled:opacity-50"
            />
            <span className="flex-none font-mono text-[11px] text-slate-500">
              {photos.length} / {MAX_PHOTOS}
            </span>
          </div>

          {photos.length > 0 && (
            <ul className="mt-3 grid grid-cols-3 gap-3 sm:grid-cols-6">
              {photos.map((p, idx) => (
                <li key={p.id} className="relative">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={p.previewUrl}
                    alt={`Photo ${idx + 1}: ${p.file.name}`}
                    className="aspect-square w-full rounded border border-slate-200 object-cover"
                  />
                  {idx === 0 && (
                    <span className="absolute left-1 top-1 rounded bg-slate-900/80 px-1 py-0.5 font-mono text-[9px] font-medium uppercase tracking-wide text-white">
                      primary
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => removePhoto(p.id)}
                    disabled={submitting}
                    aria-label={`Remove photo ${idx + 1}`}
                    className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-white text-slate-600 shadow ring-1 ring-slate-200 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-40"
                  >
                    <span aria-hidden className="text-[11px]">✕</span>
                  </button>
                  <div
                    className="mt-1 truncate text-[10.5px] text-slate-500"
                    title={p.file.name}
                  >
                    {p.file.name}
                  </div>
                </li>
              ))}
            </ul>
          )}

          {photoError && (
            <p className="mt-2 text-xs text-rose-700">{photoError}</p>
          )}
        </div>
        <p className="mt-2 text-xs text-slate-500">
          Add 1–{MAX_PHOTOS} photos · JPEG / PNG / WebP / GIF · max 15MB each.
          The first photo is the primary view; AI assessment uses the full set
          as evidence.
        </p>
      </Section>

      {status.kind === "error" && (
        <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-900">
          <div className="font-medium">Submission failed</div>
          <div className="mt-1 text-red-800">{status.message}</div>
        </div>
      )}

      <div className="flex items-center justify-end gap-2 border-t pt-4">
        <Button
          type="button"
          variant="outline"
          onClick={resetForm}
          disabled={submitting}
        >
          Reset
        </Button>
        <Button type="submit" disabled={submitting}>
          {submitting
            ? "Submitting & running AI assessment…"
            : "Submit claim"}
        </Button>
      </div>
    </form>
  );
}

