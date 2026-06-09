import type { Severity } from "./types";

// Single source of truth for severity display.
// The four tags — and only these four — should appear anywhere in the UI.
// If you find yourself spelling "Moderate" or "Possible structural" by hand,
// you are out of sync.

export const SEVERITY_VALUES: readonly Severity[] = [
  "low",
  "medium",
  "high",
  "catastrophic",
] as const;

export const SEVERITY_LABEL: Record<Severity, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
  catastrophic: "Catastrophic",
};

// Pill tone — bordered, used in the inbox table where rows are dense
// and a soft outline reads cleaner than a solid fill.
export const SEVERITY_TONE_BORDERED: Record<Severity, string> = {
  low: "bg-emerald-50 text-emerald-700 border-emerald-200",
  medium: "bg-amber-50 text-amber-800 border-amber-200",
  high: "bg-orange-50 text-orange-800 border-orange-200",
  catastrophic: "bg-rose-50 text-rose-800 border-rose-200",
};

// Pill tone — filled (ring), used in the workbench where the severity pill
// is one of a few accent chips and needs to read at a glance.
export const SEVERITY_TONE_FILLED: Record<Severity, string> = {
  low: "bg-emerald-100 text-emerald-900 ring-emerald-200",
  medium: "bg-amber-100 text-amber-900 ring-amber-200",
  high: "bg-orange-100 text-orange-900 ring-orange-200",
  catastrophic: "bg-rose-100 text-rose-900 ring-rose-200",
};
