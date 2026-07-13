CREATE TABLE IF NOT EXISTS stades (
  id SERIAL PRIMARY KEY,
  nom TEXT NOT NULL,
  ville TEXT DEFAULT 'Ziguinchor',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS clubs (
  id SERIAL PRIMARY KEY,
  nom TEXT NOT NULL,
  discipline TEXT DEFAULT '',
  competition TEXT DEFAULT '',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS matchs (
  id SERIAL PRIMARY KEY,
  discipline TEXT NOT NULL,
  competition TEXT NOT NULL,
  equipe_a TEXT DEFAULT '',
  equipe_b TEXT DEFAULT '',
  categorie TEXT DEFAULT '',
  stade_id INTEGER REFERENCES stades(id),
  date DATE NOT NULL,
  heure TIME NOT NULL,
  prix_signe NUMERIC DEFAULT 1000,
  prix_loge NUMERIC DEFAULT 1500,
  places_signe INTEGER DEFAULT 0,
  places_loge INTEGER DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  nom TEXT NOT NULL,
  telephone TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  password TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS tickets (
  id SERIAL PRIMARY KEY,
  code TEXT UNIQUE NOT NULL,
  match_id INTEGER REFERENCES matchs(id),
  user_id INTEGER REFERENCES users(id),
  transaction_id INTEGER,
  zone TEXT NOT NULL,
  prix NUMERIC NOT NULL,
  statut TEXT DEFAULT 'valide',
  scanned_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS transactions (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(id),
  match_id INTEGER REFERENCES matchs(id),
  zone TEXT NOT NULL,
  quantite INTEGER NOT NULL,
  montant NUMERIC NOT NULL,
  methode TEXT DEFAULT 'Orange Money',
  statut TEXT DEFAULT 'paye',
  reference TEXT,
  ticket_ids INTEGER[],
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS config (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

INSERT INTO config (key, value) VALUES ('admin_password', 'admin2026')
ON CONFLICT (key) DO NOTHING;
