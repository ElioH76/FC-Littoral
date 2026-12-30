import "server-only";

import { SCHEMA_SQL } from "@/lib/store/schema";
import { IS_PUBLIC_SITE, STORE_MODE } from "@/lib/store/stripe";

/**
 * Accès Postgres de la boutique.
 * - `DATABASE_URL` défini (Neon en ligne) → driver `pg`.
 * - sinon, en développement uniquement → PGlite, un Postgres embarqué dont les
 *   données vivent dans `.data/boutique` (aucune installation).
 */

export type Row = Record<string, any>;

export interface Queryable {
  query<T extends Row = Row>(text: string, params?: unknown[]): Promise<T[]>;
}

interface Database extends Queryable {
  exec(sql: string): Promise<void>;
  tx<T>(fn: (tx: Queryable) => Promise<T>): Promise<T>;
}

/**
 * La nouvelle boutique est-elle montrée aux visiteurs ? Sinon le site garde
 * l'ancienne (commande sans paiement, Google Sheet). Sur le site public, elle
 * n'apparaît qu'avec les paiements réels : personne ne doit pouvoir y passer
 * une fausse commande avec une carte de test.
 */
export function storeEnabled(): boolean {
  return storeConfigured() && (!IS_PUBLIC_SITE || STORE_MODE === "live");
}

/** Base disponible : l'admin peut tout préparer avant l'ouverture au public. */
export function storeConfigured(): boolean {
  if (process.env.STORE_DISABLED === "1") return false;
  return Boolean(process.env.DATABASE_URL) || process.env.NODE_ENV !== "production";
}

const globalStore = globalThis as unknown as { __fclDb?: Promise<Database> };

export function db(): Promise<Database> {
  if (!globalStore.__fclDb) {
    globalStore.__fclDb = connect().catch((e) => {
      globalStore.__fclDb = undefined; // retente à la prochaine requête
      throw e;
    });
  }
  return globalStore.__fclDb;
}

async function connect(): Promise<Database> {
  if (process.env.DATABASE_URL) return connectPg(process.env.DATABASE_URL);
  if (process.env.NODE_ENV !== "production") return connectLocal();
  throw new Error("DATABASE_URL manquant");
}

async function connectPg(connectionString: string): Promise<Database> {
  const { Pool } = await import("pg");
  // Peu de connexions et vite rendues : adapté aux fonctions serverless.
  const max = Number(process.env.STORE_DB_POOL_MAX) || 3;
  const pool = new Pool({ connectionString, max, idleTimeoutMillis: 5_000 });
  pool.on("error", (e) => console.error("[boutique] connexion Postgres perdue:", e.message));
  return {
    query: async <T extends Row>(text: string, params: unknown[] = []) =>
      (await pool.query(text, params)).rows as T[],
    exec: async (sql) => {
      await pool.query(sql);
    },
    async tx(fn) {
      const client = await pool.connect();
      let broken = false;
      try {
        await client.query("BEGIN");
        const result = await fn({
          query: async <T extends Row>(text: string, params: unknown[] = []) =>
            (await client.query(text, params)).rows as T[],
        });
        await client.query("COMMIT");
        return result;
      } catch (e) {
        await client.query("ROLLBACK").catch(() => {
          broken = true;
        });
        throw e;
      } finally {
        client.release(broken);
      }
    },
  };
}

async function connectLocal(): Promise<Database> {
  if (process.env.NODE_ENV === "production") throw new Error("Base locale interdite en production");
  const [{ PGlite }, { mkdirSync }] = await Promise.all([
    import("@electric-sql/pglite"),
    import("node:fs"),
  ]);
  const dir = process.env.STORE_LOCAL_DB_DIR || ".data/boutique";
  mkdirSync(dir, { recursive: true });
  const lite = await PGlite.create(dir);
  await lite.exec(SCHEMA_SQL);
  return {
    query: async <T extends Row>(text: string, params: unknown[] = []) =>
      (await lite.query<T>(text, params)).rows,
    exec: async (sql) => {
      await lite.exec(sql);
    },
    tx: (fn) =>
      lite.transaction((t) =>
        fn({
          query: async <T extends Row>(text: string, params: unknown[] = []) =>
            (await t.query<T>(text, params)).rows,
        }),
      ) as ReturnType<typeof fn>,
  };
}

/** Trace une opération (qui, quoi, sur quelle commande). */
export async function audit(
  q: Queryable,
  actor: "admin" | "client" | "stripe" | "systeme",
  action: string,
  detail: Row = {},
  orderId: string | null = null,
): Promise<void> {
  await q.query("INSERT INTO audit_log (actor, action, order_id, detail) VALUES ($1, $2, $3, $4)", [
    actor,
    action,
    orderId,
    JSON.stringify(detail),
  ]);
}

/** Table absente = base pas encore initialisée. */
export function isMissingTable(e: unknown): boolean {
  return (e as { code?: string })?.code === "42P01";
}
export function isUniqueViolation(e: unknown): boolean {
  return (e as { code?: string })?.code === "23505";
}
