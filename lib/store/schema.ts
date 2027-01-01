/**
 * Schéma Postgres de la boutique. Rejouable sans risque (IF NOT EXISTS) :
 * exécuté par le bouton « Initialiser » de l'admin, ou automatiquement en local.
 * Tous les montants sont en centimes d'euro.
 */
export const SCHEMA_SQL = /* sql */ `
CREATE SEQUENCE IF NOT EXISTS order_number_seq START 1001;

CREATE TABLE IF NOT EXISTS store_settings (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  data jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  reference text NOT NULL UNIQUE,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  category text NOT NULL,
  price_cents integer NOT NULL CHECK (price_cents > 0),
  commission_cents integer CHECK (commission_cents >= 0 AND commission_cents <= price_cents),
  images jsonb NOT NULL DEFAULT '[]',
  personalization boolean NOT NULL DEFAULT false,
  max_quantity integer CHECK (max_quantity >= 0),
  active boolean NOT NULL DEFAULT true,
  sort integer NOT NULL DEFAULT 0,
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS product_sizes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  label text NOT NULL,
  max_quantity integer CHECK (max_quantity >= 0),
  sort integer NOT NULL DEFAULT 0,
  UNIQUE (product_id, label)
);

CREATE TABLE IF NOT EXISTS customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  first_name text NOT NULL,
  last_name text NOT NULL,
  phone text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  number text NOT NULL UNIQUE DEFAULT 'FCL-' || nextval('order_number_seq'),
  token text NOT NULL UNIQUE,
  -- 'test' ou 'live' : isole les commandes de test des futures vraies ventes.
  mode text NOT NULL CHECK (mode IN ('test', 'live')),
  idempotency_key text NOT NULL UNIQUE,
  payload_hash text NOT NULL,
  customer_id uuid REFERENCES customers(id) ON DELETE SET NULL,
  first_name text NOT NULL,
  last_name text NOT NULL,
  email text NOT NULL,
  phone text NOT NULL,
  delivery_mode text NOT NULL CHECK (delivery_mode IN ('pickup', 'shipping')),
  address jsonb,
  payment_status text NOT NULL DEFAULT 'pending' CHECK (payment_status IN
    ('pending','paid','partially_refunded','refunded','disputed','expired','cancelled')),
  dispute_status text CHECK (dispute_status IN ('open', 'won', 'lost')),
  prep_status text NOT NULL DEFAULT 'a_preparer'
    CHECK (prep_status IN ('a_preparer', 'en_preparation', 'prete')),
  delivery_status text NOT NULL DEFAULT 'en_attente'
    CHECK (delivery_status IN ('en_attente', 'expediee', 'disponible', 'terminee')),
  items_cents integer NOT NULL,
  shipping_cents integer NOT NULL DEFAULT 0,
  total_cents integer NOT NULL CHECK (total_cents > 0),
  refunded_cents integer NOT NULL DEFAULT 0,
  stripe_session_id text UNIQUE,
  stripe_session_url text,
  terms_accepted_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  paid_at timestamptz,
  expires_at timestamptz NOT NULL,
  anonymized_at timestamptz
);
CREATE INDEX IF NOT EXISTS orders_created_idx ON orders (mode, created_at DESC);

CREATE TABLE IF NOT EXISTS order_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES products(id),
  reference text NOT NULL,
  name text NOT NULL,
  size text NOT NULL,
  -- Flocage au dos, vide = sans.
  print_name text NOT NULL DEFAULT '',
  print_number text NOT NULL DEFAULT '' CHECK (print_number ~ '^[0-9]{0,2}$'),
  quantity integer NOT NULL CHECK (quantity > 0),
  refunded_quantity integer NOT NULL DEFAULT 0
    CHECK (refunded_quantity >= 0 AND refunded_quantity <= quantity),
  unit_price_cents integer NOT NULL,
  -- Figée à la commande : modifier la commission d'un produit ne change pas le passé.
  commission_cents integer NOT NULL
);
CREATE INDEX IF NOT EXISTS order_items_order_idx ON order_items (order_id);
CREATE INDEX IF NOT EXISTS order_items_product_idx ON order_items (product_id);

CREATE TABLE IF NOT EXISTS payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES orders(id),
  stripe_payment_intent_id text NOT NULL UNIQUE,
  amount_cents integer NOT NULL,
  currency text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS refunds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES orders(id),
  stripe_refund_id text UNIQUE,
  amount_cents integer NOT NULL CHECK (amount_cents > 0),
  -- [{ "id": <order_item.id>, "quantity": n }] ; vide = geste commercial.
  items jsonb NOT NULL DEFAULT '[]',
  status text NOT NULL CHECK (status IN ('requested', 'pending', 'succeeded', 'failed')),
  reason text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
-- Vrai si toute la précommande est annulée : l'e-mail au client l'explique.
ALTER TABLE refunds ADD COLUMN IF NOT EXISTS campaign boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS refunds_order_idx ON refunds (order_id);

-- Journal des commissions : une ligne par variation (vente +, remboursement -).
CREATE TABLE IF NOT EXISTS club_commissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES orders(id),
  order_item_id uuid NOT NULL REFERENCES order_items(id),
  amount_cents integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS club_commissions_item_idx ON club_commissions (order_item_id);

CREATE TABLE IF NOT EXISTS commission_transfers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mode text NOT NULL CHECK (mode IN ('test', 'live')),
  transfer_date date NOT NULL,
  amount_cents integer NOT NULL CHECK (amount_cents > 0),
  reference text NOT NULL,
  period_from date NOT NULL,
  period_to date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  cancelled_at timestamptz,
  CHECK (period_from <= period_to)
);

-- Événements Stripe déjà traités : un webhook reçu deux fois n'a qu'un effet.
CREATE TABLE IF NOT EXISTS stripe_events (
  id text PRIMARY KEY,
  type text NOT NULL,
  processed_at timestamptz NOT NULL DEFAULT now()
);

-- Bases créées avant l'étape « à retirer au stade ».
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'orders'::regclass
      AND conname = 'orders_delivery_status_check' AND pg_get_constraintdef(oid) LIKE '%disponible%') THEN
    ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_delivery_status_check;
    ALTER TABLE orders ADD CONSTRAINT orders_delivery_status_check
      CHECK (delivery_status IN ('en_attente', 'expediee', 'disponible', 'terminee'));
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS emails (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid REFERENCES orders(id),
  kind text NOT NULL,
  recipient text NOT NULL,
  subject text NOT NULL,
  html text NOT NULL,
  -- 'simulated' = aucun service d'envoi configuré, message gardé pour contrôle.
  status text NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued','sending','sent','simulated','failed')),
  error text,
  attempted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  UNIQUE (order_id, kind)
);

-- Maillots ajoutés à la main à la commande fournisseur. Pas des ventes.
CREATE TABLE IF NOT EXISTS extra_shirts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mode text NOT NULL CHECK (mode IN ('test', 'live')),
  product_id uuid NOT NULL REFERENCES products(id),
  size text NOT NULL,
  print_name text NOT NULL DEFAULT '',
  print_number text NOT NULL DEFAULT '' CHECK (print_number ~ '^[0-9]{0,2}$'),
  quantity integer NOT NULL CHECK (quantity > 0),
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS audit_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor text NOT NULL,
  action text NOT NULL,
  order_id uuid,
  detail jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_order_idx ON audit_log (order_id);
`;
