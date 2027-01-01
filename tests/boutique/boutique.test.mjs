/**
 * Scénarios de la boutique (cahier des charges §13), joués contre le vrai site.
 * Lancer : npm run test:boutique (serveur de développement arrêté).
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { strFromU8, unzipSync } from "fflate";

import {
  ADMIN_PASSWORD, SITE, admin, adminGet, checkout, customer, event, line, login, sendWebhook, startAll, startSite, stopSite,
} from "./harness.mjs";

let t;
const order = async (token) => (await t.sql("SELECT * FROM orders WHERE token = $1", [token]))[0];
const items = (id) => t.sql("SELECT * FROM order_items WHERE order_id = $1 ORDER BY unit_price_cents DESC, size", [id]);
const commission = async (id) =>
  (await t.sql("SELECT COALESCE(SUM(amount_cents),0)::int AS n FROM club_commissions WHERE order_id = $1", [id]))[0].n;
const settings = async (patch) => {
  const [{ data }] = await t.sql("SELECT data FROM store_settings");
  const r = await admin("save-settings", { ...data, ...patch });
  assert.equal(r.ok, true, r.error);
};
async function buy(opts) {
  const c = await checkout(opts);
  assert.equal(c.status, 200, c.error);
  const evt = t.stripe.pay(c.session);
  assert.equal(await sendWebhook(evt), 200);
  return { ...c, evt, order: await order(c.token) };
}

before(async () => {
  t = await startAll();
  await login();
  const r = await admin("init");
  assert.equal(r.ok, true, r.error);
  // Seuls les maillots de la saison sont en vente au départ.
  const seeded = await t.sql("SELECT slug, commission_cents, personalization FROM products ORDER BY sort");
  assert.deepEqual(seeded, [
    "maillot-domicile-2026-2027", "maillot-exterieur-2026-2027",
    "maillot-gardien-domicile-2026-2027", "maillot-gardien-exterieur-2026-2027",
  ].map((slug) => ({
    slug, commission_cents: 500, personalization: true,
  })));
  // Articles supplémentaires, propres aux tests (panier varié, autres commissions).
  const sizes = ["S", "M", "L", "XL"].map((label) => ({ label, maxQuantity: null }));
  const extra = (slug, category, priceCents, commissionCents, more = {}) => ({
    id: null, name: slug, slug, reference: `FCL-${slug.toUpperCase()}`, description: "", category,
    priceCents, commissionCents, images: [], personalization: true, maxQuantity: null, active: true, sort: 50, sizes, ...more,
  });
  for (const p of [
    extra("maillot-gardien", "Maillots", 4500, 500),
    extra("polo", "Textile", 2500, null),
    extra("bonnet", "Accessoires", 1500, null, { personalization: false, sizes: [] }),
  ]) {
    const saved = await admin("save-product", p);
    assert.equal(saved.ok, true, saved.error);
  }
  // Dates de vente réelles neutralisées : les tests passent quel que soit le jour.
  await settings({ notificationEmail: "admin@example.com", opensAt: null, closesAt: "2099-01-01T00:00:00.000Z" });
  // Base créée avant l'étape « à retirer au stade » : elle doit se mettre à niveau seule.
  await t.sql("ALTER TABLE orders DROP CONSTRAINT orders_delivery_status_check");
  await t.sql(`ALTER TABLE orders ADD CONSTRAINT orders_delivery_status_check
    CHECK (delivery_status IN ('en_attente', 'expediee', 'terminee'))`);
}, { timeout: 90_000 });
after(() => t?.stop());

test("1. maillot payé : commande confirmée uniquement par le webhook, commission 5 €", async () => {
  const c = await checkout({ items: [line("maillot-domicile-2026-2027", "M")], total: 4500 });
  assert.equal(c.status, 200, c.error);
  const before = await order(c.token);
  assert.equal(before.payment_status, "pending");
  assert.match(before.number, /^FCL-\d+$/);
  // La page de retour, seule, ne valide rien.
  const page = await (await fetch(`${SITE}/boutique/confirmation?commande=${c.token}`)).text();
  assert.match(page, /Paiement en attente/);
  assert.equal((await order(c.token)).payment_status, "pending");

  assert.equal(await sendWebhook(t.stripe.pay(c.session)), 200);
  const paid = await order(c.token);
  assert.equal(paid.payment_status, "paid");
  assert.equal(await commission(paid.id), 500);
  const done = await (await fetch(`${SITE}/boutique/confirmation?commande=${c.token}`)).text();
  assert.match(done, /Paiement réussi/);
  assert.ok(done.includes(paid.number));
});

test("2. paiement refusé : rien n'est encaissé, le client peut réessayer", async () => {
  const c = await checkout({ items: [line("polo", "L")], total: 2500, who: customer(2) });
  const s = t.stripe.sessions.get(c.session);
  // Une session « terminée » mais non payée ne doit pas valider la commande.
  assert.equal(await sendWebhook(event("checkout.session.completed", { ...s, payment_status: "unpaid" })), 200);
  assert.equal((await order(c.token)).payment_status, "pending");
  assert.equal(await sendWebhook(t.stripe.pay(c.session)), 200); // seconde carte acceptée
  assert.equal((await order(c.token)).payment_status, "paid");
});

test("3. paiement annulé puis expiré : aucune vente, panier modifiable", async () => {
  const c = await checkout({ items: [line("polo", "M")], total: 2500, who: customer(3) });
  const page = await (await fetch(`${SITE}/boutique/annulation?commande=${c.token}`)).text();
  assert.match(page, /Paiement annulé/);
  assert.match(page, /Reprendre le paiement/);
  // Panier modifié : l'ancienne page de paiement est fermée avant d'en ouvrir une autre.
  const c2 = await checkout({ items: [line("polo", "S")], total: 2500, who: customer(3), replaces: c.token });
  assert.equal((await order(c.token)).payment_status, "cancelled");
  assert.equal(t.stripe.sessions.get(c.session).status, "expired");
  const s2 = t.stripe.sessions.get(c2.session);
  assert.equal(await sendWebhook(event("checkout.session.expired", { ...s2, status: "expired" })), 200);
  assert.equal((await order(c2.token)).payment_status, "expired");
});

test("4 et 5. plusieurs produits et plusieurs tailles d'un même produit", async () => {
  const b = await buy({
    who: customer(4),
    items: [
      line("maillot-domicile-2026-2027", "M", 2),
      line("maillot-domicile-2026-2027", "XL", 1, "Hardouin", "07"),
      line("maillot-domicile-2026-2027", "M", 1), // même ligne : fusionnée
      line("bonnet", "Taille unique", 1),
    ],
    total: 4 * 4500 + 1500,
  });
  const rows = await items(b.order.id);
  assert.equal(rows.length, 3);
  assert.equal(rows.find((r) => r.size === "M").quantity, 3);
  const print = rows.find((r) => r.size === "XL");
  assert.equal(print.print_name, "HARDOUIN");
  assert.equal(print.print_number, "07"); // le zéro est conservé
  assert.equal(b.order.total_cents, 19500);
  assert.equal(await commission(b.order.id), 4 * 500); // bonnet : commission à définir = 0 €
  assert.equal(t.stripe.sessions.get(b.session).amount_total, 19500);
});

test("6. webhook reçu plusieurs fois, même en parallèle : un seul effet", async () => {
  const c = await checkout({ items: [line("maillot-gardien", "L")], total: 4500, who: customer(6) });
  const evt = t.stripe.pay(c.session);
  const codes = await Promise.all([1, 2, 3, 4].map(() => sendWebhook(evt)));
  assert.deepEqual(codes, [200, 200, 200, 200]);
  assert.equal(await sendWebhook({ ...evt, id: `evt_${randomUUID()}` }), 200); // autre identifiant
  const o = await order(c.token);
  assert.equal(await commission(o.id), 500);
  assert.equal((await t.sql("SELECT * FROM payments WHERE order_id = $1", [o.id])).length, 1);
  assert.equal(t.mail.sent.filter((m) => m.to[0] === o.email).length, 1);
});

test("6 bis. double clic : une seule commande et une seule page de paiement", async () => {
  const same = { items: [line("polo", "M")], total: 2500, who: customer(61), key: randomUUID() };
  const results = await Promise.all([checkout(same), checkout(same), checkout(same)]);
  assert.deepEqual(results.map((r) => r.status), [200, 200, 200]);
  assert.equal(new Set(results.map((r) => r.url)).size, 1);
  const n = await t.sql("SELECT 1 FROM orders WHERE email = $1", [same.who.email]);
  assert.equal(n.length, 1);
  // Même clé, contenu différent : refusé.
  assert.equal((await checkout({ ...same, items: [line("polo", "L")] })).status, 409);
  // Après paiement, renvoyer la commande mène à la confirmation, pas à un second paiement.
  await sendWebhook(t.stripe.pay(results[0].session));
  assert.match((await checkout(same)).url, /\/boutique\/confirmation/);
});

test("7. remboursement total : commission annulée", async () => {
  const b = await buy({ items: [line("maillot-domicile-2026-2027", "S", 2)], total: 9000, who: customer(7) });
  assert.equal(await commission(b.order.id), 1000);
  const body = { orderId: b.order.id, requestId: randomUUID(), full: true, items: [], extraCents: 0, reason: "test" };
  const [r1, r2] = await Promise.all([admin("refund", body), admin("refund", body)]); // double clic
  assert.ok(r1.ok && r2.ok, `${r1.error} ${r2.error}`);
  const o = await order(b.token);
  assert.equal(o.payment_status, "refunded");
  assert.equal(o.refunded_cents, 9000);
  assert.equal(await commission(o.id), 0);
  assert.equal(t.stripe.refunds.filter((r) => r.payment_intent === t.stripe.sessions.get(b.session).payment_intent).length, 1);
  // Le webhook arrive ensuite : rien ne change.
  const pi = t.stripe.sessions.get(b.session).payment_intent;
  assert.equal(await sendWebhook(event("charge.refunded", { id: "ch_1", object: "charge", payment_intent: pi })), 200);
  assert.equal(await commission(o.id), 0);
  assert.equal((await t.sql("SELECT 1 FROM refunds WHERE order_id = $1", [o.id])).length, 1);
});

test("8. remboursement partiel : par article, montant libre et depuis Stripe", async () => {
  const b = await buy({ items: [line("maillot-domicile-2026-2027", "L", 3)], total: 13500, who: customer(8) });
  const [item] = await items(b.order.id);
  const ask = (patch) => admin("refund", {
    orderId: b.order.id, requestId: randomUUID(), full: false, items: [], extraCents: 0, reason: "", ...patch,
  });
  assert.equal((await ask({ items: [{ id: item.id, quantity: 1 }] })).ok, true);
  let o = await order(b.token);
  assert.equal(o.payment_status, "partially_refunded");
  assert.equal(o.refunded_cents, 4500);
  assert.equal(await commission(o.id), 1000);

  assert.equal((await ask({ extraCents: 500 })).ok, true); // geste commercial
  assert.equal(await commission(o.id), 1000);
  assert.equal((await ask({ items: [{ id: item.id, quantity: 3 }] })).ok, false); // trop d'articles
  assert.equal((await ask({ extraCents: 9000 })).ok, false); // trop d'argent

  // Le solde est remboursé directement dans Stripe : le site se synchronise.
  const pi = t.stripe.sessions.get(b.session).payment_intent;
  t.stripe.addRefund(pi, 8500);
  assert.equal(await sendWebhook(event("charge.refunded", { id: "ch_2", object: "charge", payment_intent: pi })), 200);
  o = await order(b.token);
  assert.equal(o.payment_status, "refunded");
  assert.equal(o.refunded_cents, 13500);
  assert.equal(await commission(o.id), 0);
});

test("8 bis. Stripe injoignable pendant un remboursement : aucun doublon", async () => {
  const b = await buy({ items: [line("maillot-domicile-2026-2027", "L")], total: 4500, who: customer(81) });
  const body = { orderId: b.order.id, requestId: randomUUID(), full: true, items: [], extraCents: 0, reason: "" };
  t.stripe.down = true;
  const r = await admin("refund", body);
  t.stripe.down = false;
  assert.equal(r.code, "refund_uncertain");
  assert.equal((await order(b.token)).payment_status, "paid");
  // Une autre demande est bloquée tant que la première est incertaine.
  assert.equal((await admin("refund", { ...body, requestId: randomUUID() })).ok, false);
  assert.equal((await admin("refund", body)).ok, true); // même demande : reprise
  assert.equal((await order(b.token)).payment_status, "refunded");
});

test("9. après la fermeture : refus côté serveur, réouverture manuelle possible", async () => {
  const attempt = (n) => checkout({ items: [line("polo", "M")], total: 2500, who: customer(n) });
  await settings({ closesAt: "2020-01-01T00:00:00.000Z" });
  const closed = await attempt(9);
  assert.equal(closed.status, 403);
  assert.match(closed.error, /précommandes sont terminées/);
  assert.match(await (await fetch(`${SITE}/boutique`)).text(), /Les précommandes sont terminées/);
  // Les commandes passées restent accessibles et exportables.
  assert.equal((await adminGet("/admin/boutique/commandes")).status, 200);
  assert.equal((await adminGet("/api/admin/boutique/export?type=fournisseur&format=csv")).status, 200);

  assert.equal((await admin("set-state", { override: "open" })).ok, true);
  assert.equal((await attempt(9)).status, 200);
  await settings({ override: "auto", opensAt: "2098-01-01T00:00:00.000Z", closesAt: "2099-01-01T00:00:00.000Z" });
  assert.equal((await attempt(91)).code, "upcoming");
  // Avant l'heure, rien de la collection ne sort du serveur, même dans le code de la page.
  const hidden = await (await fetch(`${SITE}/boutique`)).text();
  assert.match(hidden, /La boutique ouvre bientôt/);
  assert.doesNotMatch(hidden, /maillot-domicile|maillot-gardien|Maillot domicile/);
  for (const path of ["maillot-domicile-2026-2027", "panier", "commande"]) {
    const r = await fetch(`${SITE}/boutique/${path}`);
    assert.doesNotMatch(await r.text(), /maillot-domicile-2026-2027-(face|dos)|Maillot domicile/, path);
  }
  assert.equal((await fetch(`${SITE}/boutique/cgv`)).status, 200);
  // Seul l'administrateur connecté voit la boutique et peut y commander avant l'heure.
  for (const path of ["", "/maillot-domicile-2026-2027", "/commande"]) {
    const page = await (await adminGet(`/boutique${path}`)).text();
    assert.match(page, /Accès admin avant l/, path);
    assert.match(page, /Maillot domicile 2026\/2027/, path);
  }
  const early = { items: [line("maillot-domicile-2026-2027", "L")], total: 4500, who: customer(94) };
  const forged = await fetch(`${SITE}/boutique`, { headers: { cookie: "fcl_admin=faux" } });
  assert.match(await forged.text(), /La boutique ouvre bientôt/);
  assert.equal((await checkout(early)).code, "upcoming");
  assert.equal((await checkout({ ...early, asAdmin: true })).status, 200);
  assert.equal((await admin("set-state", { override: "closed" })).ok, true);
  assert.equal((await checkout({ ...early, asAdmin: true })).code, "closed");
  assert.match(await (await adminGet("/boutique")).text(), /La boutique ouvre bientôt/);
  assert.equal((await admin("set-state", { override: "auto" })).ok, true);
  // À l'heure dite, la boutique s'ouvre sans aucune action dans l'admin.
  await settings({ opensAt: new Date(Date.now() + 4000).toISOString() });
  assert.match(await (await fetch(`${SITE}/boutique`)).text(), /La boutique ouvre bientôt/);
  await new Promise((r) => setTimeout(r, 4500));
  const opened = await (await fetch(`${SITE}/boutique`)).text();
  assert.doesNotMatch(opened, /ouvre bientôt/);
  assert.match(opened, /Maillot domicile 2026\/2027/);
  assert.equal((await attempt(93)).status, 200);
  await settings({ opensAt: null });
  assert.equal((await admin("set-state", { override: "closed" })).ok, true);
  assert.equal((await attempt(92)).status, 403);
  await settings({ override: "auto", closesAt: "2099-01-01T00:00:00.000Z" });
});

test("10. commissions : montant figé, litige suspendu, reversements", async () => {
  const [p] = await t.sql("SELECT * FROM products WHERE slug = 'maillot-gardien'");
  const sizes = (await t.sql("SELECT label FROM product_sizes WHERE product_id = $1 ORDER BY sort", [p.id]))
    .map((s) => ({ label: s.label, maxQuantity: null }));
  const save = (commissionCents) => admin("save-product", {
    id: p.id, name: p.name, slug: p.slug, reference: p.reference, description: p.description,
    category: p.category, priceCents: 3500, commissionCents, images: p.images,
    personalization: p.personalization, maxQuantity: null, active: true, sort: p.sort, sizes,
  });
  assert.equal((await save(500)).ok, true);
  const b = await buy({ items: [line("maillot-gardien", "M")], total: 3500, who: customer(10) });
  assert.equal(await commission(b.order.id), 500); // 35 € − 5 € = 30 € pour Lemnos
  assert.equal((await save(1000)).ok, true);
  assert.equal((await save(9900)).ok, false); // commission > prix
  assert.equal(await commission(b.order.id), 500); // l'ancienne vente ne bouge pas
  const b2 = await buy({ items: [line("maillot-gardien", "M")], total: 3500, who: customer(101) });
  assert.equal(await commission(b2.order.id), 1000);

  const pi = t.stripe.sessions.get(b2.session).payment_intent;
  const dispute = { id: "dp_1", object: "dispute", payment_intent: pi, status: "needs_response", reason: "fraudulent" };
  assert.equal(await sendWebhook(event("charge.dispute.created", dispute)), 200);
  assert.equal((await order(b2.token)).payment_status, "disputed");
  assert.equal(await commission(b2.order.id), 0);
  assert.equal(await sendWebhook(event("charge.dispute.closed", { ...dispute, status: "won" })), 200);
  assert.equal(await commission(b2.order.id), 1000);

  // Le total affiché = somme recalculée à la main sur les articles payés non remboursés.
  const [{ due }] = await t.sql(`SELECT SUM((i.quantity - i.refunded_quantity) * i.commission_cents)::int AS due
    FROM order_items i JOIN orders o ON o.id = i.order_id WHERE o.payment_status IN ('paid','partially_refunded')`);
  const [{ booked }] = await t.sql("SELECT SUM(amount_cents)::int AS booked FROM club_commissions");
  assert.equal(booked, due);

  const transfer = { date: "2026-12-23", amountCents: 1000, reference: "VIR-TEST", periodFrom: "2026-12-01", periodTo: "2026-12-23" };
  assert.equal((await admin("add-transfer", transfer)).ok, true);
  assert.equal((await admin("add-transfer", { ...transfer, reference: "" })).ok, false);
  const euro = (c) => new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR", maximumFractionDigits: c % 100 ? 2 : 0 }).format(c / 100);
  let html = await (await adminGet("/admin/boutique/commissions")).text();
  assert.ok(html.includes(euro(due - 1000)), "reste dû");
  assert.ok(html.includes("VIR-TEST"));
  const [{ id }] = await t.sql("SELECT id FROM commission_transfers");
  assert.equal((await admin("cancel-transfer", { id })).ok, true);
  html = await (await adminGet("/admin/boutique/commissions")).text();
  assert.ok(html.includes("Annulé"));
});

test("11. exports fournisseur et détaillé, CSV et Excel", async () => {
  const csv = await (await adminGet("/api/admin/boutique/export?type=fournisseur&format=csv")).text();
  const rows = csv.replace(/^\uFEFF/, "").trim().split("\r\n").map((r) => r.split(";"));
  assert.deepEqual(rows[0], ["Reference", "Model", "Size", "Number", "Name", "Quantity"]);
  const expected = await t.sql(`SELECT i.reference, i.size, SUM(i.quantity - i.refunded_quantity)::int AS n
    FROM order_items i JOIN orders o ON o.id = i.order_id WHERE o.payment_status IN ('paid','partially_refunded')
    GROUP BY 1, 2 HAVING SUM(i.quantity - i.refunded_quantity) > 0`);
  for (const e of expected) {
    const pieces = rows.filter((r) => r[0] === e.reference && r[2] === e.size.replace(/^(.+) ans \((\d+)\)$/, "$2 (kids $1 yrs)"));
    assert.equal(pieces.reduce((n, r) => n + Number(r[5]), 0), e.n, `${e.reference} ${e.size}`);
  }
  assert.equal(rows.slice(1).reduce((n, r) => n + Number(r[5]), 0), expected.reduce((n, e) => n + e.n, 0));
  assert.ok(rows.some((r) => r[1] === "Home shirt - Yellow" && r[3] === "07" && r[4] === "HARDOUIN"));
  // Tailles dans l'ordre du produit (M avant XL), pas alphabétique.
  const shirt = rows.filter((r) => r[0] === "FCL-DOM-2627").map((r) => r[2]);
  assert.ok(shirt.indexOf("M") < shirt.indexOf("XL"));

  const xlsx = new Uint8Array(await (await adminGet("/api/admin/boutique/export?type=fournisseur&format=xlsx")).arrayBuffer());
  const files = unzipSync(xlsx);
  assert.match(strFromU8(files["xl/workbook.xml"]), /Summary.*Home shirt - Yellow/);
  const home = strFromU8(files["xl/worksheets/sheet2.xml"]);
  assert.match(home, /TEST, DO NOT PRODUCE - Home shirt - Yellow/); // commandes de test : jamais en fabrication
  assert.match(home, /07<[^]*HARDOUIN/);
  assert.ok(files["xl/media/photo2-1.jpg"].length > 5000 && files["xl/media/photo2-2.jpg"].length > 5000);
  assert.ok(!Object.keys(files).some((f) => f.endsWith(".xml") && strFromU8(files[f]).includes("@example.com")));

  // Une donnée client ne peut pas devenir une formule Excel.
  await buy({ items: [line("polo", "M")], total: 2500, who: { ...customer(11), lastName: '=1+1;"x"' } });
  const detail = await (await adminGet("/api/admin/boutique/export?type=detail&format=csv")).text();
  assert.ok(detail.includes(`"'=1+1;""x"""`));
  assert.ok(!csv.includes("@example.com"), "pas de coordonnées dans l'export fournisseur");
});

test("12. e-mails : client et administrateur, échec puis renvoi", async () => {
  t.mail.sent.length = 0;
  const b = await buy({ items: [line("polo", "XL", 1, "Camille", "9")], total: 2500, who: customer(12) });
  assert.deepEqual(t.mail.sent.map((m) => m.to[0]).sort(), ["admin@example.com", "camille.test12@example.com"]);
  assert.ok(t.mail.sent.every((m) => m.html.includes(b.order.number) && m.subject.startsWith("[TEST]") && m.html.includes("CAMILLE n° 9")));

  t.mail.sent.length = 0;
  t.mail.down = true;
  const b2 = await buy({ items: [line("polo", "XL")], total: 2500, who: { ...customer(121), firstName: "<b>x</b>" } });
  t.mail.down = false;
  assert.equal(b2.order.payment_status, "paid"); // l'e-mail n'empêche pas le paiement
  assert.equal(t.mail.sent.length, 0);
  assert.equal((await admin("resend-emails", { id: b2.order.id })).ok, true);
  assert.equal(t.mail.sent.length, 2);
  assert.ok(t.mail.sent.every((m) => !m.html.includes("<b>x</b>")));
});

test("sécurité : prix, tailles et données du navigateur jamais crus", async () => {
  const bad = async (opts, status) => {
    const r = await checkout({ who: customer(20), ...opts });
    assert.equal(r.status, status, JSON.stringify(r));
    return r;
  };
  assert.equal((await bad({ items: [line("maillot-domicile-2026-2027", "M")], total: 100 }, 409)).code, "price_changed");
  await bad({ items: [{ ...line("polo", "M"), quantity: -1 }], total: -2500 }, 422);
  await bad({ items: [{ ...line("polo", "M"), quantity: 1.5 }], total: 3750 }, 422);
  await bad({ items: [line("polo", "Taille XXXL")], total: 2500 }, 409);
  await bad({ items: [line("inconnu", "M")], total: 2500 }, 409);
  await bad({ items: [line("bonnet", "Taille unique", 1, "EH")], total: 1500 }, 422);
  await bad({ items: [line("bonnet", "Taille unique", 1, "", "10")], total: 1500 }, 422);
  const shirt = (name, number) => ({ items: [line("maillot-domicile-2026-2027", "M", 1, name, number)], total: 4500 });
  await bad(shirt("", "100"), 422); // 2 chiffres maximum
  assert.equal((await bad(shirt("", ""), 422)).code, "print_required"); // flocage obligatoire
  assert.equal((await bad(shirt(" - ", ""), 422)).code, "print_required");
  await bad(shirt("", "1a"), 422);
  await bad(shirt("", "-1"), 422);
  await bad(shirt("ABCDEFGHIJKLMNOP", ""), 422); // 16 lettres
  await bad(shirt("<b>", ""), 422);
  await bad({ items: [], total: 0 }, 422);
  await bad({ items: [line("polo", "M")], total: 2500, acceptTerms: false }, 422);
  await bad({ items: [line("polo", "M")], total: 2500, who: { ...customer(), email: "x" } }, 422);
  await bad({ items: [line("polo", "M")], total: 2500, deliveryMode: "shipping", address: null }, 422);
  await bad({
    items: [line("polo", "M")], total: 2500, deliveryMode: "shipping",
    address: { line1: "1 rue du Test", line2: "", postalCode: "76280", city: "Test" },
  }, 422); // livraison désactivée
  assert.equal((await t.sql("SELECT 1 FROM orders WHERE email = $1", [customer(20).email])).length, 0);
});

test("sécurité : admin fermé, webhooks signés, commissions invisibles du public", async () => {
  for (const action of ["init", "refund", "save-settings", "set-state", "save-product", "anonymize", "delete-order", "add-extra", "remove-extra"]) {
    assert.equal((await admin(action, {}, { anonymous: true })).status, 401, action);
  }
  assert.equal((await fetch(`${SITE}/api/admin/boutique/export?type=detail`)).status, 401);
  for (const path of ["", "/commandes", "/produits", "/commissions", "/parametres"]) {
    const html = await (await fetch(`${SITE}/admin/boutique${path}`)).text();
    assert.ok(!html.includes("camille.test") && !html.includes("Reste dû"), path);
  }
  const c = await checkout({ items: [line("polo", "S")], total: 2500, who: customer(21) });
  assert.equal(await sendWebhook(t.stripe.pay(c.session), { secret: "whsec_pirate" }), 400);
  assert.equal((await order(c.token)).payment_status, "pending");
  // Montant ou mode incohérents : la commande n'est pas validée.
  const s = t.stripe.sessions.get(c.session);
  assert.equal(await sendWebhook(event("checkout.session.completed", { ...s, amount_total: 1 })), 200);
  assert.equal(await sendWebhook({ ...event("checkout.session.completed", s), livemode: true }), 400);
  assert.equal((await order(c.token)).payment_status, "pending");
  // Vente étrangère à la boutique sur le même compte Stripe : ignorée.
  assert.equal(await sendWebhook(event("checkout.session.completed", { ...s, metadata: {} })), 200);

  const shop = await (await fetch(`${SITE}/boutique`)).text();
  assert.ok(!/commissionCents|commission_cents|notificationEmail|admin@example\.com/.test(shop));
  assert.equal((await fetch(`${SITE}/boutique/confirmation?commande=${"0".repeat(48)}`)).status, 404);
});

test("quantités limitées : jamais plus de ventes que de stock, stock rendu si expiré", async () => {
  const product = {
    id: null, name: "Écharpe test", slug: "echarpe-test", reference: "TEST-ECHARPE", description: "",
    category: "Accessoires", priceCents: 1200, commissionCents: 200, images: [], personalization: false,
    maxQuantity: 2, active: true, sort: 99, sizes: [],
  };
  assert.equal((await admin("save-product", product)).ok, true);
  assert.equal((await admin("save-product", product)).code, "duplicate");
  assert.equal((await admin("save-product", { ...product, slug: "panier", reference: "X" })).ok, false);
  const buyOne = (n) => checkout({ items: [line("echarpe-test", "Taille unique")], total: 1200, who: customer(n) });
  const results = await Promise.all([30, 31, 32, 33, 34].map(buyOne));
  assert.equal(results.filter((r) => r.status === 200).length, 2);
  assert.ok(results.filter((r) => r.status !== 200).every((r) => r.code === "out_of_stock"));
  assert.match(await (await fetch(`${SITE}/boutique/echarpe-test`)).text(), /Épuisé/);

  const won = results.find((r) => r.status === 200);
  const s = t.stripe.sessions.get(won.session);
  assert.equal(await sendWebhook(event("checkout.session.expired", { ...s, status: "expired" })), 200);
  assert.equal((await buyOne(35)).status, 200);

  const [{ id }] = await t.sql("SELECT id FROM products WHERE slug = 'echarpe-test'");
  assert.equal((await admin("delete-product", { id })).ok, true);
  assert.equal((await fetch(`${SITE}/boutique/echarpe-test`)).status, 404);
});

test("livraison à domicile : frais ajoutés par le serveur", async () => {
  const address = { line1: "1 rue du Test", line2: "", postalCode: "76280", city: "Test" };
  await settings({ shippingEnabled: true, shippingFeeCents: 650 });
  const b = await buy({ items: [line("polo", "M")], total: 3150, who: customer(40), deliveryMode: "shipping", address });
  assert.equal(b.order.shipping_cents, 650);
  assert.deepEqual(b.order.address, address);
  await settings({ shippingEnabled: false });
});

test("RGPD : effacement des données client, montants conservés", async () => {
  const b = await buy({ items: [line("polo", "M")], total: 2500, who: customer(50) });
  assert.equal((await admin("anonymize", { id: b.order.id })).code, "active");
  assert.equal((await admin("order-status", { id: b.order.id, prepStatus: "prete", deliveryStatus: "terminee" })).ok, true);
  assert.equal((await admin("anonymize", { id: b.order.id })).ok, true);
  const o = await order(b.token);
  assert.equal(o.email, "");
  assert.equal(o.total_cents, 2500);
  assert.equal((await t.sql("SELECT 1 FROM customers WHERE email = $1", [customer(50).email])).length, 0);
  assert.equal((await t.sql("SELECT 1 FROM emails WHERE recipient = $1", [customer(50).email])).length, 0);
});

test("suppression : seulement une commande entièrement remboursée, numéro retapé", async () => {
  const b = await buy({ items: [line("polo", "M", 2)], total: 5000, who: customer(55) });
  const keep = await buy({ items: [line("polo", "M")], total: 2500, who: customer(56) });
  const { id, number } = b.order;
  const pi = t.stripe.sessions.get(b.session).payment_intent;
  const [item] = await items(id);
  const refund = (patch) => admin("refund", { orderId: id, requestId: randomUUID(), full: true, items: [], extraCents: 0, reason: "", ...patch });

  assert.equal((await admin("delete-order", { id, number })).code, "not_refunded"); // payée
  assert.equal((await refund({ full: false, items: [{ id: item.id, quantity: 1 }] })).ok, true);
  assert.equal((await admin("delete-order", { id, number })).code, "not_refunded"); // remboursée en partie
  assert.equal((await refund()).ok, true);
  assert.equal((await admin("delete-order", { id, number: keep.order.number })).code, "wrong_number");
  // Remboursement encore en cours chez Stripe : il peut échouer.
  await t.sql("UPDATE refunds SET status = 'pending' WHERE order_id = $1", [id]);
  assert.equal((await admin("delete-order", { id, number })).code, "refund_pending");
  await t.sql("UPDATE refunds SET status = 'succeeded' WHERE order_id = $1", [id]);
  await t.sql("UPDATE orders SET dispute_status = 'won' WHERE id = $1", [id]);
  assert.equal((await admin("delete-order", { id, number })).code, "not_refunded"); // litige
  await t.sql("UPDATE orders SET dispute_status = NULL WHERE id = $1", [id]);

  const r = await admin("delete-order", { id, number: number.toLowerCase() });
  assert.equal(r.ok, true, r.error);
  for (const table of ["order_items", "payments", "refunds", "club_commissions", "emails", "audit_log"]) {
    assert.equal((await t.sql(`SELECT 1 FROM ${table} WHERE order_id = $1`, [id])).length, 0, table);
  }
  assert.equal((await t.sql("SELECT 1 FROM orders WHERE id = $1", [id])).length, 0);
  assert.equal((await t.sql("SELECT 1 FROM customers WHERE email = $1", [customer(55).email])).length, 0);
  const [trace] = await t.sql("SELECT detail FROM audit_log WHERE action = 'commande.supprimee' ORDER BY id DESC LIMIT 1");
  assert.equal(trace.detail.paiement, pi);
  assert.ok(!JSON.stringify(trace.detail).includes(customer(55).email));
  assert.equal((await admin("delete-order", { id, number })).code, "not_found");
  // Stripe renvoie une notification plus tard : ignorée, rien ne réapparaît.
  assert.equal(await sendWebhook(event("charge.refunded", { id: "ch_del", object: "charge", payment_intent: pi })), 200);
  assert.equal((await t.sql("SELECT 1 FROM orders WHERE id = $1", [id])).length, 0);
  // La commande voisine n'a pas bougé.
  assert.equal((await order(keep.token)).payment_status, "paid");
  assert.equal((await items(keep.order.id)).length, 1);
});

test("maillots hors boutique : dans la commande fournisseur, jamais dans les ventes", async () => {
  const supplier = async () => {
    const csv = await (await adminGet("/api/admin/boutique/export?type=fournisseur&format=csv")).text();
    return csv.replace(/^\uFEFF/, "").trim().split("\r\n").slice(1).map((r) => r.split(";"));
  };
  const pieces = (rows) => rows.reduce((n, r) => n + Number(r[5]), 0);
  const money = async () => (await t.sql(`SELECT (SELECT COUNT(*) FROM orders)::int AS orders,
    (SELECT COALESCE(SUM(amount_cents), 0) FROM club_commissions)::int AS commission`))[0];
  // Tous les chiffres du tableau de bord, et les maillots comptés pour le minimum.
  const dashboard = async () => {
    const html = (await (await adminGet("/admin/boutique")).text()).replace(/<!-- -->/g, "");
    const figures = [...html.matchAll(/<dd[^>]*>([^<]*)<\/dd>/g)].map((m) => m[1]);
    const shirts = html.match(/>(\d+)<\/strong>\s*maillots? commandés?/)?.[1];
    assert.ok(figures.length >= 8 && shirts, "chiffres du tableau de bord introuvables");
    return [figures, shirts];
  };
  const [shirt] = await t.sql("SELECT id FROM products WHERE slug = 'maillot-domicile-2026-2027'");
  const [bonnet] = await t.sql("SELECT id FROM products WHERE slug = 'bonnet'");
  const extra = { productId: shirt.id, size: "M", printName: "Lemnos", printNumber: "00", quantity: 1, note: "Pour LEMNOS" };

  // Base créée avant cette fonction : l'export et la page marchent sans la table.
  await t.sql("ALTER TABLE extra_shirts RENAME TO extra_shirts_later");
  const before = [await supplier(), await money(), await dashboard()];
  assert.equal((await adminGet("/admin/boutique/commandes")).status, 200);
  await t.sql("ALTER TABLE extra_shirts_later RENAME TO extra_shirts");

  assert.equal((await admin("add-extra", { ...extra, size: "XXXXL" })).ok, false);
  assert.equal((await admin("add-extra", { ...extra, printNumber: "100" })).ok, false);
  assert.equal((await admin("add-extra", { ...extra, quantity: 0 })).ok, false);
  assert.equal((await admin("add-extra", { ...extra, productId: randomUUID() })).code, "not_found");
  assert.equal((await admin("add-extra", { ...extra, productId: bonnet.id, size: "Taille unique" })).ok, false); // pas de flocage
  for (const quantity of [1, 2]) {
    const r = await admin("add-extra", { ...extra, quantity });
    assert.equal(r.ok, true, r.error);
  }

  const rows = await supplier();
  assert.equal(pieces(rows), pieces(before[0]) + 3);
  const mine = rows.filter((r) => r[4] === "LEMNOS");
  assert.deepEqual(mine, [["FCL-DOM-2627", "Home shirt - Yellow", "M", "00", "LEMNOS", "3"]]); // regroupés
  assert.ok(!rows.flat().some((c) => c.includes("Pour LEMNOS"))); // note interne
  const files = unzipSync(new Uint8Array(await (await adminGet("/api/admin/boutique/export?type=fournisseur&format=xlsx")).arrayBuffer()));
  assert.match(strFromU8(files["xl/worksheets/sheet2.xml"]), /00<[^]*LEMNOS/);
  const detail = await (await adminGet("/api/admin/boutique/export?type=detail&format=csv")).text();
  assert.ok(!detail.includes("LEMNOS"));
  assert.deepEqual([await money(), await dashboard()], before.slice(1)); // ni vente, ni commission, ni minimum
  assert.ok((await (await adminGet("/admin/boutique/commandes")).text()).includes("Pour LEMNOS"));

  for (const { id } of await t.sql("SELECT id FROM extra_shirts")) assert.equal((await admin("remove-extra", { id })).ok, true);
  assert.equal((await admin("remove-extra", { id: randomUUID() })).code, "not_found");
  assert.deepEqual(await supplier(), before[0]);
});

test("modification : taille, modèle, flocage et coordonnées, sans toucher au montant", async () => {
  const b = await buy({ items: [line("maillot-domicile-2026-2027", "M", 2, "Dupont", "10")], total: 9000, who: customer(60) });
  const [item] = await items(b.order.id);
  const [other] = await t.sql("SELECT id FROM products WHERE slug = 'maillot-exterieur-2026-2027'");
  const [polo] = await t.sql("SELECT id FROM products WHERE slug = 'polo'");
  const body = {
    orderId: b.order.id, itemId: item.id, quantity: 1, productId: other.id, size: "L",
    printName: "Durand", printNumber: "07", notify: true,
  };
  assert.equal((await admin("change-item", { ...body, size: "XXXL" })).ok, false);
  assert.equal((await admin("change-item", { ...body, quantity: 3 })).ok, false);
  assert.equal((await admin("change-item", { ...body, printNumber: "100" })).ok, false);
  assert.equal((await admin("change-item", { ...body, productId: polo.id })).code, "price_differs");
  assert.equal((await admin("change-item", { ...body, productId: item.product_id, size: "M", printName: "Dupont", printNumber: "10" })).ok, false);

  t.mail.sent.length = 0;
  const r = await admin("change-item", body);
  assert.equal(r.ok, true, r.error);
  const after = (await items(b.order.id)).map((i) => [i.reference, i.size, i.print_name, i.print_number, i.quantity]);
  assert.deepEqual(after.sort(), [
    ["FCL-DOM-2627", "M", "DUPONT", "10", 1],
    ["FCL-EXT-2627", "L", "DURAND", "07", 1],
  ]);
  assert.equal((await order(b.token)).total_cents, 9000);
  assert.equal(await commission(b.order.id), 1000);
  assert.equal(t.mail.sent.length, 1);
  assert.match(t.mail.sent[0].html, /DURAND n° 07/);
  const log = await t.sql("SELECT detail FROM audit_log WHERE order_id = $1 AND action = 'commande.modifiee'", [b.order.id]);
  assert.equal(log.length, 1);
  assert.ok(!/DURAND|DUPONT/i.test(JSON.stringify(log)));

  // Un exemplaire remboursé n'est plus modifiable ; l'autre le reste.
  const moved = (await items(b.order.id)).find((i) => i.size === "L");
  const refund = { orderId: b.order.id, requestId: randomUUID(), full: false, items: [{ id: moved.id, quantity: 1 }], extraCents: 0, reason: "" };
  assert.equal((await admin("refund", refund)).ok, true);
  assert.equal((await admin("change-item", { ...body, itemId: moved.id, size: "S" })).ok, false);
  assert.equal((await admin("change-item", { ...body, productId: item.product_id, size: "S", notify: false })).ok, true);
  assert.equal(await commission(b.order.id), 500);

  const contact = { orderId: b.order.id, customer: { ...customer(61), firstName: "Alix" }, address: null };
  assert.equal((await admin("change-contact", { ...contact, customer: { ...contact.customer, email: "x" } })).ok, false);
  assert.equal((await admin("change-contact", contact)).ok, true);
  assert.equal((await order(b.token)).email, customer(61).email);
  assert.equal((await t.sql("SELECT 1 FROM customers WHERE email = $1", [customer(60).email])).length, 0);

  assert.equal((await admin("order-status", { id: b.order.id, prepStatus: "prete", deliveryStatus: "expediee" })).ok, true);
  assert.equal((await admin("change-item", { ...body, productId: item.product_id, size: "M" })).code, "not_editable");
  assert.equal((await admin("change-contact", contact)).code, "not_editable");
  assert.equal((await admin("change-item", body, { anonymous: true })).status, 401);
});

test("modification : les quantités limitées restent respectées", async () => {
  const saved = await admin("save-product", {
    id: null, name: "maillot-limite", slug: "maillot-limite", reference: "FCL-LIM", description: "", category: "Maillots",
    priceCents: 4500, commissionCents: 500, images: [], personalization: true, maxQuantity: null, active: true, sort: 60,
    sizes: [{ label: "S", maxQuantity: 1 }, { label: "M", maxQuantity: null }],
  });
  assert.equal(saved.ok, true, saved.error);
  await buy({ items: [line("maillot-limite", "S")], total: 4500, who: customer(62) });
  const b = await buy({ items: [line("maillot-limite", "M")], total: 4500, who: customer(63) });
  const [item] = await items(b.order.id);
  const r = await admin("change-item", {
    orderId: b.order.id, itemId: item.id, quantity: 1, productId: item.product_id, size: "S", printName: "", printNumber: "", notify: false,
  });
  assert.equal(r.code, "out_of_stock");
});

test("remboursement : un seul e-mail au client, et reprise d'une demande jamais reçue par Stripe", async () => {
  const b = await buy({ items: [line("polo", "S", 2)], total: 5000, who: customer(64) });
  const [item] = await items(b.order.id);
  t.mail.sent.length = 0;
  t.stripe.down = true;
  const r = await admin("refund", { orderId: b.order.id, requestId: randomUUID(), full: false, items: [{ id: item.id, quantity: 1 }], extraCents: 0, reason: "motif interne" });
  t.stripe.down = false;
  assert.equal(r.code, "refund_uncertain");
  assert.equal(t.mail.sent.length, 0); // rien d'annoncé tant que Stripe n'a pas accepté
  // La page a été fermée : « Synchroniser » termine la demande, une seule fois.
  for (let i = 0; i < 2; i++) assert.equal((await admin("sync-refunds", { id: b.order.id })).ok, true);
  assert.equal((await order(b.token)).refunded_cents, 2500);
  const pi = t.stripe.sessions.get(b.session).payment_intent;
  assert.equal(t.stripe.refunds.filter((x) => x.payment_intent === pi).length, 1);
  assert.equal(await sendWebhook(event("charge.refunded", { id: "ch_1", object: "charge", payment_intent: pi })), 200);
  assert.equal(t.mail.sent.length, 1);
  assert.equal(t.mail.sent[0].to[0], customer(64).email);
  assert.match(t.mail.sent[0].subject, /remboursement de 25/);
  assert.ok(!t.mail.sent[0].html.includes("motif interne"));
});

test("minimum de 20 maillots : affiché, puis remboursement de toutes les commandes", { timeout: 90_000 }, async () => {
  const open = await t.sql("SELECT data->>'minimumQuantity' AS n, data->>'override' AS o FROM store_settings");
  assert.equal(open[0].n, "20");
  const shop = await (await fetch(`${SITE}/boutique`)).text();
  // Le minimum n'encombre pas la vitrine : il est annoncé avant le paiement.
  assert.doesNotMatch(shop, /progressbar|20 maillots|20 ventes/);
  assert.match(await (await fetch(`${SITE}/boutique/cgv`)).text(), /tous modèles confondus/);
  // Annoncé tant qu'il n'est pas atteint, puis masqué (page de commande et e-mail).
  const announced = async () =>
    Number(/\\"minimum\\":(\d+)/.exec(await (await fetch(`${SITE}/boutique/commande`)).text())?.[1]);
  for (const [minimum, shown] of [[500, 500], [1, 0]]) {
    await settings({ minimumQuantity: minimum });
    assert.equal(await announced(), shown);
    t.mail.sent.length = 0;
    const who = customer(80 + shown);
    await buy({ items: [line("maillot-domicile-2026-2027", "L")], total: 4500, who });
    const mail = t.mail.sent.find((m) => m.to[0] === who.email);
    assert.equal(mail.html.includes("pas 500 maillots au total"), shown > 0);
    assert.equal(mail.html.includes("C'est une précommande"), shown > 0);
  }
  await settings({ minimumQuantity: 20 });

  const shipped = await buy({ items: [line("maillot-domicile-2026-2027", "L")], total: 4500, who: customer(70) });
  await admin("order-status", { id: shipped.order.id, prepStatus: "prete", deliveryStatus: "expediee" });
  const late = await checkout({ items: [line("maillot-domicile-2026-2027", "L")], total: 4500, who: customer(71) });
  const go = { confirm: "REMBOURSER", cause: "ventes", skip: [] };
  assert.equal((await admin("cancel-campaign", go)).code, "still_open");
  assert.equal((await admin("set-state", { override: "closed" })).ok, true);
  assert.equal((await admin("cancel-campaign", { ...go, confirm: "oui" })).ok, false);
  assert.equal((await admin("cancel-campaign", go, { anonymous: true })).status, 401);

  const target = "payment_status IN ('paid','partially_refunded') AND delivery_status = 'en_attente'";
  const [{ n: before }] = await t.sql(`SELECT COUNT(*)::int AS n FROM orders WHERE ${target}`);
  assert.ok(before > 5);
  // Coupure de Stripe en plein milieu : l'opération s'arrête proprement…
  t.stripe.down = true;
  const cut = await admin("cancel-campaign", go);
  t.stripe.down = false;
  assert.equal(cut.stopped, true);
  assert.equal(cut.refunded, 0);
  // …puis reprend, même lancée deux fois en même temps.
  t.mail.sent.length = 0;
  await Promise.all([admin("cancel-campaign", go), admin("cancel-campaign", go)]);
  for (let i = 0; i < 10; i++) {
    const r = await admin("cancel-campaign", go);
    assert.equal(r.ok, true, r.error);
    assert.deepEqual(r.failed, []);
    if (r.remaining === 0) break;
  }
  assert.equal((await t.sql(`SELECT 1 FROM orders WHERE ${target}`)).length, 0);
  assert.equal((await order(late.token)).payment_status, "cancelled"); // paiement ouvert annulé
  assert.equal((await order(shipped.token)).payment_status, "paid"); // déjà remise : intacte
  // Jamais plus que le montant payé, et plus aucune commission sur ces commandes.
  for (const o of await t.sql("SELECT * FROM orders WHERE payment_status = 'refunded'")) {
    const { payment_intent: pi } = t.stripe.sessions.get(o.stripe_session_id);
    const sum = t.stripe.refunds.filter((r) => r.payment_intent === pi).reduce((n, r) => n + r.amount, 0);
    assert.equal(sum, o.total_cents);
    assert.equal(await commission(o.id), 0);
  }
  const told = t.mail.sent.filter((m) => m.subject.includes("annulée : remboursement") && m.html.includes("pas eu assez de ventes"));
  assert.ok(told.length >= before - 1);
  assert.equal(new Set(told.map((m) => m.subject)).size, told.length); // un seul message par commande
  assert.equal((await adminGet("/admin/boutique")).status, 200);
  assert.equal((await admin("set-state", { override: open[0].o })).ok, true);
});

test("suivi : un e-mail au client à chaque étape, une seule fois", { timeout: 90_000 }, async () => {
  const [{ data }] = await t.sql("SELECT data FROM store_settings");
  const about = (o) => t.mail.sent.filter((m) => m.to[0] === o.email && m.html.includes(o.number)).map((m) => m.subject);
  await settings({ shippingEnabled: true, shippingFeeCents: 500, pickupDetails: "Stade <test>" });
  t.mail.sent.length = 0;
  const a = (await buy({ items: [line("maillot-domicile-2026-2027", "M")], total: 4500, who: customer(80) })).order;
  const b = (await buy({ items: [line("maillot-domicile-2026-2027", "L")], total: 4500, who: customer(82) })).order;
  assert.match(about(a)[0], /Paiement accepté : commande .* validée/);
  // Commande livrée à domicile : jamais annoncée au stade.
  await t.sql("UPDATE orders SET delivery_mode = 'shipping' WHERE id = $1", [b.id]);

  // Une commande seule, depuis sa fiche ; revenir en arrière ne renvoie rien.
  t.mail.sent.length = 0;
  const step = (o, prepStatus, deliveryStatus) => admin("order-status", { id: o.id, prepStatus, deliveryStatus });
  assert.equal((await step(a, "en_preparation", "en_attente")).ok, true);
  assert.equal((await step(a, "a_preparer", "en_attente")).ok, true);
  assert.equal((await step(a, "en_preparation", "en_attente")).ok, true);
  assert.equal(about(a).length, 1);
  assert.match(about(a)[0], /en cours de production/);
  assert.equal((await step(b, "prete", "disponible")).ok, false);

  // Toutes les commandes d'un coup : la production attend la fermeture.
  assert.equal((await admin("set-state", { override: "open" })).ok, true);
  assert.equal((await admin("advance-orders", { stage: "production" })).code, "still_open");
  assert.equal((await admin("set-state", { override: "closed" })).ok, true);
  assert.equal((await admin("advance-orders", { stage: "production" }, { anonymous: true })).status, 401);
  assert.equal((await admin("advance-orders", { stage: "production" })).moved, 1); // b seulement
  // Panne du service d'envoi : rien n'est perdu, le renvoi suffit.
  t.mail.down = true;
  const cut = await admin("send-emails", { retry: false });
  t.mail.down = false;
  assert.deepEqual([cut.sent, cut.failed, cut.remaining], [0, 1, 0]);
  assert.equal(about(b).length, 0);
  assert.equal((await admin("send-emails", { retry: true })).sent, 1);
  assert.match(about(b)[0], /en cours de production/);

  assert.equal((await admin("advance-orders", { stage: "expedition" })).moved, 2);
  // Double clic : aucun message en double.
  assert.equal((await admin("advance-orders", { stage: "expedition" })).moved, 0);
  await Promise.all([admin("send-emails", { retry: false }), admin("send-emails", { retry: false })]);
  assert.match(about(a)[1], /expédiée/);
  assert.match(about(b)[1], /expédiée/);
  assert.ok((await admin("advance-orders", { stage: "retrait" })).moved >= 1);
  await admin("send-emails", { retry: false });
  assert.match(about(a)[2], /à récupérer au stade/);
  assert.equal(about(a).length, 3);
  assert.equal(about(b).length, 2);
  assert.ok(t.mail.sent.every((m) => m.subject.startsWith("[TEST]") && !m.html.includes("<test>")));
  assert.equal((await t.sql("SELECT delivery_status AS s FROM orders WHERE id = $1", [a.id]))[0].s, "disponible");
  assert.equal((await step(a, "prete", "terminee")).ok, true); // remise : pas d'e-mail
  assert.equal(about(a).length, 3);
  assert.equal((await adminGet("/admin/boutique")).status, 200);
  assert.equal((await adminGet("/admin/boutique/commandes?filtre=a_retirer")).status, 200);
  await settings(data);
});

test("rétractation en ligne : accusé daté, une seule fois, articles floqués exclus", async () => {
  const declare = async (body) => {
    const r = await fetch(`${SITE}/api/boutique/retractation`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    return { status: r.status, ...(await r.json()) };
  };
  const who = customer(70);
  const plain = await buy({ items: [line("bonnet", "Taille unique")], total: 1500, who });
  const printed = await buy({ items: [line("maillot-domicile-2026-2027", "M", 1, "Hardouin", "7")], total: 4500, who });
  const body = { name: "Client <test>", number: plain.order.number, email: plain.order.email, confirm: true };

  assert.equal((await declare({ ...body, confirm: false })).status, 422);
  assert.equal((await declare({ ...body, email: "autre@example.com" })).status, 404);
  assert.equal((await declare({ ...body, number: printed.order.number })).code, "personalized");
  const about = () => t.mail.sent.filter((m) => /rétractation/i.test(m.subject) && m.subject.includes(plain.order.number));
  assert.equal(about().length, 0);

  const first = await declare({ ...body, number: plain.order.number.toLowerCase(), email: plain.order.email.toUpperCase() });
  assert.equal(first.status, 200, first.error);
  assert.equal(first.already, false);
  const again = await declare(body);
  assert.equal(again.already, true);
  assert.equal(about().length, 2); // le client et le vendeur
  const receipt = about().find((m) => m.to[0] === plain.order.email);
  assert.match(receipt.html, /Déclaration reçue le/);
  assert.ok(!receipt.html.includes("<test>"));
  // Rien n'est remboursé sans décision du vendeur.
  assert.equal((await order(plain.token)).payment_status, "paid");
  assert.equal((await adminGet(`/admin/boutique/commandes/${plain.order.id}`)).status, 200);
});

test("pages légales : accessibles, champs manquants signalés, valeurs de l'admin affichées", async () => {
  const get = async (p) => (await fetch(`${SITE}/boutique/${p}`)).text();
  assert.match(await get("mentions-legales"), /SIRET : à compléter|à compléter/);
  const [{ data }] = await t.sql("SELECT data FROM store_settings");
  await settings({ legal: { ...data.legal, siret: "123 456 789 00012", mediator: "Médiateur test" } });
  assert.match(await get("mentions-legales"), /12345678900012/);
  const cgv = await get("cgv");
  assert.match(cgv, /Médiateur test/);
  assert.match(cgv, /renoncer au contrat ici/);
  assert.match(cgv, /ni repris, ni échangé/);
  // Rétractation proposée seulement si un article sans flocage est en vente.
  assert.match(cgv, /Articles sans flocage/);
  await t.sql("UPDATE products SET active = false WHERE NOT personalization");
  await settings({ name: data.name }); // enregistrer rafraîchit les pages publiques
  const strict = await get("cgv");
  assert.doesNotMatch(strict, /Articles sans flocage|Renoncer au contrat ici/i);
  assert.match(strict, /Erreur de notre part/);
  await t.sql("UPDATE products SET active = true WHERE NOT personalization");
  assert.match(cgv, /Erreur de notre part/);
  assert.match(cgv, /environ 45 jours/);
  assert.match(cgv, /dès l(&#x27;|')expédition de votre commande/);
  const sheet = await get("maillot-domicile-2026-2027");
  assert.match(sheet, /Guide des tailles/);
  assert.match(sheet, /7-8 ans \(22\)/);
  assert.match(sheet, /115-130/);
  // Taille vendue inconnue du fournisseur : signalée dans l'admin, tableau complet.
  const rename = (from, to) => t.sql("UPDATE product_sizes SET label = $2 WHERE label = $1", [from, to]);
  await rename("7-8 ans (22)", "8 ans");
  await settings({ name: data.name });
  assert.match(await (await adminGet("/admin/boutique")).text(), /tailles absentes du tableau du fournisseur \(8 ans\)/);
  assert.match(await get("maillot-domicile-2026-2027"), /7-8 ans \(22\)/);
  await rename("8 ans", "7-8 ans (22)");
  assert.match(cgv, /L\. 217-1 à L\. 217-32/);
  assert.match(await get("retractation"), /Renoncer au contrat/);
  assert.match(await get("test"), /4242 4242 4242 4242/);
  await settings(data);
});

test("maillots gardien : ajoutés une seule fois à une boutique déjà créée", async () => {
  const keepers = () => t.sql("SELECT slug, price_cents, commission_cents, (SELECT count(*)::int FROM product_sizes WHERE product_id = products.id) AS sizes FROM products WHERE slug LIKE 'maillot-gardien-%-2026-2027' ORDER BY sort");
  const before = await keepers();
  assert.deepEqual(before.map((p) => [p.price_cents, p.commission_cents, p.sizes]), [[4500, 500, 15], [4500, 500, 15]]);
  // Boutique créée avant leur arrivée : ils apparaissent à la prochaine visite de l'admin.
  await t.sql("DELETE FROM products WHERE slug LIKE 'maillot-gardien-%-2026-2027'");
  await t.sql("DELETE FROM audit_log WHERE action = 'catalogue.gardiens'");
  await Promise.all([adminGet("/admin/boutique/produits"), adminGet("/admin/boutique/produits")]);
  assert.deepEqual(await keepers(), before);
  // Supprimés ensuite par l'admin : ils ne reviennent pas.
  await t.sql("DELETE FROM products WHERE slug LIKE 'maillot-gardien-%-2026-2027'");
  await adminGet("/admin/boutique/produits");
  assert.deepEqual(await keepers(), []);
});

test("clé Stripe LIVE : refusée, aucun paiement possible", { timeout: 60_000 }, async () => {
  const calls = t.stripe.calls.length;
  await stopSite();
  await startSite({ ...t.env, STRIPE_SECRET_KEY: "sk_live_interdite" });
  const c = await checkout({ items: [line("polo", "M")], total: 2500, who: customer(60) });
  assert.equal(c.status, 503);
  assert.equal(c.code, "stripe_unavailable");
  assert.equal(t.stripe.calls.length, calls);
});

/* Paiements réels : toujours le faux Stripe local, jamais le vrai. */
const PUBLIC = { VERCEL_ENV: "production", STORE_BASE_URL: SITE };
const LIVE = { ...PUBLIC, STORE_PAYMENTS: "live", STRIPE_SECRET_KEY: "sk_live_faux" };
const restart = async (env) => {
  await stopSite();
  await startSite({ ...t.env, ...env });
};

