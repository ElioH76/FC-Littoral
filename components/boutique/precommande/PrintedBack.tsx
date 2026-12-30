"use client";

import { useEffect, useRef, useState } from "react";
import { Barlow_Semi_Condensed } from "next/font/google";
import Image from "next/image";

import type { PrintPreview } from "@/data/flocage";
import { printLabel } from "@/lib/store/format";
import { cn } from "@/lib/utils";

const nameFont = Barlow_Semi_Condensed({ subsets: ["latin"], weight: "700", display: "swap" });

/**
 * Chiffres dessinés par leur ligne centrale, à épaissir d'un trait de 50 : le
 * filet du maillot domicile est la même ligne, plus fine. `min` et `max` = bords
 * gauche et droit une fois épaissis ; hauteur totale 320.
 */
const STROKE = 50;
const DIGITS: Record<string, { d: string; min: number; max: number }> = {
  "0": { d: "M0 50A50 50 0 0 1 100 50V220A50 50 0 0 1 0 220Z", min: -25, max: 125 },
  "1": { d: "M6 52L44 13Q60 -3 60 20V295", min: -11, max: 85 },
  "2": { d: "M0 80V50A50 50 0 0 1 100 50V74C100 140 0 175 0 270H125", min: -25, max: 125 },
  "3": {
    d: "M0 78V50A50 50 0 0 1 100 50V82A48 48 0 0 1 52 130H34M52 130A48 48 0 0 1 100 178V220A50 50 0 0 1 0 220V192",
    min: -25,
    max: 125,
  },
  "4": { d: "M58 -25L2 212H130M86 130V295", min: -25, max: 130 },
  "5": {
    d: "M118 0H2V147M2 134C12 114 30 106 50 106A50 50 0 0 1 100 156V220A50 50 0 0 1 0 220V192",
    min: -25,
    max: 125,
  },
  "6": { d: "M100 78V50A50 50 0 0 0 0 50V220A50 50 0 0 0 100 220V170A50 50 0 0 0 0 170", min: -25, max: 125 },
  "7": { d: "M-25 0H96L36 295", min: -25, max: 125 },
  "8": {
    d: "M50 130A46 46 0 0 1 4 84V46A46 46 0 0 1 96 46V84A46 46 0 0 1 50 130ZM50 130A50 50 0 0 0 0 180V220A50 50 0 0 0 100 220V180A50 50 0 0 0 50 130Z",
    min: -25,
    max: 125,
  },
  "9": { d: "M0 192V220A50 50 0 0 0 100 220V50A50 50 0 0 0 0 50V100A50 50 0 0 0 100 100", min: -25, max: 125 },
};
const GAP = 22;
const NAME_SIZE = 74;

/** Textes d'exemple des photos d'origine, estompés tant que le champ est intact. */
const SAMPLE = { name: "TON NOM", number: "10" };
const SAMPLE_OPACITY = 0.35;

export interface Print {
  printName: string;
  printNumber: string;
  /** Champ jamais modifié : l'exemple reste visible, en transparence. */
  sampleName: boolean;
  sampleNumber: boolean;
}

/** Dos du maillot avec le nom et le numéro saisis. Remplit son conteneur. */
export function PrintedBack({
  preview,
  printName,
  printNumber,
  sampleName,
  sampleNumber,
  productName,
  sizes,
  className,
}: Print & {
  preview: PrintPreview;
  productName: string;
  sizes: string;
  className?: string;
}) {
  const text = useRef<SVGTextElement>(null);
  const [width, setWidth] = useState(0);
  const shownName = sampleName ? SAMPLE.name : printName.trim();
  const shownNumber = sampleNumber ? (preview.sampleNumber ?? SAMPLE.number) : printNumber;
  // Un nom long est réduit pour tenir entre les bandes, comme à l'atelier.
  useEffect(() => {
    let current = true;
    const measure = () => current && setWidth(text.current?.getComputedTextLength() ?? 0);
    measure();
    document.fonts?.ready.then(measure);
    return () => {
      current = false;
    };
  }, [shownName]);

  const { name, number, centerX, color, inline } = preview;
  const nameScale = width > name.maxWidth ? name.maxWidth / width : 1;
  const digits = [...shownNumber].map((c) => DIGITS[c]).filter(Boolean);
  const total = digits.reduce((n, g) => n + g.max - g.min, 0) + GAP * Math.max(0, digits.length - 1);
  const scale = number.height / 320;
  let x = -total / 2;
  const placed = digits.map((g) => {
    const left = x - g.min;
    x += g.max - g.min + GAP;
    return { d: g.d, left };
  });
  const label = printLabel({ printName: printName.trim(), printNumber });

  return (
    <div className={cn("absolute inset-0", className)}>
      <Image src={preview.blank} alt="" fill sizes={sizes} className="object-contain" />
      <svg
        viewBox="0 0 1000 1250"
        role="img"
        aria-label={`${productName}, vue de dos${label && ` avec le flocage ${label}`}`}
        className="absolute inset-0 h-full w-full"
      >
        <g
          transform={`translate(${centerX} ${number.top}) scale(${scale}) translate(0 25)`}
          fill="none"
          opacity={sampleNumber ? SAMPLE_OPACITY : undefined}
          strokeMiterlimit={3}
        >
          {placed.map((g, i) => (
            <g key={i} transform={`translate(${g.left} 0)`}>
              <path d={g.d} stroke={color} strokeWidth={STROKE} />
              {inline && <path d={g.d} stroke={inline} strokeWidth={8} />}
            </g>
          ))}
        </g>
        <text
          ref={text}
          transform={`translate(${centerX} ${name.baseline}) scale(${nameScale})`}
          textAnchor="middle"
          fontSize={NAME_SIZE}
          letterSpacing={2}
          fill={color}
          opacity={sampleName ? SAMPLE_OPACITY : undefined}
          className={nameFont.className}
        >
          {shownName}
        </text>
      </svg>
    </div>
  );
}
