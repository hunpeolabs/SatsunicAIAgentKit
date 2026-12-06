CREATE TABLE IF NOT EXISTS app_users (
 name text PRIMARY KEY, tenant text NOT NULL, role text NOT NULL CHECK(role IN ('employee','manager')),
 password_hash text NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
 token_hash text PRIMARY KEY, username text NOT NULL REFERENCES app_users(name), expires_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS orders (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 number text NOT NULL CHECK(length(number) BETWEEN 1 AND 80),
 owner_name text NOT NULL REFERENCES app_users(name), tenant text NOT NULL,
 quantity integer NOT NULL CHECK(quantity BETWEEN 1 AND 10000),
 price_units bigint NOT NULL CHECK(price_units BETWEEN 0 AND 100000000000000),
 total_units bigint NOT NULL DEFAULT 0,
 status text NOT NULL DEFAULT 'Draft' CHECK(status IN ('Draft','Submitted','Approved','Rejected')),
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(tenant,number)
);
CREATE INDEX IF NOT EXISTS orders_scope ON orders(tenant,owner_name,id);
CREATE TABLE IF NOT EXISTS order_events (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, order_id bigint NOT NULL REFERENCES orders(id),
 kind text NOT NULL, actor text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(order_id,kind)
);