test("paiements réels : impossibles sur le site de dev, même mal configuré", { timeout: 60_000 }, async () => {
  const calls = t.stripe.calls.length;
  await restart({ ...LIVE, VERCEL_ENV: "preview" });
  const c = await checkout({ items: [line("polo", "M")], total: 2500, who: customer(61) });
  assert.equal(c.code, "stripe_unavailable");
  assert.equal(t.stripe.calls.length, calls);
  assert.match(await (await fetch(`${SITE}/boutique`)).text(), /Boutique en test/);
});

test("site public sans interrupteur : ancienne boutique, admin prêt", { timeout: 60_000 }, async () => {
  const calls = t.stripe.calls.length;
  await restart({ ...PUBLIC, STORE_PAYMENTS: "true" }); // seul « live » compte
  const c = await checkout({ items: [line("polo", "M")], total: 2500, who: customer(62) });
  assert.equal(c.status, 404);
  assert.equal(t.stripe.calls.length, calls);
  const shop = await (await fetch(`${SITE}/boutique`)).text();
  assert.doesNotMatch(shop, /Collection officielle|Boutique en test/);
  assert.match(await (await adminGet("/admin/boutique")).text(), /Boutique en préparation/);
});

test("paiements réels : clé de test ou webhook absent, rien n'est vendu", { timeout: 90_000 }, async () => {
  const calls = t.stripe.calls.length;
  for (const wrong of [{ STRIPE_SECRET_KEY: "sk_test_faux" }, { STRIPE_WEBHOOK_SECRET: "" }]) {
    await restart({ ...LIVE, ...wrong });
    const c = await checkout({ items: [line("polo", "M")], total: 2500, who: customer(63) });
    assert.equal(c.code, "stripe_unavailable");
  }
  assert.equal(t.stripe.calls.length, calls);
});

