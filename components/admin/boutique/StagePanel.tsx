"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";

import { ErrorText, useAdminAction } from "@/components/admin/boutique/client";
import { Button } from "@/components/ui/button";
import type { DeliveryReport } from "@/lib/store/emails";
import { STAGES, type Stage } from "@/lib/store/types";

const TEXT: Record<Stage, { title: string; help: string; button: string }> = {
  production: {
    title: "1. En production",
    help: "Quand la commande est passée au fournisseur.",
    button: "Lancer la production",
  },
  expedition: {
    title: "2. Expédiée",
    help: "Quand le fournisseur a envoyé les maillots.",
    button: "Marquer expédiées",
  },
  retrait: {
    title: "3. À récupérer au stade",
    help: "Quand les maillots sont arrivés et prêts à être remis.",
    button: "Prévenir du retrait",
  },
};
const orders = (n: number) => `${n} commande${n > 1 ? "s" : ""}`;

/** Envoie les e-mails lot après lot, jusqu'au dernier. */
function useSender() {
  const { run, busy, error } = useAdminAction();
  const [message, setMessage] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  async function send(retry: boolean, before = "") {
    let sent = 0;
    let simulated = 0;
    let failed = 0;
    let last: string | null = null;
    let first = true;
    for (;;) {
      const r = await run<DeliveryReport>("send-emails", { retry: retry && first });
      if (!r) return;
      first = false;
      sent += r.sent;
      simulated += r.simulated;
      failed += r.failed;
      last = r.error ?? last;
      if (r.remaining === 0 || r.sent + r.simulated + r.failed === 0) break;
    }
    const parts = [
      sent > 0 && `${sent} e-mail${sent > 1 ? "s" : ""} envoyé${sent > 1 ? "s" : ""}`,
      simulated > 0 && `${simulated} simulé${simulated > 1 ? "s" : ""} (envoi non configuré)`,
      failed > 0 && `${failed} en échec`,
    ].filter(Boolean);
    setMessage(`${before}${parts.join(", ") || "aucun e-mail à envoyer"}.`);
    setFailure(last);
  }
  return { run, send, busy, error, message, setMessage, failure, setFailure };
}

function Result({ message, failure, error }: { message: string | null; failure: string | null; error: string | null }) {
  return (
    <div role="status" className="space-y-3">
      {message && <p className="text-sm font-semibold text-bone">{message}</p>}
      <ErrorText>{error ?? failure}</ErrorText>
    </div>
  );
}

/** Fait avancer toutes les commandes d'une étape et prévient les clients. */
export function StagePanel({
  counts,
  closed,
  missing,
}: {
  counts: Record<Stage, number>;
  closed: boolean;
  missing: number;
}) {
  const s = useSender();
  const [active, setActive] = useState<Stage | null>(null);

  async function go(stage: Stage) {
    const n = counts[stage];
    const warning =
      stage === "production" && missing > 0
        ? `Attention : il manque encore ${missing} maillot${missing > 1 ? "s" : ""} pour atteindre le minimum.\n\n`
        : "";
    if (!confirm(`${warning}${TEXT[stage].button} : ${orders(n)}. Chaque client reçoit un e-mail. Continuer ?`)) return;
    setActive(stage);
    s.setMessage(null);
    s.setFailure(null);
    const r = await s.run<{ moved: number }>("advance-orders", { stage });
    if (r) await s.send(false, `${orders(r.moved)} mise${r.moved > 1 ? "s" : ""} à jour, `);
    setActive(null);
  }

  return (
    <div className="space-y-4">
      <ol className="divide-y divide-white/10 border-y border-white/10">
        {STAGES.map((stage) => {
          const blocked = stage === "production" && !closed;
          return (
            <li key={stage} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 py-4">
              <div className="min-w-0">
                <p className="font-bold text-bone">{TEXT[stage].title}</p>
                <p className="text-sm text-bone-dim">
                  {TEXT[stage].help} {blocked ? "Possible après la fermeture." : `${orders(counts[stage])} à prévenir.`}
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                className="rounded-md"
                disabled={blocked || counts[stage] === 0 || active !== null || s.busy}
                onClick={() => go(stage)}
              >
                {active === stage && <Loader2 className="animate-spin" />}
                {TEXT[stage].button}
              </Button>
            </li>
          );
        })}
      </ol>
      {active && <p className="text-sm text-bone-dim">Envoi en cours : garde cette page ouverte.</p>}
      <Result {...s} />
    </div>
  );
}

/** Rattrapage : e-mails restés en attente ou refusés par le service d'envoi. */
export function UnsentEmails({ count }: { count: number }) {
  const s = useSender();
  if (count === 0 && !s.message && !s.error) return null;
  return (
    <div className="mt-6 space-y-3 border-l-4 border-gold bg-ink-800 px-5 py-4">
      {count > 0 && (
        <>
          <p className="text-sm text-bone">
            {count} e-mail{count > 1 ? "s" : ""} non envoyé{count > 1 ? "s" : ""}.
          </p>
          <Button variant="outline" size="sm" className="rounded-md" disabled={s.busy} onClick={() => s.send(true)}>
            {s.busy && <Loader2 className="animate-spin" />}
            Envoyer à nouveau
          </Button>
        </>
      )}
      <Result {...s} />
    </div>
  );
}
