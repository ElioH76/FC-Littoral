import "server-only";

import { AdminNav, InitPanel, LoginGate } from "@/components/admin/boutique/client";
import { isAuthenticated } from "@/lib/admin";
import { addNewShirts, initStore, readSettings } from "@/lib/store/catalog";
import { db, isMissingTable, storeConfigured } from "@/lib/store/db";
import type { StoreSettings } from "@/lib/store/types";

/**
 * Enveloppe de chaque page admin de la boutique. La session est vérifiée ICI,
 * côté serveur, avant toute lecture : `children` n'est appelé qu'ensuite.
 */
export async function AdminPage({
  title,
  actions,
  children,
}: {
  title: string;
  actions?: React.ReactNode;
  children: (settings: StoreSettings) => Promise<React.ReactNode>;
}) {
  if (!isAuthenticated()) return <LoginGate />;

  let content: React.ReactNode;
  if (!storeConfigured()) {
    content = (
      <Notice>
        La boutique de précommande n&apos;est pas activée : la variable <code>DATABASE_URL</code> est
        absente. L&apos;ancienne boutique reste affichée. Voir docs/PRECOMMANDE.md.
      </Notice>
    );
  } else {
    const settings = await loadSettings();
    content =
      settings === "error" ? (
        <Notice>La base de données ne répond pas. Réessaie dans un instant.</Notice>
      ) : settings === null ? (
        <InitPanel />
      ) : (
        await children(settings)
      );
  }

  return (
    <div className="container py-10 md:py-14">
      <AdminNav />
      <div className="mb-8 flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-3xl font-black text-bone md:text-4xl">{title}</h1>
        {actions}
      </div>
      {content}
    </div>
  );
}

async function loadSettings(): Promise<StoreSettings | null | "error"> {
  try {
    const base = await db();
    let settings = await readSettings(base);
    if (!settings && process.env.NODE_ENV !== "production") {
      await initStore();
      settings = await readSettings(base);
    }
    if (settings) await addNewShirts();
    return settings;
  } catch (e) {
    if (isMissingTable(e)) return null;
    console.error("[boutique] admin, base injoignable:", e);
    return "error";
  }
}

function Notice({ children }: { children: React.ReactNode }) {
  return (
    <p className="max-w-2xl border-l-4 border-gold bg-ink-800 px-5 py-4 text-sm leading-relaxed text-bone">
      {children}
    </p>
  );
}

export function Metric({
  label,
  value,
  strong,
}: {
  label: string;
  value: string;
  strong?: boolean;
}) {
  return (
    <div className="bg-ink p-4 sm:p-5">
      <dt className="text-sm text-bone-dim">{label}</dt>
      <dd
        className={`mt-1 font-display text-2xl tabular-nums sm:text-3xl ${strong ? "text-gold-bright" : "text-bone"}`}
      >
        {value}
      </dd>
    </div>
  );
}

/** Grille d'indicateurs séparés par des filets. */
export function Metrics({ children }: { children: React.ReactNode }) {
  return (
    <dl className="grid grid-cols-2 gap-px border border-white/10 bg-white/10 lg:grid-cols-4">
      {children}
    </dl>
  );
}

const TONES = {
  good: "bg-forest text-white",
  wait: "bg-gold/20 text-gold-bright",
  bad: "bg-red-500/20 text-red-200",
  idle: "bg-white/10 text-bone-dim",
};

export function Pill({ tone, children }: { tone: keyof typeof TONES; children: React.ReactNode }) {
  return (
    <span className={`inline-block whitespace-nowrap rounded px-2 py-0.5 text-xs font-bold ${TONES[tone]}`}>
      {children}
    </span>
  );
}
