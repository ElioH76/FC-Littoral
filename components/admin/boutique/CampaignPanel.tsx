"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";

import { ErrorText, Labeled, field, useAdminAction } from "@/components/admin/boutique/client";
import { Button } from "@/components/ui/button";
import type { CampaignProgress } from "@/lib/store/campaign";
import { formatCents } from "@/lib/store/format";

const WORD = "REMBOURSER";

/** Annule la précommande : rembourse toutes les commandes, lot après lot. */
export function CancelCampaign({
  count,
  cents,
  shortage,
}: {
  count: number;
  cents: number;
  /** Minimum de vente non atteint : motif proposé par défaut. */
  shortage: boolean;
}) {
  const { run, busy, error } = useAdminAction();
  const [open, setOpen] = useState(false);
  const [word, setWord] = useState("");
  const [cause, setCause] = useState<"ventes" | "autre">(shortage ? "ventes" : "autre");
  const [running, setRunning] = useState(false);
  const [done, setDone] = useState(0);
  const [failed, setFailed] = useState<CampaignProgress["failed"]>([]);
  const [finished, setFinished] = useState(false);

  async function start() {
    setRunning(true);
    setFinished(false);
    setDone(0);
    setFailed([]);
    let total = 0;
    let errors: CampaignProgress["failed"] = [];
    for (;;) {
      const r = await run<CampaignProgress>("cancel-campaign", {
        confirm: word.trim(),
        cause,
        skip: errors.map((f) => f.id),
      });
      if (!r) break;
      total += r.refunded;
      errors = [...errors, ...r.failed];
      setDone(total);
      setFailed(errors);
      if (r.stopped || r.remaining === 0 || r.refunded + r.failed.length === 0) {
        setFinished(true);
        break;
      }
    }
    setRunning(false);
    setWord("");
  }

  return (
    <div className="space-y-4">
      {!open && count > 0 && (
        <Button variant="outline" size="sm" className="rounded-md" onClick={() => setOpen(true)}>
          Rembourser toutes les commandes
        </Button>
      )}
      {open && count > 0 && (
        <div className="max-w-xl space-y-4 border border-red-400/50 p-4 sm:p-5">
          <p className="text-sm leading-relaxed text-bone">
            <strong>
              {count} commande{count > 1 ? "s" : ""}, {formatCents(cents)}
            </strong>{" "}
            seront remboursés sur les cartes des clients, qui recevront un e-mail. Cette opération est
            définitive. Les commandes déjà expédiées ou remises ne sont pas concernées.
          </p>
          <Labeled label="Raison donnée aux clients">
            <select className={field} value={cause} disabled={running} onChange={(e) => setCause(e.target.value as typeof cause)}>
              <option value="ventes">Pas assez de ventes</option>
              <option value="autre">Fabrication impossible</option>
            </select>
          </Labeled>
          <Labeled label={`Tape ${WORD} pour confirmer`}>
            <input className={field} value={word} autoComplete="off" disabled={running} onChange={(e) => setWord(e.target.value)} />
          </Labeled>
          <div className="flex flex-wrap gap-3">
            <Button size="sm" className="rounded-md" disabled={running || busy || word.trim() !== WORD} onClick={start}>
              {running && <Loader2 className="animate-spin" />}
              {running ? "Remboursement en cours…" : `Rembourser ${formatCents(cents)}`}
            </Button>
            <Button size="sm" variant="outline" className="rounded-md" disabled={running} onClick={() => setOpen(false)}>
              Annuler
            </Button>
          </div>
          {running && <p className="text-sm text-bone-dim">Garde cette page ouverte jusqu&apos;à la fin.</p>}
        </div>
      )}
      <div role="status">
        {(done > 0 || finished) && (
          <p className="text-sm font-semibold text-bone">
            {done} commande{done > 1 ? "s" : ""} remboursée{done > 1 ? "s" : ""}
            {failed.length > 0 && `, ${failed.length} en échec`}.
          </p>
        )}
      </div>
      {failed.length > 0 && (
        <ul className="space-y-1 text-sm text-red-200">
          {failed.map((f) => <li key={f.id}>{f.number} : {f.error}</li>)}
        </ul>
      )}
      <ErrorText>{error}</ErrorText>
    </div>
  );
}
