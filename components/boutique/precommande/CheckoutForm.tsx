"use client";

import { useState } from "react";
import Link from "next/link";
import { Loader2, Lock } from "lucide-react";

import { resolveCart, useCart } from "@/components/boutique/precommande/cart";
import { CartSkeleton, EmptyCart } from "@/components/boutique/precommande/CartView";
import { SaleNotice, useSale } from "@/components/boutique/precommande/sale";
import { FormField, inputClass, squared } from "@/components/boutique/precommande/ui";
import { Button } from "@/components/ui/button";
import { formatCents, printLabel } from "@/lib/store/format";
import type { DeliveryMode, PublicSettings, StoreProduct } from "@/lib/store/types";
import { cn } from "@/lib/utils";

const ATTEMPT_KEY = "fcl-paiement";

/** Dernière tentative de paiement : renvoyer la même commande ne la duplique pas. */
interface Attempt {
  key: string;
  signature: string;
  token?: string;
}

function readAttempt(): Attempt | null {
  try {
    return JSON.parse(sessionStorage.getItem(ATTEMPT_KEY) ?? "null") as Attempt | null;
  } catch {
    return null;
  }
}

function saveAttempt(a: Attempt) {
  try {
    sessionStorage.setItem(ATTEMPT_KEY, JSON.stringify(a));
  } catch {
    // stockage bloqué : le serveur garde ses propres protections
  }
}

async function sign(value: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

const EMPTY = {
  lastName: "",
  firstName: "",
  email: "",
  phone: "",
  line1: "",
  line2: "",
  postalCode: "",
  city: "",
};
type Fields = typeof EMPTY;
type Errors = Partial<Record<keyof Fields | "terms", string>>;

function validate(f: Fields, mode: DeliveryMode, terms: boolean): Errors {
  const errors: Errors = {};
  if (!f.lastName.trim()) errors.lastName = "Indiquez votre nom.";
  if (!f.firstName.trim()) errors.firstName = "Indiquez votre prénom.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(f.email.trim())) {
    errors.email = "Indiquez une adresse e-mail valide, par exemple nom@exemple.fr.";
  }
  if (
    !/^\+?[\d .\-()]{9,20}$/.test(f.phone.trim()) ||
    f.phone.replace(/\D/g, "").length < 9
  ) {
    errors.phone = "Indiquez un numéro valide, par exemple 06 12 34 56 78.";
  }
  if (mode === "shipping") {
    if (!f.line1.trim()) errors.line1 = "Indiquez votre adresse.";
    if (!/^\d{5}$/.test(f.postalCode.trim())) errors.postalCode = "5 chiffres attendus.";
    if (!f.city.trim()) errors.city = "Indiquez votre ville.";
  }
  if (!terms) errors.terms = "Acceptez les conditions de vente pour continuer.";
  return errors;
}

