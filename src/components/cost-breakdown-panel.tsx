"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type {
  CostBreakdown,
  EstimateLineItem,
  LaborCategory,
  LaborDetail,
  OperationCode,
  PartDetail,
  PartSource,
} from "@/lib/types";
import {
  currency,
  currencyPrecise,
  laborTotalForLine,
  partsTotalForLine,
  recomputeBreakdown,
} from "@/lib/cost-math";

// ─── Display constants ──────────────────────────────────────────────────

const OPERATION_TITLE: Record<OperationCode, string> = {
  "R&R": "Remove & Replace",
  "R&I": "Remove & Install",
  REPR: "Repair",
  REF: "Refinish",
  BLEND: "Blend",
  DIAG: "Diagnostic",
  ALGN: "Alignment",
  SUBL: "Sublet",
};

const OPERATION_TONE: Record<OperationCode, string> = {
  "R&R": "border-red-200 bg-red-50 text-red-800",
  "R&I": "border-orange-200 bg-orange-50 text-orange-800",
  REPR: "border-amber-200 bg-amber-50 text-amber-800",
  REF: "border-indigo-200 bg-indigo-50 text-indigo-800",
  BLEND: "border-indigo-200 bg-indigo-50 text-indigo-800",
  DIAG: "border-slate-200 bg-slate-50 text-slate-700",
  ALGN: "border-slate-200 bg-slate-50 text-slate-700",
  SUBL: "border-purple-200 bg-purple-50 text-purple-800",
};

const LABOR_LABEL: Record<LaborCategory, string> = {
  body: "Body",
  paint: "Paint",
  mechanical: "Mechanical",
  frame: "Frame",
  refinish: "Refinish",
  diagnostic: "Diagnostic",
};

const PART_SOURCE_LABEL: Record<PartSource, string> = {
  OEM: "OEM",
  aftermarket: "Aftermarket",
  recycled: "Recycled",
  remanufactured: "Remanufactured",
};

const PART_SOURCE_TONE: Record<PartSource, string> = {
  OEM: "bg-emerald-50 text-emerald-700 border-emerald-200",
  aftermarket: "bg-amber-50 text-amber-700 border-amber-200",
  recycled: "bg-slate-50 text-slate-600 border-slate-200",
  remanufactured: "bg-blue-50 text-blue-700 border-blue-200",
};

// ─── Main panel ─────────────────────────────────────────────────────────

