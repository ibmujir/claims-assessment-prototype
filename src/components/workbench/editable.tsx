"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

/**
 * Click-to-edit number cell. Renders as text by default;
 * on click, swaps to an <input type="number">, auto-focused.
 * Commits on blur or Enter; reverts on Escape.
 */
export function EditableNumber({
  value,
  onCommit,
  step = 0.5,
  min = 0,
  prefix,
  suffix,
  format = (v) => v.toFixed(1),
  modified = false,
  className,
}: {
  value: number;
  onCommit: (v: number) => void;
  step?: number;
  min?: number;
  prefix?: string;
  suffix?: string;
  format?: (v: number) => string;
  modified?: boolean;
  className?: string;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(String(value));
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (editing && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [editing]);

  function commit(raw: string) {
    const parsed = Number.parseFloat(raw);
    setEditing(false);
    if (!Number.isFinite(parsed)) return;
    if (parsed !== value) onCommit(parsed);
  }

  if (editing) {
    return (
      <input
        ref={inputRef}
        type="number"
        step={step}
        min={min}
        defaultValue={value}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={(e) => commit(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commit((e.target as HTMLInputElement).value);
          }
          if (e.key === "Escape") {
            e.preventDefault();
            setEditing(false);
            setDraft(String(value));
          }
        }}
        onClick={(e) => e.stopPropagation()}
        className={cn(
          "inline-block w-20 rounded-sm bg-white px-1 py-0.5 text-right font-mono text-[13px] tabular-nums ring-1 ring-amber-500 outline-none",
          className,
        )}
      />
    );
  }

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        setEditing(true);
        setDraft(String(value));
      }}
      className={cn(
        "relative inline-flex items-baseline rounded-sm px-1 py-0.5 font-mono tabular-nums transition-colors hover:bg-amber-50 hover:ring-1 hover:ring-amber-200",
        modified && "bg-amber-50 ring-1 ring-amber-300",
        className,
      )}
    >
      {prefix}
      {format(value)}
      {suffix}
      {modified && (
        <span
          aria-label="Modified from AI default"
          className="absolute -top-0.5 -right-0.5 inline-block h-1.5 w-1.5 rounded-full bg-amber-500 ring-1 ring-white"
        />
      )}
    </button>
  );
}

/**
 * Click-to-edit text cell — single-line. Same affordance as
 * EditableNumber but renders an <input type="text">.
 */
export function EditableText({
  value,
  onCommit,
  placeholder,
  modified = false,
  className,
}: {
  value: string;
  onCommit: (v: string) => void;
  placeholder?: string;
  modified?: boolean;
  className?: string;
}) {
  const [editing, setEditing] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (editing && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [editing]);

  function commit(raw: string) {
    const next = raw.trim();
    setEditing(false);
    if (next !== value) onCommit(next);
  }

  if (editing) {
    return (
      <input
        ref={inputRef}
        type="text"
        defaultValue={value}
        placeholder={placeholder}
        onBlur={(e) => commit(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commit((e.target as HTMLInputElement).value);
          }
          if (e.key === "Escape") {
            e.preventDefault();
            setEditing(false);
          }
        }}
        onClick={(e) => e.stopPropagation()}
        className={cn(
          "block w-full rounded-sm bg-white px-1 py-0.5 text-sm ring-1 ring-amber-500 outline-none",
          className,
        )}
      />
    );
  }

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        setEditing(true);
      }}
      className={cn(
        "relative inline-block max-w-full rounded-sm px-1 py-0.5 text-left text-sm transition-colors hover:bg-amber-50 hover:ring-1 hover:ring-amber-200",
        modified && "bg-amber-50 ring-1 ring-amber-300",
        className,
      )}
    >
      {value || (
        <span className="italic text-slate-400">{placeholder ?? "—"}</span>
      )}
      {modified && (
        <span
          aria-label="Modified from AI default"
          className="absolute top-0.5 right-0.5 inline-block h-1.5 w-1.5 rounded-full bg-amber-500 ring-1 ring-white"
        />
      )}
    </button>
  );
}
