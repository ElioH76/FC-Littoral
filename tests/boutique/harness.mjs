/**
 * Environnement de test : base Postgres jetable, faux Stripe, faux service
 * d'e-mails et le site lancé en développement. Rien ne sort de cette machine.
 */
import { spawn, execSync } from "node:child_process";
import { createHmac, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import pg from "pg";

const WEBHOOK_SECRET = "whsec_tests_locaux";
export const ADMIN_PASSWORD = "tests-locaux";
const SITE_PORT = 3199;
export const SITE = `http://localhost:${SITE_PORT}`;

const listen = (server) =>
  new Promise((r) => server.listen(0, "127.0.0.1", () => r(server.address().port)));

async function body(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return Buffer.concat(chunks).toString("utf8");
}

/** Faux Stripe : juste ce que le site appelle, avec clés d'idempotence. */
export class FakeStripe {
  sessions = new Map();
  refunds = [];
  calls = [];
  replies = new Map();
  down = false;

  async start() {
    this.server = createServer(async (req, res) => {
      const form = new URLSearchParams(await body(req));
      const url = new URL(req.url, "http://x");
      this.calls.push({ method: req.method, path: url.pathname, form });
      const send = (status, data) => {
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(data));
      };
      if (this.down) return req.socket.destroy();
      const key = req.headers["idempotency-key"];
      if (key && this.replies.has(key)) return send(200, this.replies.get(key));
      try {
        const data = this.route(req.method, url, form);
        if (key) this.replies.set(key, data);
        send(200, data);
      } catch (e) {
        send(400, { error: { type: "invalid_request_error", message: e.message } });
      }
    });
    this.port = await listen(this.server);
  }

  route(method, url, form) {
    const path = url.pathname;
    if (method === "POST" && path === "/v1/checkout/sessions") {
      let total = 0;
      const lines = [];
      for (let i = 0; form.has(`line_items[${i}][quantity]`); i++) {
        const quantity = Number(form.get(`line_items[${i}][quantity]`));
        const unit = Number(form.get(`line_items[${i}][price_data][unit_amount]`));
        lines.push({ quantity, unit, name: form.get(`line_items[${i}][price_data][product_data][name]`) });
        total += quantity * unit;
      }
      const id = `cs_test_${randomUUID().replaceAll("-", "")}`;
      const session = {
        id, object: "checkout.session", status: "open", payment_status: "unpaid", livemode: false,
        url: `http://127.0.0.1:${this.port}/pay/${id}`, amount_total: total, currency: "eur",
        payment_intent: null, lines,
        expires_at: Number(form.get("expires_at")),
        success_url: form.get("success_url"), cancel_url: form.get("cancel_url"),
        metadata: {
          source: form.get("metadata[source]"),
          order_id: form.get("metadata[order_id]"),
          order_number: form.get("metadata[order_number]"),
        },
      };
      this.sessions.set(id, session);
      return session;
    }
    const expire = path.match(/^\/v1\/checkout\/sessions\/([^/]+)\/expire$/);
    if (method === "POST" && expire) {
      const s = this.sessions.get(expire[1]);
      if (s?.status !== "open") throw new Error("Only open sessions can be expired.");
      s.status = "expired";
      return s;
    }
    if (method === "POST" && path === "/v1/refunds") {
      return this.addRefund(form.get("payment_intent"), Number(form.get("amount")), {
        refund_id: form.get("metadata[refund_id]"),
      });
    }
    if (method === "GET" && path === "/v1/refunds") {
      const pi = url.searchParams.get("payment_intent");
      return { object: "list", has_more: false, url: "/v1/refunds", data: this.refunds.filter((r) => r.payment_intent === pi) };
    }
    throw new Error(`Route inconnue : ${method} ${path}`);
  }

  /** Aussi utilisé pour simuler un remboursement fait depuis le tableau de bord. */
  addRefund(payment_intent, amount, metadata = {}) {
    const paid = [...this.sessions.values()].find((s) => s.payment_intent === payment_intent);
    const done = this.refunds.filter((r) => r.payment_intent === payment_intent && r.status !== "failed");
    if (!paid || done.reduce((n, r) => n + r.amount, 0) + amount > paid.amount_total) {
      throw new Error("Refund amount is greater than unrefunded amount on charge.");
    }
    const refund = { id: `re_${randomUUID()}`, object: "refund", amount, payment_intent, status: "succeeded", metadata };
    this.refunds.push(refund);
    return refund;
  }

  /** Le client paie : la session se termine et l'événement correspondant est renvoyé. */
  pay(sessionId) {
    const s = this.sessions.get(sessionId);
    Object.assign(s, { status: "complete", payment_status: "paid", payment_intent: `pi_${randomUUID()}` });
    return event("checkout.session.completed", s);
  }
}

export function event(type, object) {
  return { id: `evt_${randomUUID()}`, object: "event", type, livemode: false, api_version: "2026-12-16.endive", data: { object: { ...object } } };
}

export async function sendWebhook(evt, { secret = WEBHOOK_SECRET } = {}) {
  const payload = JSON.stringify(evt);
  const t = Math.floor(Date.now() / 1000);
  const v1 = createHmac("sha256", secret).update(`${t}.${payload}`).digest("hex");
  const res = await fetch(`${SITE}/api/stripe/webhook`, {
    method: "POST",
    headers: { "stripe-signature": `t=${t},v1=${v1}`, "Content-Type": "application/json" },
    body: payload,
  });
  return res.status;
}

