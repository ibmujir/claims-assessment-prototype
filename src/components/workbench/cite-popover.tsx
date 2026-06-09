"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Inline citation popover. Wrap any value that has a source —
 * hover (or focus) shows the popover; click pins it open.
 *
 * <CitePopover kicker="Labor hours · source" body="Mitchell labor guide…" footer="mitchell.cloud/…">
 *   <span>4.0</span>
 * </CitePopover>
 */
export function CitePopover({
  kicker,
  body,
  footer,
  side = "bottom-right",
  children,
}: {
  kicker: string;
  body: React.ReactNode;
  footer?: string;
  side?: "bottom-right" | "bottom-left";
  children: React.ReactNode;
}) {
  const [pinned, setPinned] = useState(false);
  const root = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    if (!pinned) return;
    const onDoc = (e: MouseEvent) => {
      if (!root.current) return;
      if (!root.current.contains(e.target as Node)) setPinned(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [pinned]);

  const sideClass =
    side === "bottom-right"
      ? "right-0"
      : "left-0";
  const arrowClass = side === "bottom-right" ? "right-3" : "left-3";

  return (
    <span
      ref={root}
      className="group/cite relative inline-flex cursor-help items-center gap-1 border-b border-dashed border-slate-400/70 align-baseline focus:outline-none"
      tabIndex={0}
      onClick={(e) => {
        e.stopPropagation();
        setPinned((p) => !p);
      }}
    >
      {children}
      <span
        className="inline-flex h-3 w-3 items-center justify-center rounded-full border border-slate-400 bg-white text-[8px] font-medium text-slate-500 transition-colors group-hover/cite:border-slate-700 group-hover/cite:text-slate-900"
        aria-hidden
      >
        i
      </span>
      <span
        role="tooltip"
        className={[
          "pointer-events-none absolute top-full z-50 mt-2 w-[320px] -translate-y-1 rounded-lg bg-slate-900 p-3 text-left text-xs leading-relaxed text-slate-100 opacity-0 shadow-xl transition group-hover/cite:pointer-events-auto group-hover/cite:translate-y-0 group-hover/cite:opacity-100 group-focus/cite:pointer-events-auto group-focus/cite:translate-y-0 group-focus/cite:opacity-100",
          sideClass,
          pinned ? "pointer-events-auto translate-y-0 opacity-100" : "",
        ].join(" ")}
      >
        <span
          aria-hidden
          className={`absolute -top-1 h-2 w-2 rotate-45 bg-slate-900 ${arrowClass}`}
        />
        <span className="block font-mono text-[10px] uppercase tracking-wider text-slate-400">
          {kicker}
        </span>
        <span className="mt-1 block text-slate-100">{body}</span>
        {footer && (
          <span className="mt-2 block border-t border-slate-700 pt-2 font-mono text-[10.5px] text-slate-400">
            {footer}
          </span>
        )}
      </span>
    </span>
  );
}
