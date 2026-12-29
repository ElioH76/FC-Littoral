"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { Check } from "lucide-react";

import { useCart } from "@/components/boutique/precommande/cart";
import { MinimumNote } from "@/components/boutique/precommande/MinimumBar";
import { PrintedBack, type Print } from "@/components/boutique/precommande/PrintedBack";
import { SaleNotice, useSale, type SaleDates } from "@/components/boutique/precommande/sale";
import { QuantityStepper, inputClass, squared } from "@/components/boutique/precommande/ui";
import { Button } from "@/components/ui/button";
import { printPreviews } from "@/data/flocage";
import { cleanPrintName, formatCents, hasPrint, printLabel } from "@/lib/store/format";
import { MAX_LINE_QTY, PRINT_NAME_MAX, type StoreProduct } from "@/lib/store/types";
import { cn } from "@/lib/utils";

export function ProductDetail({
  product,
  sale,
  renderedAt,
  minimum,
}: {
  product: StoreProduct;
  sale: SaleDates;
  renderedAt: number;
  /** Minimum de maillots à vendre. 0 = sans objet pour cet article. */
  minimum: number;
}) {
  const { add } = useCart();
  const { phase } = useSale(sale, renderedAt);
  const single = product.sizes.length === 1;
  const [size, setSize] = useState(single ? product.sizes[0].label : "");
  const [printName, setPrintName] = useState("");
  const [printNumber, setPrintNumber] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [missingSize, setMissingSize] = useState(false);
  const [missingPrint, setMissingPrint] = useState(false);
  const [added, setAdded] = useState<string | null>(null);
  const images = product.images.length > 0 ? product.images : ["/logo.png"];
  const [photo, setPhoto] = useState(0);
  // Photo de dos sur laquelle le flocage peut s'afficher en direct (-1 = aucune).
  const back = product.personalization ? images.findIndex((src) => Object.hasOwn(printPreviews, src)) : -1;
  const printed = Boolean(printName.trim() || printNumber);
  // Un champ jamais modifié garde son exemple ; vidé exprès, il reste vide.
  const [touched, setTouched] = useState({ name: false, number: false });
  const print: Print = {
    printName,
    printNumber,
    sampleName: !touched.name,
    sampleNumber: !touched.number,
  };

  const chosen = product.sizes.find((s) => s.label === size);
  const limits = [chosen?.remaining, product.remaining].filter((n): n is number => n != null);
  const max = Math.min(MAX_LINE_QTY, ...limits);
  const soldOut = product.remaining === 0 || product.sizes.every((s) => s.remaining === 0);

  function submit() {
    if (!chosen) {
      setMissingSize(true);
      document.getElementById("tailles")?.scrollIntoView({ block: "center" });
      return;
    }
    const clean = { printName: printName.trim(), printNumber };
    if (product.personalization && !hasPrint(clean)) {
      setMissingPrint(true);
      document.getElementById("flocage")?.focus();
      return;
    }
    add({ slug: product.slug, size, ...clean, quantity: Math.min(quantity, max) });
    const details = [!single && `taille ${size}`, printLabel(clean) && `flocage ${printLabel(clean)}`];
    setAdded(`${[product.name, ...details].filter(Boolean).join(", ")} ajouté au panier.`);
    // Le maillot suivant est souvent pour quelqu'un d'autre.
    setQuantity(1);
    setPrintName("");
    setPrintNumber("");
    setTouched({ name: false, number: false });
  }

  return (
    <div className="grid gap-8 md:grid-cols-[1.15fr_1fr] md:gap-14">
      <Gallery
        name={product.name}
        images={images}
        index={photo}
        onChange={setPhoto}
        back={back}
        print={print}
        printed={printed}
      />
      <div>
        <p className="text-sm font-semibold text-gold-bright">Collection officielle</p>
        <h1 className="mt-2 text-3xl font-black text-bone sm:text-4xl">{product.name}</h1>
        <p className="mt-4 font-display text-4xl text-gold-bright">
          {formatCents(product.priceCents)}{" "}
          <span className="font-sans text-sm text-bone-dim">TTC{minimum > 0 && " *"}</span>
        </p>
        {minimum > 0 && <MinimumNote minimum={minimum} className="mt-1.5" />}
        <p className="mt-5 max-w-prose whitespace-pre-line leading-relaxed text-bone-dim">
          {product.description}
        </p>
        <SaleNotice sale={sale} renderedAt={renderedAt} className="mt-7" />

        {phase !== "closed" && (
          <div className="mt-8 space-y-7">
            {!single && (
              <fieldset id="tailles">
                <legend className="mb-3 text-sm font-semibold text-bone">Taille</legend>
                <div className="flex flex-wrap gap-2">
                  {product.sizes.map((s) => (
                    <label key={s.label} className="relative">
                      <input
                        type="radio"
                        name="taille"
                        value={s.label}
                        checked={size === s.label}
                        disabled={s.remaining === 0}
                        onChange={() => {
                          setSize(s.label);
                          setMissingSize(false);
                          setAdded(null);
                          setQuantity(1);
                        }}
                        className="peer sr-only"
                      />
                      <span
                        className={cn(
                          "flex h-12 min-w-14 cursor-pointer items-center justify-center rounded-md border border-white/20 px-3 font-heading text-sm font-bold text-bone transition-colors hover:border-gold",
                          "peer-checked:border-gold peer-checked:bg-gold peer-checked:text-ink",
                          "peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-gold-bright",
                          "peer-disabled:cursor-not-allowed peer-disabled:border-white/10 peer-disabled:text-bone-dim/40 peer-disabled:line-through",
                        )}
                      >
                        {s.label}
                      </span>
                    </label>
                  ))}
                </div>
                {missingSize && (
                  <p role="alert" className="mt-2.5 text-sm text-red-300">
                    Choisissez une taille pour continuer.
                  </p>
                )}
                {product.personalization && (
                  <p className="mt-3 max-w-md text-sm leading-relaxed text-bone-dim">
                    <strong className="text-bone">Guide des tailles.</strong> Vous aimez le maillot
                    près du corps ? Prenez votre taille habituelle. Vous le préférez plus ample ?
                    Prenez une taille au-dessus.
                  </p>
                )}
              </fieldset>
            )}

            {product.personalization && (
              <fieldset>
                <legend className="mb-3 text-sm font-semibold text-bone">
                  Flocage au dos <span className="font-normal text-bone-dim">(obligatoire : un nom, un numéro ou les deux)</span>
                </legend>
                <div className="grid max-w-md grid-cols-[1fr_6.5rem] gap-3">
                  <div>
                    <label htmlFor="flocage" className="mb-1.5 block text-sm text-bone-dim">
                      Nom
                    </label>
                    <input
                      id="flocage"
                      value={printName}
                      autoComplete="off"
                      placeholder="VOTRE NOM"
                      aria-describedby="flocage-aide"
                      onChange={(e) => {
                        setPrintName(cleanPrintName(e.target.value).slice(0, PRINT_NAME_MAX));
                        setTouched((v) => ({ ...v, name: true }));
                        setMissingPrint(false);
                        if (back >= 0) setPhoto(back);
                      }}
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label htmlFor="numero" className="mb-1.5 block text-sm text-bone-dim">
                      Numéro
                    </label>
                    <input
                      id="numero"
                      value={printNumber}
                      inputMode="numeric"
                      autoComplete="off"
                      placeholder="10"
                      aria-describedby="flocage-aide"
                      onChange={(e) => {
                        setPrintNumber(e.target.value.replace(/\D/g, "").slice(0, 2));
                        setTouched((v) => ({ ...v, number: true }));
                        setMissingPrint(false);
                        if (back >= 0) setPhoto(back);
                      }}
                      className={inputClass}
                    />
                  </div>
                </div>
                {missingPrint && (
                  <p role="alert" className="mt-2.5 text-sm text-red-300">
                    Indiquez un nom ou un numéro à floquer pour continuer.
                  </p>
                )}
                <p id="flocage-aide" className="mt-2 text-sm text-bone-dim">
                  {PRINT_NAME_MAX} lettres et 2 chiffres maximum. Vérifiez bien la taille et le
                  flocage : un maillot floqué n&apos;est ni repris ni échangé, sauf erreur de notre part ou
                  défaut.
                </p>
                {/* Sur téléphone, la photo est trop haut pour être vue pendant la saisie. */}
                {back >= 0 && printed && (
                  <div className="relative mt-4 aspect-[4/5] max-w-md overflow-hidden border border-white/10 bg-ink-600 md:hidden">
                    <PrintedBack
                      preview={printPreviews[images[back]]}
                      {...print}
                      productName={product.name}
                      sizes="100vw"
                    />
                  </div>
                )}
                {back >= 0 && printed && (
                  <p className="mt-2 text-sm text-bone-dim">
                    {(!touched.name || !touched.number) &&
                      "Le texte en transparence est un exemple : il ne sera pas floqué. "}
                    Aperçu indicatif : la police et la position peuvent légèrement varier.
                  </p>
                )}
              </fieldset>
            )}

            <div>
              <p className="mb-2 text-sm font-semibold text-bone">Quantité</p>
              <QuantityStepper
                value={Math.min(quantity, Math.max(1, max))}
                max={Math.max(1, max)}
                onChange={setQuantity}
                label={product.name}
              />
            </div>

            <Button
              size="lg"
              className={cn(squared, "w-full sm:w-auto sm:min-w-72")}
              disabled={phase !== "open" || soldOut}
              onClick={submit}
            >
              {soldOut ? "Épuisé" : "Ajouter au panier"}
            </Button>

            <div role="status">
              {added && (
                <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-l-4 border-forest bg-ink-800 px-4 py-3 text-sm text-bone">
                  <span className="flex items-center gap-2">
                    <Check className="h-4 w-4 shrink-0 text-forest-bright" aria-hidden />
                    {added}
                  </span>
                  <Link href="/boutique/panier" className="font-bold text-gold-bright underline underline-offset-4">
                    Voir le panier
                  </Link>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function Gallery({
  name,
  images,
  index,
  onChange,
  back,
  print,
  printed,
}: {
  name: string;
  images: string[];
  index: number;
  onChange: (index: number) => void;
  back: number;
  print: Print;
  /** Faux tant que rien n'est saisi : la photo d'origine reste affichée. */
  printed: boolean;
}) {
  const live = index === back && printed;
  return (
    <div className="md:sticky md:top-32 md:self-start">
      <div className="relative aspect-[4/5] max-h-[78vh] w-full md:max-h-[calc(100vh-15.5rem)] overflow-hidden border border-white/10 bg-ink-600">
        <Image
          src={images[index]}
          alt={`${name} FC Littoral${images.length > 1 ? `, photo ${index + 1}` : ""}`}
          fill
          priority
          sizes="(max-width: 1024px) 100vw, 640px"
          className={cn("object-contain", live && "invisible")}
        />
        {/* Monté d'avance pour que le dos vierge soit déjà chargé à la première lettre. */}
        {back >= 0 && index === back && (
          <PrintedBack
            preview={printPreviews[images[back]]}
            {...print}
            productName={name}
            sizes="(max-width: 1024px) 100vw, 640px"
            className={live ? undefined : "invisible"}
          />
        )}
      </div>
      {images.length > 1 && (
        <div className="mt-3 flex gap-2.5 overflow-x-auto pb-1">
          {images.map((src, i) => (
            <button
              key={src}
              type="button"
              aria-label={`Voir la photo ${i + 1}`}
              aria-pressed={i === index}
              onClick={() => onChange(i)}
              className={cn(
                "relative h-20 w-16 shrink-0 border bg-ink-600 transition-colors",
                i === index ? "border-gold" : "border-white/15 hover:border-white/40",
              )}
            >
              <Image src={src} alt="" fill sizes="64px" className="object-contain" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