/** Faux Resend : garde les messages reçus. */
export class FakeMail {
  sent = [];
  down = false;
  async start() {
    this.server = createServer(async (req, res) => {
      const data = JSON.parse(await body(req));
      if (!this.down) this.sent.push(data);
      res.writeHead(this.down ? 500 : 200, { "Content-Type": "application/json" });
      res.end("{}");
    });
    this.port = await listen(this.server);
  }
}

async function startDatabase() {
  if (process.env.TEST_DATABASE_URL) return { url: process.env.TEST_DATABASE_URL, env: {}, stop: async () => {} };
  const { PGlite } = await import("@electric-sql/pglite");
  const { PGLiteSocketServer } = await import("@electric-sql/pglite-socket");
  const lite = await PGlite.create();
  const server = new PGLiteSocketServer({ db: lite, port: 0, host: "127.0.0.1", maxConnections: 20 });
  const ready = new Promise((r) => server.addEventListener("listening", (e) => r(e.detail)));
  await server.start();
  const { port } = await ready;
  return {
    url: `postgres://postgres:postgres@127.0.0.1:${port}/postgres?sslmode=disable`,
    // La base embarquée n'a qu'une session : une seule connexion pour le site.
    // Pour éprouver la vraie concurrence, fournir TEST_DATABASE_URL (base VIDE).
    env: { STORE_DB_POOL_MAX: "1" },
    stop: async () => {
      await server.stop();
      await lite.close();
    },
  };
}

let site;
export async function startSite(env) {
  site = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "-p", String(SITE_PORT)], {
    env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1", ADMIN_PASSWORD, BLOB_READ_WRITE_TOKEN: "", ORDER_WEBHOOK_URL: "", ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  site.stdout.on("data", (d) => (log += d));
  site.stderr.on("data", (d) => (log += d));
  if (process.env.TEST_VERBOSE) site.stderr.pipe(process.stderr);
  for (let i = 0; i < 120; i++) {
    if (site.exitCode !== null) throw new Error(`Le site ne démarre pas :\n${log}`);
    if (log.includes("Ready")) return () => log;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Démarrage trop long :\n${log}`);
}

export async function stopSite() {
  if (!site || site.exitCode !== null) return;
  const gone = new Promise((r) => site.once("exit", r));
  if (process.platform === "win32") execSync(`taskkill /pid ${site.pid} /T /F`, { stdio: "ignore" });
  else site.kill();
  await gone;
}

export async function startAll() {
  const stripe = new FakeStripe();
  const mail = new FakeMail();
  await Promise.all([stripe.start(), mail.start()]);
  const database = await startDatabase();
  const env = {
    DATABASE_URL: database.url,
    ...database.env,
    STRIPE_SECRET_KEY: "sk_test_faux",
    STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET,
    STRIPE_MOCK_PORT: String(stripe.port),
    RESEND_API_KEY: "re_faux",
    STORE_EMAIL_FROM: "Boutique <test@example.com>",
    RESEND_MOCK_URL: `http://127.0.0.1:${mail.port}`,
  };
  const log = await startSite(env);
  const pool = new pg.Pool({ connectionString: database.url, max: 2 });
  return {
    stripe,
    mail,
    env,
    log,
    sql: async (text, params) => (await pool.query(text, params)).rows,
    async stop() {
      await stopSite();
      await pool.end();
      await database.stop();
      stripe.server.close();
      mail.server.close();
    },
  };
}

/* --------------------------- Raccourcis des tests --------------------------- */

let cookie = "";
export async function login() {
  const res = await fetch(`${SITE}/api/admin/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password: ADMIN_PASSWORD }),
  });
  cookie = res.headers.get("set-cookie").split(";")[0];
}

export async function admin(action, data = {}, { anonymous = false } = {}) {
  const res = await fetch(`${SITE}/api/admin/boutique/${action}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(anonymous ? {} : { cookie }) },
    body: JSON.stringify(data),
  });
  return { status: res.status, ...(await res.json()) };
}

export const adminGet = (path) => fetch(`${SITE}${path}`, { headers: { cookie } });

export const customer = (n = 1) => ({
  firstName: "Camille",
  lastName: `Test${n}`,
  email: `camille.test${n}@example.com`,
  phone: "06 00 00 00 00",
});

// Flocage obligatoire sur les articles personnalisables : les accessoires n'en ont pas.
export const line = (slug, size, quantity = 1, printName = "", printNumber = /bonnet|echarpe/.test(slug) ? "" : "9") => ({
  slug, size, quantity, printName, printNumber,
});

export async function checkout({ items, total, who = customer(), key = randomUUID(), asAdmin = false, ...rest }) {
  const res = await fetch(`${SITE}/api/boutique/checkout`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(asAdmin && { cookie }) },
    body: JSON.stringify({
      idempotencyKey: key,
      expectedTotalCents: total,
      items,
      customer: who,
      deliveryMode: "pickup",
      address: null,
      acceptTerms: true,
      ...rest,
    }),
  });
  const data = await res.json();
  return { status: res.status, ...data, session: data.url?.split("/pay/")[1] };
}
