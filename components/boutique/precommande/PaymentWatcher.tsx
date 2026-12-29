"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

import { useCart } from "@/components/boutique/precommande/cart";
import { squared } from "@/components/boutique/precommande/ui";
import { Button } from "@/components/ui/button";

const DELAYS = [1500, 2500, 4000, 6000, 8000, 10_000];

/**
 * Attend la confirmation du webhook. Quelques vérifications espacées seulement,
 * puis un bouton : la page ne consomme pas de fonction en boucle.
 */
export function PaymentWatcher({ token }: { token: string }) {
  const router = useRouter();
  const [round, setRound] = useState(0);
  const [waiting, setWaiting] = useState(true);

  const check = useCallback(async () => {
    const res = await fetch(`/api/boutique/commande/${token}`, { cache: "no-store" });
    const data = (await res.json()) as { status?: string };
    return data.status !== undefined && data.status !== "pending";
  }, [token]);

  useEffect(() => {
    let stopped = false;
    (async () => {
      for (const delay of DELAYS) {
        await new Promise((r) => setTimeout(r, delay));
        if (stopped) return;
        if (await check().catch(() => false)) {
          if (!stopped) router.refresh();
          return;
        }
      }
      if (!stopped) setWaiting(false);
    })();
    return () => {
      stopped = true;
    };
  }, [check, router, round]);

  if (waiting) {
    return (
      <p role="status" className="flex items-center gap-3 text-bone">
        <Loader2 className="h-5 w-5 animate-spin text-gold" aria-hidden />
        Vérification du paiement en cours…
      </p>
    );
  }
  return (
    <div role="status">
      <p className="text-bone-dim">
        La confirmation prend plus de temps que prévu. Ne payez pas une seconde fois : cette page et
        votre e-mail seront mis à jour dès que Stripe aura répondu.
      </p>
      <Button
        className={`${squared} mt-5`}
        onClick={() => {
          setWaiting(true);
          setRound((r) => r + 1);
        }}
      >
        Vérifier à nouveau
      </Button>
    </div>
  );
}

/** Vide le panier une fois le paiement confirmé par le serveur. */
export function ClearCart({ orderToken }: { orderToken: string }) {
  const { ready, clear } = useCart();
  useEffect(() => {
    if (!ready) return;
    try {
      // Rouvrir ce lien plus tard ne doit pas vider un nouveau panier.
      const last = JSON.parse(sessionStorage.getItem("fcl-paiement") ?? "null") as {
        token?: string;
      } | null;
      if (last?.token !== orderToken) return;
      sessionStorage.removeItem("fcl-paiement");
      clear();
    } catch {
      clear();
    }
    // `clear` change à chaque modification du panier : une seule exécution suffit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, orderToken]);
  return null;
}
