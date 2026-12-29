"use client";

import { Minus, Plus } from "lucide-react";

import { cn } from "@/lib/utils";

/** Boutons de la boutique : mêmes variantes que le site, angles plus nets. */
export const squared = "rounded-md";

export const inputClass =
  "h-12 w-full rounded-md border border-white/20 bg-ink px-3.5 text-base text-bone placeholder:text-bone-dim/50 focus:border-gold focus:outline-none aria-[invalid=true]:border-red-400";

export function QuantityStepper({
  value,
  max,
  onChange,
  label,
}: {
  value: number;
  max: number;
  onChange: (n: number) => void;
  label: string;
}) {
  const btn =
    "flex h-11 w-11 items-center justify-center text-bone transition-colors hover:text-gold-bright disabled:opacity-30";
  return (
    <div
      className="inline-flex items-center rounded-md border border-white/20"
      role="group"
      aria-label={`Quantité : ${label}`}
    >
      <button
        type="button"
        className={btn}
        aria-label="Diminuer la quantité"
        disabled={value <= 1}
        onClick={() => onChange(value - 1)}
      >
        <Minus className="h-4 w-4" />
      </button>
      <span className="w-8 text-center font-heading font-bold tabular-nums" aria-live="polite">
        {value}
      </span>
      <button
        type="button"
        className={btn}
        aria-label="Augmenter la quantité"
        disabled={value >= max}
        onClick={() => onChange(value + 1)}
      >
        <Plus className="h-4 w-4" />
      </button>
    </div>
  );
}

export function FormField({
  id,
  label,
  error,
  hint,
  className,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  hint?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("min-w-0", className)}>
      <label htmlFor={id} className="mb-1.5 block text-sm font-semibold text-bone">
        {label}
      </label>
      {children}
      {error ? (
        <p id={`${id}-error`} className="mt-1.5 text-sm text-red-300">
          {error}
        </p>
      ) : (
        hint && <p className="mt-1.5 text-sm text-bone-dim">{hint}</p>
      )}
    </div>
  );
}