export function CostBreakdownPanel({
  claimId,
  breakdown: initialBreakdown,
}: {
  claimId: string;
  breakdown?: CostBreakdown;
}) {
  const router = useRouter();
  const initialSnapshot = useMemo(
    () => (initialBreakdown ? JSON.stringify(initialBreakdown) : null),
    [initialBreakdown],
  );
  const [current, setCurrent] = useState<CostBreakdown | undefined>(
    initialBreakdown,
  );
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const [editing, setEditing] = useState<Set<number>>(new Set());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const dirty = useMemo(() => {
    if (!current || !initialSnapshot) return false;
    return JSON.stringify(current) !== initialSnapshot;
  }, [current, initialSnapshot]);

  if (!current) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Repair cost estimate</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="rounded-md border border-dashed border-slate-200 bg-slate-50 py-12 text-center">
            <p className="text-sm font-medium text-slate-700">
              Detailed cost breakdown unavailable
            </p>
            <p className="mx-auto mt-2 max-w-md text-xs text-slate-500">
              Image quality is below the assessable threshold. A full itemized
              estimate — line items, parts by source, labor by category,
              materials, tax, comparables — will be generated once a clearer
              photo is submitted.
            </p>
          </div>
        </CardContent>
      </Card>
    );
  }

  function toggleExpand(idx: number) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  }

  function enterEdit(idx: number) {
    setEditing((prev) => new Set(prev).add(idx));
    setExpanded((prev) => new Set(prev).add(idx));
  }

  function exitEdit(idx: number) {
    setEditing((prev) => {
      const next = new Set(prev);
      next.delete(idx);
      return next;
    });
  }

  function updateLinePart(idx: number, patch: Partial<PartDetail>) {
    setCurrent((prev) => {
      if (!prev) return prev;
      const line = prev.lineItems[idx];
      if (!line.part) return prev;
      const newLines = prev.lineItems.map((l, i) =>
        i === idx
          ? { ...l, part: { ...l.part!, ...patch }, edited: true }
          : l,
      );
      return recomputeBreakdown({ ...prev, lineItems: newLines });
    });
  }

  function updateLineLabor(idx: number, patch: Partial<LaborDetail>) {
    setCurrent((prev) => {
      if (!prev) return prev;
      const line = prev.lineItems[idx];
      if (!line.labor) return prev;
      const newLines = prev.lineItems.map((l, i) =>
        i === idx
          ? { ...l, labor: { ...l.labor!, ...patch }, edited: true }
          : l,
      );
      return recomputeBreakdown({ ...prev, lineItems: newLines });
    });
  }

  function resetLine(idx: number) {
    if (!initialBreakdown) return;
    const original = initialBreakdown.lineItems[idx];
    setCurrent((prev) => {
      if (!prev) return prev;
      const newLines = prev.lineItems.map((l, i) =>
        i === idx ? { ...original } : l,
      );
      return recomputeBreakdown({ ...prev, lineItems: newLines });
    });
  }

  function resetAll() {
    if (!initialBreakdown) return;
    setCurrent(JSON.parse(JSON.stringify(initialBreakdown)));
    setEditing(new Set());
    setError(null);
  }

  async function save() {
    if (!current) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/breakdown", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ claimId, breakdown: current }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setError(body.error ?? `Save failed (${res.status})`);
        return;
      }
      setEditing(new Set());
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }

  const editedCount = current.lineItems.filter((l) => l.edited).length;
  const partsTotal = current.parts.total;
  const subletTotal = current.sublet?.total ?? 0;

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <div>
            <CardTitle className="text-base">Repair cost estimate</CardTitle>
            <p className="mt-1 text-xs text-slate-500">
              {current.lineItems.length} line item
              {current.lineItems.length === 1 ? "" : "s"} ·{" "}
              {current.labor.totalHours.toFixed(1)} labor hours
              {partsTotal > 0 ? ` · ${currency(partsTotal)} in parts` : ""}
              {subletTotal > 0 ? ` · ${currency(subletTotal)} sublet` : ""}
              {" · "}
              <span className="text-slate-400">
                click any line to see citations or edit values
              </span>
            </p>
          </div>
          <div className="text-right">
            <div className="text-2xl font-semibold tabular-nums">
              {currencyPrecise(current.totalEstimate)}
            </div>
            <div className="mt-0.5 text-xs text-slate-500">
              Net payable{" "}
              <span className="font-medium tabular-nums text-slate-700">
                {currencyPrecise(current.netPayable)}
              </span>{" "}
              after {currency(current.deductible)} deductible
            </div>
          </div>
        </div>
        {(dirty || editedCount > 0) && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2">
            <div className="text-xs text-amber-900">
              <span className="font-medium">Unsaved changes</span> ·{" "}
              {editedCount} line{editedCount === 1 ? "" : "s"} edited. Totals
              recomputed live.
            </div>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={resetAll}
                disabled={saving}
              >
                Reset to AI values
              </Button>
              <Button size="sm" onClick={save} disabled={saving}>
                {saving ? "Saving…" : "Save changes"}
              </Button>
            </div>
          </div>
        )}
        {error && (
          <div className="mt-3 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-900">
            {error}
          </div>
        )}
      </CardHeader>
      <CardContent className="space-y-6">
        <LineItemsTable
          lineItems={current.lineItems}
          sublet={current.sublet}
          expanded={expanded}
          editing={editing}
          onToggleExpand={toggleExpand}
          onEnterEdit={enterEdit}
          onExitEdit={exitEdit}
          onUpdatePart={updateLinePart}
          onUpdateLabor={updateLineLabor}
          onResetLine={resetLine}
        />

        <div className="grid gap-4 lg:grid-cols-3">
          <PartsBreakdown parts={current.parts} />
          <LaborBreakdown labor={current.labor} />
          <OtherCharges
            materials={current.materials}
            sublet={current.sublet}
          />
        </div>

        <TotalsRollup breakdown={current} />

        {current.vsComparable && (
          <ComparablesPanel data={current.vsComparable} />
        )}

        <OperationsLegend />
      </CardContent>
    </Card>
  );
}

