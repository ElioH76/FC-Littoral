"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Loader2, LogOut } from "lucide-react";

import { AdminTabs } from "@/components/admin/AdminTabs";
import { Login } from "@/components/admin/Login";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Champs de saisie de l'admin boutique. */
export const field =
  "h-11 w-full rounded-md border border-white/20 bg-ink px-3 text-sm text-bone focus:border-gold focus:outline-none";
export const area = cn(field, "h-auto py-2.5 leading-relaxed");

/** Appelle une action admin ; rafraîchit la page en cas de succès. `null` = échec. */
export function useAdminAction() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(
    async <T extends object = object>(action: string, body: unknown): Promise<T | null> => {
      setBusy(true);
      setError(null);
      try {
        const res = await fetch(`/api/admin/boutique/${action}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        const data = (await res.json().catch(() => null)) as (T & { ok: boolean; error?: string }) | null;
        if (!res.ok || !data?.ok) {
          setError(data?.error ?? "L'action a échoué. Réessaie.");
          if (res.status === 502) router.refresh();
          return null;
        }
        router.refresh();
        return data;
      } catch {
        setError("Connexion interrompue. Vérifie le résultat avant de réessayer.");
        return null;
      } finally {
        setBusy(false);
      }
    },
    [router],
  );
  return { run, busy, error, setError };
}

export function ErrorText({ children }: { children: React.ReactNode }) {
  if (!children) return null;
  return (
    <p role="alert" className="border-l-4 border-red-400 bg-ink px-3.5 py-2.5 text-sm text-red-200">
      {children}
    </p>
  );
}

export function Labeled({
  label,
  hint,
  children,
  className,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <label className={cn("block min-w-0", className)}>
      <span className="mb-1.5 block text-sm font-semibold text-bone">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-bone-dim">{hint}</span>}
    </label>
  );
}

export function LoginGate() {
  const router = useRouter();
  return <Login onSuccess={() => router.refresh()} />;
}

/** Première mise en route en ligne : crée les tables et copie le catalogue. */
export function InitPanel() {
  const { run, busy, error } = useAdminAction();
  return (
    <div className="max-w-xl space-y-4 border border-white/10 bg-ink-800 p-6">
      <h2 className="text-lg font-extrabold text-bone">Initialiser la boutique</h2>
      <p className="text-sm text-bone-dim">
        La base de données est connectée mais vide. Cette action crée les tables et y copie le
        catalogue actuel. Aucune commande n&apos;est créée.
      </p>
      <ErrorText>{error}</ErrorText>
      <Button className="rounded-md" disabled={busy} onClick={() => run("init", {})}>
        {busy && <Loader2 className="animate-spin" />}
        Initialiser
      </Button>
    </div>
  );
}

const sections = [
  { href: "/admin/boutique", label: "Tableau de bord" },
  { href: "/admin/boutique/commandes", label: "Commandes" },
  { href: "/admin/boutique/produits", label: "Produits" },
  { href: "/admin/boutique/commissions", label: "Commissions" },
  { href: "/admin/boutique/parametres", label: "Paramètres" },
];

export function AdminNav() {
  const pathname = usePathname();
  const router = useRouter();
  async function logout() {
    await fetch("/api/admin/logout", { method: "POST" });
    router.refresh();
  }
  return (
    <>
      <div className="mb-6 flex items-start justify-between gap-4">
        <div className="-mx-1 overflow-x-auto px-1 pb-1 [&_a]:whitespace-nowrap">
          <AdminTabs />
        </div>
        <Button variant="outline" size="sm" onClick={logout} aria-label="Déconnexion" className="shrink-0">
          <LogOut className="h-4 w-4" />
          <span className="hidden sm:inline">Déconnexion</span>
        </Button>
      </div>
      <nav
        aria-label="Sections de la boutique"
        className="mb-8 flex gap-x-6 overflow-x-auto overflow-y-hidden border-b border-white/10"
      >
        {sections.map((s) => {
          const active =
            s.href === "/admin/boutique" ? pathname === s.href : pathname.startsWith(s.href);
          return (
            <Link
              key={s.href}
              href={s.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "-mb-px whitespace-nowrap border-b-2 py-3 text-sm font-bold transition-colors",
                active
                  ? "border-gold text-gold-bright"
                  : "border-transparent text-bone-dim hover:text-bone",
              )}
            >
              {s.label}
            </Link>
          );
        })}
      </nav>
    </>
  );
}

/** Ouverture / fermeture manuelle depuis le tableau de bord. */
export function StateControl({ override }: { override: "auto" | "open" | "closed" }) {
  const { run, busy, error } = useAdminAction();
  const options = [
    { value: "auto", label: "Suivre les dates" },
    { value: "open", label: "Forcer l'ouverture" },
    { value: "closed", label: "Fermer maintenant" },
  ] as const;
  return (
    <div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="État de la boutique">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            disabled={busy}
            aria-pressed={override === o.value}
            onClick={() => {
              if (o.value === override) return;
              const warning =
                o.value === "closed"
                  ? "Fermer la boutique ? Plus aucune commande ne sera acceptée."
                  : o.value === "open"
                    ? "Forcer l'ouverture ? La boutique ne se fermera plus toute seule à la date limite."
                    : null;
              if (!warning || confirm(warning)) run("set-state", { override: o.value });
            }}
            className={cn(
              "h-11 rounded-md border px-4 text-sm font-bold transition-colors disabled:opacity-50",
              override === o.value
                ? "border-gold bg-gold text-ink"
                : "border-white/20 text-bone hover:border-gold",
            )}
          >
            {o.label}
          </button>
        ))}
      </div>
      <div className="mt-3">
        <ErrorText>{error}</ErrorText>
      </div>
    </div>
  );
}
