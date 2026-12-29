"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

import { hasPrint } from "@/lib/store/format";
import { MAX_LINE_QTY, type CartLine, type StoreProduct } from "@/lib/store/types";

const STORAGE_KEY = "fcl-panier";

interface Cart {
  /** `false` tant que le panier enregistré n'est pas relu : évite un faux « vide ». */
  ready: boolean;
  lines: CartLine[];
  count: number;
  add: (line: CartLine) => void;
  update: (index: number, patch: Partial<CartLine>) => void;
  remove: (index: number) => void;
  clear: () => void;
}

const CartContext = createContext<Cart | null>(null);

function isLine(v: unknown): v is CartLine {
  const l = v as CartLine;
  return (
    typeof l?.slug === "string" &&
    typeof l.size === "string" &&
    typeof l.printName === "string" &&
    typeof l.printNumber === "string" &&
    Number.isInteger(l.quantity) &&
    l.quantity > 0
  );
}

function readStorage(): CartLine[] {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(data) ? data.filter(isLine) : [];
  } catch {
    return [];
  }
}

/** Fusionne les lignes identiques et borne les quantités. */
function normalize(lines: CartLine[]): CartLine[] {
  const out: CartLine[] = [];
  for (const l of lines) {
    const same = out.find(
      (o) =>
        o.slug === l.slug &&
        o.size === l.size &&
        o.printName === l.printName &&
        o.printNumber === l.printNumber,
    );
    if (same) same.quantity = Math.min(MAX_LINE_QTY, same.quantity + l.quantity);
    else out.push({ ...l, quantity: Math.min(MAX_LINE_QTY, l.quantity) });
  }
  return out;
}

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [lines, setLines] = useState<CartLine[]>([]);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setLines(readStorage());
    setReady(true);
    // Panier partagé entre les onglets.
    const sync = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) setLines(readStorage());
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);

  const change = useCallback((fn: (prev: CartLine[]) => CartLine[]) => {
    setLines((prev) => {
      const next = normalize(fn(prev));
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        // stockage bloqué (navigation privée) : le panier vit le temps de la visite
      }
      return next;
    });
  }, []);

  const value = useMemo<Cart>(
    () => ({
      ready,
      lines,
      count: lines.reduce((n, l) => n + l.quantity, 0),
      add: (line) => change((prev) => [...prev, line]),
      update: (index, patch) =>
        change((prev) => prev.map((l, i) => (i === index ? { ...l, ...patch } : l))),
      remove: (index) => change((prev) => prev.filter((_, i) => i !== index)),
      clear: () => change(() => []),
    }),
    [ready, lines, change],
  );
  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): Cart {
  const cart = useContext(CartContext);
  if (!cart) throw new Error("useCart hors de CartProvider");
  return cart;
}

/** Associe chaque ligne à son produit actuel et calcule le sous-total. */
export function resolveCart(lines: CartLine[], products: StoreProduct[]) {
  const resolved = lines.map((line) => {
    const product = products.find((p) => p.slug === line.slug);
    const size = product?.sizes.find((s) => s.label === line.size);
    const limits = [size?.remaining, product?.remaining].filter((n): n is number => n != null);
    const max = Math.min(MAX_LINE_QTY, ...limits);
    const problem = !product
      ? "Cet article n'est plus proposé."
      : !size
        ? "Cette taille n'est plus proposée."
        : max <= 0
          ? "Article épuisé."
          : line.quantity > max
            ? `Il n'en reste que ${max}.`
            : product.personalization && !hasPrint(line)
              ? "Flocage manquant : choisissez à nouveau ce maillot avec un nom ou un numéro."
              : null;
    return { line, product, max, problem };
  });
  return {
    resolved,
    subtotalCents: resolved.reduce(
      (n, r) => n + (r.product ? r.product.priceCents * r.line.quantity : 0),
      0,
    ),
    valid: lines.length > 0 && resolved.every((r) => !r.problem),
  };
}