// ─── Line items table ───────────────────────────────────────────────────

function LineItemsTable({
  lineItems,
  sublet,
  expanded,
  editing,
  onToggleExpand,
  onEnterEdit,
  onExitEdit,
  onUpdatePart,
  onUpdateLabor,
  onResetLine,
}: {
  lineItems: EstimateLineItem[];
  sublet?: CostBreakdown["sublet"];
  expanded: Set<number>;
  editing: Set<number>;
  onToggleExpand: (idx: number) => void;
  onEnterEdit: (idx: number) => void;
  onExitEdit: (idx: number) => void;
  onUpdatePart: (idx: number, patch: Partial<PartDetail>) => void;
  onUpdateLabor: (idx: number, patch: Partial<LaborDetail>) => void;
  onResetLine: (idx: number) => void;
}) {
  return (
    <section>
      <SectionHeader title="Line items" />
      <div className="overflow-x-auto rounded-md border border-slate-200">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-[34px]"></TableHead>
              <TableHead className="w-[80px]">Op</TableHead>
              <TableHead>Description</TableHead>
              <TableHead className="w-[180px]">Part</TableHead>
              <TableHead className="w-[180px]">Labor</TableHead>
              <TableHead className="w-[110px] text-right">Parts $</TableHead>
              <TableHead className="w-[110px] text-right">Labor $</TableHead>
              <TableHead className="w-[110px] text-right">Line $</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {lineItems.map((item, idx) => {
              const isExpanded = expanded.has(idx);
              const isEditing = editing.has(idx);
              const partsTotal = partsTotalForLine(item);
              const laborTotal = laborTotalForLine(item);
              const lineTotal = partsTotal + laborTotal;
              return (
                <LineRow
                  key={idx}
                  idx={idx}
                  item={item}
                  isExpanded={isExpanded}
                  isEditing={isEditing}
                  partsTotal={partsTotal}
                  laborTotal={laborTotal}
                  lineTotal={lineTotal}
                  onToggleExpand={() => onToggleExpand(idx)}
                  onEnterEdit={() => onEnterEdit(idx)}
                  onExitEdit={() => onExitEdit(idx)}
                  onUpdatePart={(p) => onUpdatePart(idx, p)}
                  onUpdateLabor={(p) => onUpdateLabor(idx, p)}
                  onResetLine={() => onResetLine(idx)}
                />
              );
            })}
            {sublet?.items.map((item, idx) => (
              <TableRow
                key={`sublet-${idx}`}
                className="align-top bg-purple-50/30"
              >
                <TableCell></TableCell>
                <TableCell>
                  <OperationBadge op="SUBL" />
                </TableCell>
                <TableCell>
                  <div className="text-sm">{item.description}</div>
                  {item.vendor && (
                    <div className="mt-1 text-xs italic text-slate-500">
                      Vendor: {item.vendor}
                    </div>
                  )}
                </TableCell>
                <TableCell
                  colSpan={3}
                  className="text-xs text-slate-500"
                >
                  Outsourced — full cost billed by vendor
                </TableCell>
                <TableCell className="text-right text-sm tabular-nums">
                  {currency(item.cost)}
                </TableCell>
                <TableCell className="text-right text-sm font-medium tabular-nums">
                  {currency(item.cost)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </section>
  );
}

function LineRow({
  idx,
  item,
  isExpanded,
  isEditing,
  partsTotal,
  laborTotal,
  lineTotal,
  onToggleExpand,
  onEnterEdit,
  onExitEdit,
  onUpdatePart,
  onUpdateLabor,
  onResetLine,
}: {
  idx: number;
  item: EstimateLineItem;
  isExpanded: boolean;
  isEditing: boolean;
  partsTotal: number;
  laborTotal: number;
  lineTotal: number;
  onToggleExpand: () => void;
  onEnterEdit: () => void;
  onExitEdit: () => void;
  onUpdatePart: (p: Partial<PartDetail>) => void;
  onUpdateLabor: (p: Partial<LaborDetail>) => void;
  onResetLine: () => void;
}) {
  const rowClass = item.edited ? "bg-amber-50/40 align-top" : "align-top";
  return (
    <>
      <TableRow
        className={`${rowClass} cursor-pointer transition-colors hover:bg-slate-50`}
        onClick={onToggleExpand}
      >
        <TableCell className="pr-0">
          <span
            className={`inline-block text-slate-400 transition-transform ${isExpanded ? "rotate-90" : ""}`}
            aria-hidden
          >
            ▸
          </span>
        </TableCell>
        <TableCell>
          <OperationBadge op={item.operation} />
        </TableCell>
        <TableCell>
          <div className="flex items-baseline gap-2">
            <span className="text-sm">{item.description}</span>
            {item.edited && (
              <span className="rounded-md border border-amber-300 bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">
                edited
              </span>
            )}
          </div>
          {item.note && (
            <div className="mt-1 text-xs italic text-slate-500">
              {item.note}
            </div>
          )}
        </TableCell>
        <TableCell>
          {item.part ? (
            <div className="space-y-0.5">
              <PartSourceBadge source={item.part.source} />
              {item.part.partNumber && (
                <div className="font-mono text-[11px] text-slate-500">
                  {item.part.partNumber}
                </div>
              )}
              <div className="text-xs text-slate-600 tabular-nums">
                {item.part.quantity} × {currency(item.part.unitCost)}
                {item.part.markup > 0 && (
                  <span className="text-slate-400">
                    {" "}
                    · {Math.round(item.part.markup * 100)}% markup
                  </span>
                )}
              </div>
            </div>
          ) : (
            <span className="text-xs text-slate-300">—</span>
          )}
        </TableCell>
        <TableCell>
          {item.labor ? (
            <div className="space-y-0.5">
              <div className="text-xs font-medium text-slate-700">
                {LABOR_LABEL[item.labor.category]}
              </div>
              <div className="text-xs text-slate-600 tabular-nums">
                {item.labor.hours.toFixed(1)} hrs ×{" "}
                {currency(item.labor.rate)}/hr
              </div>
            </div>
          ) : (
            <span className="text-xs text-slate-300">—</span>
          )}
        </TableCell>
        <TableCell className="text-right text-sm tabular-nums">
          {partsTotal > 0 ? (
            currency(partsTotal)
          ) : (
            <span className="text-slate-300">—</span>
          )}
        </TableCell>
        <TableCell className="text-right text-sm tabular-nums">
          {laborTotal > 0 ? (
            currencyPrecise(laborTotal)
          ) : (
            <span className="text-slate-300">—</span>
          )}
        </TableCell>
        <TableCell className="text-right text-sm font-medium tabular-nums">
          {currencyPrecise(lineTotal)}
        </TableCell>
      </TableRow>
      {isExpanded && (
        <TableRow className="bg-slate-50/70">
          <TableCell colSpan={8} className="p-4">
            <LineExpansion
              idx={idx}
              item={item}
              isEditing={isEditing}
              onEnterEdit={onEnterEdit}
              onExitEdit={onExitEdit}
              onUpdatePart={onUpdatePart}
              onUpdateLabor={onUpdateLabor}
              onResetLine={onResetLine}
            />
          </TableCell>
        </TableRow>
      )}
    </>
  );
}

function LineExpansion({
  item,
  isEditing,
  onEnterEdit,
  onExitEdit,
  onUpdatePart,
  onUpdateLabor,
  onResetLine,
}: {
  idx: number;
  item: EstimateLineItem;
  isEditing: boolean;
  onEnterEdit: () => void;
  onExitEdit: () => void;
  onUpdatePart: (p: Partial<PartDetail>) => void;
  onUpdateLabor: (p: Partial<LaborDetail>) => void;
  onResetLine: () => void;
}) {
  return (
    <div className="space-y-3">
      {/* Sources */}
      {item.sources ? (
        <div className="space-y-2">
          <div className="text-xs font-medium uppercase tracking-wider text-slate-500">
            Sources for this line
          </div>
          <div className="space-y-1.5">
            {item.sources.partCost && (
              <SourceRow label="Part cost" body={item.sources.partCost} />
            )}
            {item.sources.laborHours && (
              <SourceRow label="Labor hours" body={item.sources.laborHours} />
            )}
            {item.sources.laborRate && (
              <SourceRow label="Labor rate" body={item.sources.laborRate} />
            )}
          </div>
        </div>
      ) : (
        <p className="text-xs italic text-slate-500">
          No itemized sources available for this line.
        </p>
      )}

      {/* Edit form */}
      {isEditing && (
        <div className="space-y-3 rounded-md border border-amber-200 bg-white p-3">
          <div className="text-xs font-medium uppercase tracking-wider text-amber-800">
            Editing — values recompute live as you type
          </div>
          {item.part && (
            <div>
              <div className="text-xs font-medium text-slate-600">Part</div>
              <div className="mt-1 grid gap-2 sm:grid-cols-4">
                <NumberField
                  label="Unit cost ($)"
                  value={item.part.unitCost}
                  step={1}
                  min={0}
                  onChange={(v) => onUpdatePart({ unitCost: v })}
                />
                <NumberField
                  label="Quantity"
                  value={item.part.quantity}
                  step={1}
                  min={1}
                  onChange={(v) => onUpdatePart({ quantity: v })}
                />
                <NumberField
                  label="Markup (%)"
                  value={Math.round(item.part.markup * 100)}
                  step={5}
                  min={0}
                  onChange={(v) => onUpdatePart({ markup: v / 100 })}
                />
                <SelectField
                  label="Source"
                  value={item.part.source}
                  options={[
                    { value: "OEM", label: "OEM" },
                    { value: "aftermarket", label: "Aftermarket" },
                    { value: "recycled", label: "Recycled" },
                    { value: "remanufactured", label: "Remanufactured" },
                  ]}
                  onChange={(v) =>
                    onUpdatePart({ source: v as PartSource })
                  }
                />
              </div>
            </div>
          )}
          {item.labor && (
            <div>
              <div className="text-xs font-medium text-slate-600">Labor</div>
              <div className="mt-1 grid gap-2 sm:grid-cols-3">
                <NumberField
                  label="Hours"
                  value={item.labor.hours}
                  step={0.5}
                  min={0}
                  onChange={(v) => onUpdateLabor({ hours: v })}
                />
                <NumberField
                  label="Rate ($/hr)"
                  value={item.labor.rate}
                  step={5}
                  min={0}
                  onChange={(v) => onUpdateLabor({ rate: v })}
                />
                <SelectField
                  label="Category"
                  value={item.labor.category}
                  options={[
                    { value: "body", label: "Body" },
                    { value: "paint", label: "Paint" },
                    { value: "mechanical", label: "Mechanical" },
                    { value: "frame", label: "Frame" },
                    { value: "refinish", label: "Refinish" },
                    { value: "diagnostic", label: "Diagnostic" },
                  ]}
                  onChange={(v) =>
                    onUpdateLabor({ category: v as LaborCategory })
                  }
                />
              </div>
            </div>
          )}
          {!item.part && !item.labor && (
            <p className="text-xs italic text-slate-500">
              This line has no editable part or labor data.
            </p>
          )}
        </div>
      )}

      {/* Actions */}
      <div className="flex justify-end gap-2">
        {item.edited && (
          <Button size="sm" variant="outline" onClick={onResetLine}>
            Reset this line
          </Button>
        )}
        {isEditing ? (
          <Button size="sm" variant="outline" onClick={onExitEdit}>
            Done editing
          </Button>
        ) : (
          <Button size="sm" onClick={onEnterEdit}>
            Edit
          </Button>
        )}
      </div>
    </div>
  );
}

function SourceRow({ label, body }: { label: string; body: string }) {
  return (
    <div className="flex gap-2 text-xs">
      <span className="w-[90px] flex-none font-medium text-slate-500">
        {label}
      </span>
      <span className="text-slate-700">{body}</span>
    </div>
  );
}

// ─── Input helpers ──────────────────────────────────────────────────────

function NumberField({
  label,
  value,
  step,
  min,
  onChange,
}: {
  label: string;
  value: number;
  step?: number;
  min?: number;
  onChange: (v: number) => void;
}) {
  return (
    <label className="block">
      <span className="block text-[11px] font-medium text-slate-500">
        {label}
      </span>
      <input
        type="number"
        value={value}
        step={step}
        min={min}
        onChange={(e) => {
          const parsed = Number.parseFloat(e.target.value);
          onChange(Number.isFinite(parsed) ? parsed : 0);
        }}
        className="mt-0.5 block w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm tabular-nums shadow-sm focus:border-slate-500 focus:outline-none focus:ring-2 focus:ring-slate-200"
      />
    </label>
  );
}

function SelectField({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (v: string) => void;
}) {
  return (
    <label className="block">
      <span className="block text-[11px] font-medium text-slate-500">
        {label}
      </span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="mt-0.5 block w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm shadow-sm focus:border-slate-500 focus:outline-none focus:ring-2 focus:ring-slate-200"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

// ─── Sub-breakdowns + totals ────────────────────────────────────────────

function PartsBreakdown({ parts }: { parts: CostBreakdown["parts"] }) {
  const rows = [
    { label: "OEM", value: parts.oem, tone: PART_SOURCE_TONE.OEM },
    {
      label: "Aftermarket",
      value: parts.aftermarket,
      tone: PART_SOURCE_TONE.aftermarket,
    },
    { label: "Recycled", value: parts.recycled, tone: PART_SOURCE_TONE.recycled },
    {
      label: "Remanufactured",
      value: parts.remanufactured,
      tone: PART_SOURCE_TONE.remanufactured,
    },
  ].filter((r) => r.value > 0);
  return (
    <SubBreakdown title="Parts" total={parts.total}>
      {rows.length === 0 ? (
        <p className="text-xs text-slate-500">No parts on this estimate.</p>
      ) : (
        <ul className="space-y-1.5">
          {rows.map((r) => (
            <li
              key={r.label}
              className="flex items-center justify-between gap-2 text-sm"
            >
              <span
                className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-xs font-medium ${r.tone}`}
              >
                {r.label}
              </span>
              <span className="font-mono tabular-nums text-slate-700">
                {currency(r.value)}
              </span>
            </li>
          ))}
        </ul>
      )}
      <SubBreakdownFooter
        label="Parts total (incl. markup)"
        amount={parts.total}
      />
    </SubBreakdown>
  );
}

function LaborBreakdown({ labor }: { labor: CostBreakdown["labor"] }) {
  const categories = (
    [
      "body",
      "paint",
      "mechanical",
      "frame",
      "refinish",
      "diagnostic",
    ] as const
  )
    .map((key) => ({ key, data: labor[key] }))
    .filter(({ data }) => data.hours > 0);
  return (
    <SubBreakdown title="Labor" total={labor.totalCost}>
      {categories.length === 0 ? (
        <p className="text-xs text-slate-500">No labor on this estimate.</p>
      ) : (
        <ul className="space-y-1.5">
          {categories.map(({ key, data }) => (
            <li
              key={key}
              className="grid grid-cols-[1fr_60px_70px] items-baseline gap-1 text-sm tabular-nums"
            >
              <span className="text-slate-700">{LABOR_LABEL[key]}</span>
              <span className="text-right font-mono text-xs text-slate-500">
                {data.hours.toFixed(1)} hrs
              </span>
              <span className="text-right font-mono text-slate-700">
                {currency(data.cost)}
              </span>
            </li>
          ))}
        </ul>
      )}
      <SubBreakdownFooter
        label={`Labor total · blended ${currency(labor.blendedRate)}/hr`}
        amount={labor.totalCost}
      />
    </SubBreakdown>
  );
}

function OtherCharges({
  materials,
  sublet,
}: {
  materials: CostBreakdown["materials"];
  sublet?: CostBreakdown["sublet"];
}) {
  const materialRows = [
    { label: "Paint & materials", value: materials.paintAndMaterials },
    { label: "Shop supplies", value: materials.shopSupplies },
    { label: "Hazmat disposal", value: materials.hazmatDisposal },
  ].filter((r) => r.value > 0);
  const subletTotal = sublet?.total ?? 0;
  const combined = materials.total + subletTotal;
  return (
    <SubBreakdown title="Materials & other" total={combined}>
      {materialRows.length > 0 && (
        <>
          <div className="text-xs uppercase tracking-wider text-slate-400">
            Materials
          </div>
          <ul className="mb-2 space-y-1.5">
            {materialRows.map((r) => (
              <li
                key={r.label}
                className="flex items-center justify-between gap-2 text-sm tabular-nums"
              >
                <span className="text-slate-700">{r.label}</span>
                <span className="font-mono text-slate-700">
                  {currency(r.value)}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      {sublet && sublet.items.length > 0 && (
        <>
          <div className="text-xs uppercase tracking-wider text-slate-400">
            Sublet
          </div>
          <ul className="space-y-1.5">
            {sublet.items.map((item, idx) => (
              <li
                key={idx}
                className="flex items-center justify-between gap-2 text-sm tabular-nums"
              >
                <span className="flex-1 truncate text-slate-700">
                  {item.vendor ?? item.description}
                </span>
                <span className="font-mono text-slate-700">
                  {currency(item.cost)}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      {materialRows.length === 0 && (!sublet || sublet.items.length === 0) && (
        <p className="text-xs text-slate-500">
          No materials or sublet on this estimate.
        </p>
      )}
      <SubBreakdownFooter label="Materials + sublet" amount={combined} />
    </SubBreakdown>
  );
}

function TotalsRollup({ breakdown }: { breakdown: CostBreakdown }) {
  return (
    <section className="rounded-md border border-slate-200 bg-slate-50 p-4">
      <SectionHeader title="Totals" />
      <ul className="space-y-1.5">
        <li className="grid grid-cols-[1fr_auto] items-baseline gap-3 text-sm tabular-nums">
          <span className="text-slate-600">
            Subtotal (parts + labor + materials + sublet)
          </span>
          <span className="font-mono text-slate-700">
            {currencyPrecise(breakdown.subtotal)}
          </span>
        </li>
        <li className="grid grid-cols-[1fr_auto] items-baseline gap-3 text-sm tabular-nums">
          <span className="text-slate-600">
            Tax ({(breakdown.tax.rate * 100).toFixed(2)}% on{" "}
            {currency(breakdown.tax.taxableBase)} taxable base)
          </span>
          <span className="font-mono text-slate-700">
            {currencyPrecise(breakdown.tax.amount)}
          </span>
        </li>
        <li className="mt-2 grid grid-cols-[1fr_auto] items-baseline gap-3 border-t border-slate-200 pt-2 text-sm tabular-nums">
          <span className="font-medium text-slate-900">Total estimate</span>
          <span className="font-mono font-medium text-slate-900">
            {currencyPrecise(breakdown.totalEstimate)}
          </span>
        </li>
        <li className="grid grid-cols-[1fr_auto] items-baseline gap-3 text-sm tabular-nums">
          <span className="text-slate-600">
            Less deductible (per policy)
          </span>
          <span className="font-mono text-slate-700">
            −{currency(breakdown.deductible)}
          </span>
        </li>
        <li className="mt-2 grid grid-cols-[1fr_auto] items-baseline gap-3 border-t-2 border-slate-300 pt-2 text-base tabular-nums">
          <span className="font-semibold text-slate-900">Net payable</span>
          <span className="font-mono font-semibold text-emerald-700">
            {currencyPrecise(breakdown.netPayable)}
          </span>
        </li>
      </ul>
    </section>
  );
}

function ComparablesPanel({
  data,
}: {
  data: NonNullable<CostBreakdown["vsComparable"]>;
}) {
  const tone =
    Math.abs(data.deltaPercent) < 5
      ? "text-emerald-700"
      : Math.abs(data.deltaPercent) < 15
        ? "text-amber-700"
        : "text-red-700";
  return (
    <section className="rounded-md border border-slate-200 p-4">
      <SectionHeader title="vs. comparable claims" />
      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label="Carrier median" value={currency(data.carrierMedian)} />
        <Stat
          label="This estimate"
          value={
            <>
              <span className={`${tone} text-base font-semibold tabular-nums`}>
                {data.deltaPercent >= 0 ? "+" : ""}
                {data.deltaPercent.toFixed(1)}%
              </span>
              <span className="ml-1 text-xs text-slate-500">vs median</span>
            </>
          }
        />
        <Stat label="Sample size" value={`${data.sampleSize} settled claims`} />
      </div>
      <p className="mt-3 text-xs text-slate-600">{data.cohortDescription}</p>
    </section>
  );
}

function Stat({
  label,
  value,
}: {
  label: string;
  value: React.ReactNode;
}) {
  return (
    <div>
      <div className="text-xs uppercase tracking-wider text-slate-500">
        {label}
      </div>
      <div className="mt-1 text-base font-medium tabular-nums">{value}</div>
    </div>
  );
}

function OperationsLegend() {
  return (
    <div className="rounded-md border border-dashed border-slate-200 p-3 text-xs text-slate-500">
      <span className="font-medium text-slate-600">Operations: </span>
      {(Object.entries(OPERATION_TITLE) as [OperationCode, string][])
        .map(([code, title]) => `${code} = ${title}`)
        .join(" · ")}
    </div>
  );
}

function SectionHeader({ title }: { title: string }) {
  return (
    <h3 className="mb-2.5 text-xs font-medium uppercase tracking-wider text-slate-500">
      {title}
    </h3>
  );
}

function SubBreakdown({
  title,
  total,
  children,
}: {
  title: string;
  total: number;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-md border border-slate-200 p-3">
      <div className="flex items-baseline justify-between">
        <SectionHeader title={title} />
        <span className="text-xs font-mono tabular-nums text-slate-600">
          {currency(total)}
        </span>
      </div>
      <div className="space-y-2">{children}</div>
    </div>
  );
}

function SubBreakdownFooter({
  label,
  amount,
}: {
  label: string;
  amount: number;
}) {
  return (
    <div className="mt-3 flex items-baseline justify-between border-t border-slate-100 pt-2 text-xs">
      <span className="text-slate-500">{label}</span>
      <span className="font-mono font-medium tabular-nums text-slate-900">
        {currency(amount)}
      </span>
    </div>
  );
}

function OperationBadge({ op }: { op: OperationCode }) {
  return (
    <span
      title={OPERATION_TITLE[op]}
      className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10px] font-mono font-semibold ${OPERATION_TONE[op]}`}
    >
      {op}
    </span>
  );
}

function PartSourceBadge({ source }: { source: PartSource }) {
  return (
    <span
      className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10px] font-medium ${PART_SOURCE_TONE[source]}`}
    >
      {PART_SOURCE_LABEL[source]}
    </span>
  );
}