export function CheckoutForm({
  products,
  settings,
  renderedAt,
}: {
  products: StoreProduct[];
  settings: PublicSettings;
  renderedAt: number;
}) {
  const cart = useCart();
  const { phase } = useSale(settings, renderedAt);
  const canShip = settings.shippingEnabled && settings.shippingFeeCents != null;
  const [mode, setMode] = useState<DeliveryMode>(settings.pickupEnabled ? "pickup" : "shipping");
  const [fields, setFields] = useState<Fields>(EMPTY);
  const [terms, setTerms] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!cart.ready) return <CartSkeleton />;
  if (cart.lines.length === 0) return <EmptyCart />;
  const { resolved, subtotalCents, valid } = resolveCart(cart.lines, products);
  const shippingCents = mode === "shipping" ? (settings.shippingFeeCents ?? 0) : 0;
  const totalCents = subtotalCents + shippingCents;

  const bind = (name: keyof Fields) => ({
    id: name,
    name,
    value: fields[name],
    className: inputClass,
    "aria-invalid": Boolean(errors[name]),
    "aria-describedby": errors[name] ? `${name}-error` : undefined,
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
      setFields((f) => ({ ...f, [name]: e.target.value }));
      setErrors((prev) => ({ ...prev, [name]: undefined }));
    },
  });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setFailure(null);
    const found = validate(fields, mode, terms);
    setErrors(found);
    const first = Object.keys(found)[0];
    if (first) {
      document.getElementById(first)?.focus();
      return;
    }
    setBusy(true);
    try {
      const content = {
        items: cart.lines,
        customer: {
          firstName: fields.firstName,
          lastName: fields.lastName,
          email: fields.email,
          phone: fields.phone,
        },
        deliveryMode: mode,
        address:
          mode === "shipping"
            ? {
                line1: fields.line1,
                line2: fields.line2,
                postalCode: fields.postalCode,
                city: fields.city,
              }
            : null,
      };
      const signature = await sign(content);
      const last = readAttempt();
      const same = last?.signature === signature;
      const attempt: Attempt = same ? last : { key: crypto.randomUUID(), signature };
      // Conserve l'ancien jeton tant que la nouvelle commande n'est pas confirmée.
      saveAttempt({ ...attempt, token: last?.token });

      const res = await fetch("/api/boutique/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...content,
          idempotencyKey: attempt.key,
          expectedTotalCents: totalCents,
          replaces: same ? undefined : last?.token,
          acceptTerms: true,
        }),
        signal: AbortSignal.timeout(45_000),
      });
      const data = (await res.json().catch(() => null)) as {
        ok: boolean;
        url?: string;
        token?: string;
        error?: string;
      } | null;
      if (!res.ok || !data?.url) {
        setFailure(data?.error ?? "Le paiement n'a pas pu s'ouvrir. Réessayez dans un instant.");
        setBusy(false);
        return;
      }
      saveAttempt({ ...attempt, token: data.token });
      window.location.assign(data.url); // le bouton reste occupé pendant la redirection
    } catch {
      setFailure(
        "La connexion a été interrompue. Vérifiez votre réseau puis réessayez : votre commande ne sera pas créée deux fois.",
      );
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={submit}
      noValidate
      className="grid items-start gap-10 lg:grid-cols-[1fr_360px] lg:gap-14"
    >
      <div className="space-y-10">
        <section aria-labelledby="titre-coordonnees">
          <h2 id="titre-coordonnees" className="mb-5 text-xl font-extrabold text-bone">
            Vos coordonnées
          </h2>
          <div className="grid gap-5 sm:grid-cols-2">
            <FormField id="lastName" label="Nom" error={errors.lastName}>
              <input {...bind("lastName")} autoComplete="family-name" maxLength={60} />
            </FormField>
            <FormField id="firstName" label="Prénom" error={errors.firstName}>
              <input {...bind("firstName")} autoComplete="given-name" maxLength={60} />
            </FormField>
            <FormField
              id="email"
              label="Adresse e-mail"
              error={errors.email}
              hint="Pour recevoir votre confirmation."
            >
              <input {...bind("email")} type="email" inputMode="email" autoComplete="email" maxLength={200} />
            </FormField>
            <FormField
              id="phone"
              label="Téléphone"
              error={errors.phone}
              hint="Pour vous prévenir à la remise."
            >
              <input {...bind("phone")} type="tel" autoComplete="tel" maxLength={20} />
            </FormField>
          </div>
        </section>

        <section aria-labelledby="titre-livraison">
          <h2 id="titre-livraison" className="mb-5 text-xl font-extrabold text-bone">
            Remise de la commande
          </h2>
          <div className="space-y-3">
            {settings.pickupEnabled && (
              <DeliveryOption
                checked={mode === "pickup"}
                onSelect={() => setMode("pickup")}
                title="Retrait au club"
                price="Gratuit"
                detail={
                  settings.pickupDetails || "Le lieu et la date vous seront communiqués."
                }
              />
            )}
            {canShip && (
              <DeliveryOption
                checked={mode === "shipping"}
                onSelect={() => setMode("shipping")}
                title="Livraison à domicile"
                price={
                  settings.shippingFeeCents === 0 ? "Gratuit" : formatCents(settings.shippingFeeCents!)
                }
                detail="En France métropolitaine."
              />
            )}
          </div>
          {settings.deliveryEstimate && (
            <p className="mt-3 text-sm text-bone-dim">{settings.deliveryEstimate}</p>
          )}
          {mode === "shipping" && (
            <div className="mt-6 grid gap-5 sm:grid-cols-[160px_1fr]">
              <FormField id="line1" label="Adresse" error={errors.line1} className="sm:col-span-2">
                <input {...bind("line1")} autoComplete="address-line1" maxLength={120} />
              </FormField>
              <FormField id="line2" label="Complément (facultatif)" className="sm:col-span-2">
                <input {...bind("line2")} autoComplete="address-line2" maxLength={120} />
              </FormField>
              <FormField id="postalCode" label="Code postal" error={errors.postalCode}>
                <input {...bind("postalCode")} inputMode="numeric" autoComplete="postal-code" maxLength={5} />
              </FormField>
              <FormField id="city" label="Ville" error={errors.city}>
                <input {...bind("city")} autoComplete="address-level2" maxLength={80} />
              </FormField>
            </div>
          )}
        </section>
      </div>

      <aside className="border border-white/10 bg-ink-800 p-5 sm:p-6 lg:sticky lg:top-40">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="text-lg font-extrabold text-bone">Votre commande</h2>
          <Link
            href="/boutique/panier"
            className="text-sm font-semibold text-bone-dim underline underline-offset-4 hover:text-gold-bright"
          >
            Modifier
          </Link>
        </div>
        <ul className="mt-4 space-y-3 border-b border-white/10 pb-4">
          {resolved.map(({ line, product, problem }, i) => (
            <li key={i} className="flex justify-between gap-4 text-sm">
              <span className="min-w-0">
                <span className="block font-semibold text-bone">{product?.name ?? line.slug}</span>
                <span className="text-bone-dim">
                  {line.size}
                  {printLabel(line) && `, flocage ${printLabel(line)}`} × {line.quantity}
                </span>
                {problem && <span className="block text-red-300">{problem}</span>}
              </span>
              <span className="shrink-0 text-bone">
                {product && formatCents(product.priceCents * line.quantity)}
              </span>
            </li>
          ))}
          <li className="flex justify-between text-sm text-bone-dim">
            <span>{mode === "shipping" ? "Livraison" : "Retrait au club"}</span>
            <span>{shippingCents > 0 ? formatCents(shippingCents) : "Gratuit"}</span>
          </li>
        </ul>
        <div className="mt-4 flex items-baseline justify-between">
          <span className="font-bold text-bone">Total TTC</span>
          <span className="font-display text-3xl text-gold-bright">{formatCents(totalCents)}</span>
        </div>

        <label className="mt-5 flex cursor-pointer gap-3 text-sm leading-relaxed text-bone-dim">
          <input
            id="terms"
            type="checkbox"
            checked={terms}
            aria-invalid={Boolean(errors.terms)}
            aria-describedby={errors.terms ? "terms-error" : undefined}
            onChange={(e) => {
              setTerms(e.target.checked);
              setErrors((prev) => ({ ...prev, terms: undefined }));
            }}
            className="mt-0.5 h-5 w-5 shrink-0 accent-gold"
          />
          <span>
            J&apos;accepte les{" "}
            <Link href="/boutique/cgv" target="_blank" className="text-bone underline underline-offset-4">
              conditions générales de vente
            </Link>{" "}
            et j&apos;ai lu la{" "}
            <Link href="/boutique/confidentialite" target="_blank" className="text-bone underline underline-offset-4">
              politique de confidentialité
            </Link>
            .
          </span>
        </label>
        {errors.terms && (
          <p id="terms-error" className="mt-2 text-sm text-red-300">
            {errors.terms}
          </p>
        )}

        {settings.minimumQuantity > 0 && (
          <p className="mt-5 text-sm leading-relaxed text-bone-dim">
            Les maillots sont fabriqués si au moins {settings.minimumQuantity} sont commandés. Sinon,
            vous êtes remboursé intégralement.
          </p>
        )}
        <SaleNotice sale={settings} renderedAt={renderedAt} className="mt-5 bg-ink" />
        {failure && (
          <p role="alert" className="mt-5 border-l-4 border-red-400 bg-ink px-4 py-3 text-sm text-red-200">
            {failure}
          </p>
        )}
        {/* Libellé imposé par l'article L221-14 du Code de la consommation. */}
        <Button
          type="submit"
          size="lg"
          className={cn(squared, "mt-5 h-auto min-h-14 w-full whitespace-normal py-3")}
          disabled={busy || !valid || phase !== "open"}
        >
          {busy ? (
            <>
              <Loader2 className="animate-spin" aria-hidden />
              Ouverture du paiement…
            </>
          ) : (
            "Commander avec obligation de paiement"
          )}
        </Button>
        <p className="mt-4 flex items-start gap-2 text-sm text-bone-dim">
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-forest-bright" aria-hidden />
          <span>
            Paiement par carte sur la page sécurisée de Stripe, encaissé par{" "}
            {settings.legal.sellerName}, vendeur de la collection. Vos données bancaires ne
            transitent jamais par ce site.
          </span>
        </p>
      </aside>
    </form>
  );
}

function DeliveryOption({
  checked,
  onSelect,
  title,
  price,
  detail,
}: {
  checked: boolean;
  onSelect: () => void;
  title: string;
  price: string;
  detail: string;
}) {
  return (
    <label
      className={cn(
        "flex cursor-pointer items-start gap-3.5 border p-4 transition-colors focus-within:outline focus-within:outline-2 focus-within:outline-gold-bright",
        checked ? "border-gold bg-ink-800" : "border-white/15 hover:border-white/40",
      )}
    >
      <input
        type="radio"
        name="remise"
        checked={checked}
        onChange={onSelect}
        className="mt-1 h-4 w-4 shrink-0 accent-gold"
      />
      <span className="flex-1">
        <span className="flex justify-between gap-3 font-bold text-bone">
          {title}
          <span>{price}</span>
        </span>
        <span className="mt-0.5 block text-sm text-bone-dim">{detail}</span>
      </span>
    </label>
  );
}
