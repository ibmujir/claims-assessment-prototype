import type {
  CostBreakdown,
  EstimateLineItem,
  LaborByCategory,
  LaborCategory,
  PartSource,
} from "./types";

const SOURCE_TO_KEY: Record<
  PartSource,
  "oem" | "aftermarket" | "recycled" | "remanufactured"
> = {
  OEM: "oem",
  aftermarket: "aftermarket",
  recycled: "recycled",
  remanufactured: "remanufactured",
};

export function round2(n: number) {
  return Math.round(n * 100) / 100;
}

export function partsTotalForLine(line: EstimateLineItem) {
  if (!line.part) return 0;
  return line.part.unitCost * line.part.quantity * (1 + line.part.markup);
}

export function laborTotalForLine(line: EstimateLineItem) {
  if (!line.labor) return 0;
  return line.labor.hours * line.labor.rate;
}

export function lineTotal(line: EstimateLineItem) {
  return partsTotalForLine(line) + laborTotalForLine(line);
}

export function recomputeBreakdown(b: CostBreakdown): CostBreakdown {
  const parts = { oem: 0, aftermarket: 0, recycled: 0, remanufactured: 0 };
  const labor: Record<LaborCategory, LaborByCategory> = {
    body: { hours: 0, cost: 0 },
    paint: { hours: 0, cost: 0 },
    mechanical: { hours: 0, cost: 0 },
    frame: { hours: 0, cost: 0 },
    refinish: { hours: 0, cost: 0 },
    diagnostic: { hours: 0, cost: 0 },
  };
  for (const line of b.lineItems) {
    if (line.part) {
      const cost = partsTotalForLine(line);
      parts[SOURCE_TO_KEY[line.part.source]] += cost;
    }
    if (line.labor) {
      const cost = laborTotalForLine(line);
      labor[line.labor.category].hours += line.labor.hours;
      labor[line.labor.category].cost += cost;
    }
  }
  const partsTotal =
    parts.oem + parts.aftermarket + parts.recycled + parts.remanufactured;
  const laborTotalHours = Object.values(labor).reduce((s, l) => s + l.hours, 0);
  const laborTotalCost = Object.values(labor).reduce((s, l) => s + l.cost, 0);
  const subletTotal = b.sublet?.total ?? 0;
  const subtotal = round2(
    partsTotal + laborTotalCost + b.materials.total + subletTotal,
  );
  const taxableBase = round2(partsTotal + b.materials.total);
  const taxAmount = round2(taxableBase * b.tax.rate);
  const totalEstimate = round2(subtotal + taxAmount);
  const netPayable = round2(totalEstimate - b.deductible);

  let deltaPercent = b.vsComparable?.deltaPercent ?? 0;
  if (b.vsComparable) {
    deltaPercent = round2(
      ((totalEstimate - b.vsComparable.carrierMedian) /
        b.vsComparable.carrierMedian) *
        100,
    );
  }

  return {
    ...b,
    parts: {
      oem: round2(parts.oem),
      aftermarket: round2(parts.aftermarket),
      recycled: round2(parts.recycled),
      remanufactured: round2(parts.remanufactured),
      total: round2(partsTotal),
    },
    labor: {
      body: { hours: round2(labor.body.hours), cost: round2(labor.body.cost) },
      paint: { hours: round2(labor.paint.hours), cost: round2(labor.paint.cost) },
      mechanical: {
        hours: round2(labor.mechanical.hours),
        cost: round2(labor.mechanical.cost),
      },
      frame: { hours: round2(labor.frame.hours), cost: round2(labor.frame.cost) },
      refinish: {
        hours: round2(labor.refinish.hours),
        cost: round2(labor.refinish.cost),
      },
      diagnostic: {
        hours: round2(labor.diagnostic.hours),
        cost: round2(labor.diagnostic.cost),
      },
      totalHours: round2(laborTotalHours),
      totalCost: round2(laborTotalCost),
      blendedRate:
        laborTotalHours > 0 ? round2(laborTotalCost / laborTotalHours) : 0,
    },
    subtotal,
    tax: { ...b.tax, taxableBase, amount: taxAmount },
    totalEstimate,
    netPayable,
    vsComparable: b.vsComparable
      ? { ...b.vsComparable, deltaPercent }
      : undefined,
  };
}

export function currency(n: number, fractionDigits = 0) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(n);
}

export const currencyPrecise = (n: number) => currency(n, 2);