test("accès admin : essais de mot de passe limités, aucune donnée sans connexion", { timeout: 60_000 }, async () => {
  const attempt = (password, ip) =>
    fetch(`${SITE}/api/admin/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": ip },
      body: JSON.stringify({ password }),
    }).then((r) => r.status);
  const burst = await Promise.all(Array.from({ length: 20 }, () => attempt("faux", "203.0.113.7")));
  assert.ok(burst.filter((s) => s === 401).length <= 8, burst.join()); // rafale simultanée
  for (let i = 0; i < 8; i++) assert.equal(await attempt("faux", "203.0.113.9"), 401);
  assert.equal(await attempt("faux", "203.0.113.9"), 429);
  assert.equal(await attempt(ADMIN_PASSWORD, "203.0.113.7"), 429); // même avec le bon
  assert.equal(await attempt(ADMIN_PASSWORD, "203.0.113.8"), 200); // les autres ne sont pas gênés
  const rows = await t.sql("SELECT detail FROM audit_log WHERE action = 'connexion.echec'");
  assert.ok(rows.length > 0 && !JSON.stringify(rows).includes("203.0.113")); // adresse jamais en clair

  for (const path of ["/api/admin/boutique/export?type=detail&format=csv", "/api/admin/orders"]) {
    assert.equal((await fetch(`${SITE}${path}`)).status, 401, path);
  }
  assert.doesNotMatch(await (await fetch(`${SITE}/admin/boutique/commandes`)).text(), /camille\.test/);
  assert.equal((await fetch(`${SITE}/api/order`, { method: "POST", body: "{}" })).status, 410); // ancienne boutique
  const { headers } = await fetch(`${SITE}/`);
  assert.equal(headers.get("x-frame-options"), "SAMEORIGIN");
  assert.equal(headers.get("x-powered-by"), null);
});

test("paiements réels activés : commande séparée des tests, sans mention de test", { timeout: 60_000 }, async () => {
  await restart(LIVE);
  assert.doesNotMatch(await (await fetch(`${SITE}/boutique`)).text(), /Boutique en test/);
  assert.equal((await fetch(`${SITE}/boutique/test`)).status, 404); // pas de cartes fictives en réel
  const board = await (await adminGet("/admin/boutique")).text();
  assert.match(board, /Paiements réels activés/);
  assert.match(board, /Commandes payées<\/dt><dd[^>]*>0</); // les commandes de test ne comptent pas

  const c = await checkout({ items: [line("polo", "M")], total: 2500, who: customer(64) });
  assert.equal(c.status, 200, JSON.stringify(c));
  assert.equal((await order(c.token)).mode, "live");
  const paid = t.stripe.pay(c.session);
  assert.equal(await sendWebhook(paid), 400); // événement de test : refusé
  assert.equal((await order(c.token)).payment_status, "pending");
  assert.equal(await sendWebhook({ ...paid, livemode: true }), 200);
  assert.equal((await order(c.token)).payment_status, "paid");
  const mails = await t.sql(
    "SELECT subject, html FROM emails WHERE order_id = (SELECT id FROM orders WHERE token = $1)",
    [c.token],
  );
  assert.ok(mails.length > 0);
  for (const m of mails) assert.doesNotMatch(m.subject + m.html, /\[TEST\]|Commande de test/);
});
