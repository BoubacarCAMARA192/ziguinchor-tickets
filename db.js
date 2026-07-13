const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA_DIR = path.join(__dirname, 'data');
const USE_PG = !!process.env.DATABASE_URL;

function toCamel(row) {
  if (!row) return null;
  const o = {};
  for (const [k, v] of Object.entries(row)) {
    o[k.replace(/_([a-z])/g, (_, c) => c.toUpperCase())] = v;
  }
  return o;
}

function toCamelAll(rows) {
  return rows.map(toCamel);
}

function toSnake(obj) {
  const o = {};
  for (const [k, v] of Object.entries(obj)) {
    if (k === 'id') { o.id = v; continue; }
    o[k.replace(/[A-Z]/g, c => '_' + c.toLowerCase())] = v;
  }
  return o;
}

// =================== PostgreSQL implementation ===================

function pgPool() {
  if (!pgPool._pool) {
    const { Pool } = require('pg');
    pgPool._pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
  }
  return pgPool._pool;
}

async function pgQuery(text, params) {
  const client = await pgPool().connect();
  try {
    const r = await client.query(text, params);
    return r;
  } finally {
    client.release();
  }
}

async function pgRunMigration() {
  const sql = fs.readFileSync(path.join(__dirname, 'db', 'schema.sql'), 'utf8');
  const statements = sql.split(';').filter(s => s.trim());
  const client = await pgPool().connect();
  try {
    for (const stmt of statements) {
      if (stmt.trim()) await client.query(stmt);
    }
    console.log('Migration PostgreSQL terminee.');
  } finally {
    client.release();
  }
}

function pgCollection(table, columns) {
  const colList = columns.join(', ');
  const placeholders = columns.map((_, i) => '$' + (i + 2)).join(', ');
  const setClauses = columns.map((c, i) => c + ' = $' + (i + 2)).join(', ');

  return {
    async getAll() {
      const r = await pgQuery('SELECT * FROM ' + table + ' ORDER BY id');
      return toCamelAll(r.rows);
    },
    async getById(id) {
      const r = await pgQuery('SELECT * FROM ' + table + ' WHERE id = $1', [id]);
      return toCamel(r.rows[0]) || null;
    },
    async create(data) {
      const row = toSnake(data);
      const keys = Object.keys(row).filter(k => k !== 'id');
      const vals = keys.map(k => row[k]);
      const cols = keys.join(', ');
      const phs = keys.map((_, i) => '$' + (i + 1)).join(', ');
      const r = await pgQuery('INSERT INTO ' + table + ' (' + cols + ', created_at) VALUES (' + phs + ', NOW()) RETURNING *', vals);
      return toCamel(r.rows[0]);
    },
    async update(id, data) {
      const row = toSnake(data);
      const keys = Object.keys(row).filter(k => k !== 'id' && row[k] !== undefined);
      if (!keys.length) return this.getById(id);
      const vals = keys.map(k => row[k]);
      const sets = keys.map((k, i) => k + ' = $' + (i + 2)).join(', ');
      const r = await pgQuery('UPDATE ' + table + ' SET ' + sets + ' WHERE id = $1 RETURNING *', [id, ...vals]);
      return toCamel(r.rows[0]) || null;
    },
    async delete(id) {
      const r = await pgQuery('DELETE FROM ' + table + ' WHERE id = $1', [id]);
      return r.rowCount > 0;
    }
  };
}

// =================== Local JSON implementation ===================

function ensureDir() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
}

function readFile(name, fallback) {
  ensureDir();
  const fp = path.join(DATA_DIR, name);
  if (!fs.existsSync(fp)) {
    fs.writeFileSync(fp, JSON.stringify(fallback, null, 2), 'utf8');
    return fallback;
  }
  try {
    return JSON.parse(fs.readFileSync(fp, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeFile(name, data) {
  ensureDir();
  fs.writeFileSync(path.join(DATA_DIR, name), JSON.stringify(data, null, 2), 'utf8');
}

function hashPassword(pwd) {
  return crypto.createHash('sha256').update(String(pwd)).digest('hex');
}

function newId() {
  return Date.now() + Math.floor(Math.random() * 10000);
}

function ticketCode() {
  return 'ZIG-' + crypto.randomBytes(6).toString('hex').toUpperCase();
}

function jsonCollection(file) {
  return {
    getAll() { return readFile(file, []); },
    getById(id) { return readFile(file, []).find(x => x.id === id) || null; },
    create(data) {
      const items = readFile(file, []);
      const item = { id: newId(), ...data, createdAt: new Date().toISOString() };
      items.push(item);
      writeFile(file, items);
      return item;
    },
    update(id, data) {
      const items = readFile(file, []);
      const idx = items.findIndex(x => x.id === id);
      if (idx === -1) return null;
      Object.assign(items[idx], data, { id: items[idx].id });
      writeFile(file, items);
      return items[idx];
    },
    delete(id) {
      const items = readFile(file, []);
      const idx = items.findIndex(x => x.id === id);
      if (idx === -1) return false;
      items.splice(idx, 1);
      writeFile(file, items);
      return true;
    }
  };
}

// =================== Build db object ===================

async function buildDb() {
  if (USE_PG) {
    await pgRunMigration();
    return buildPgDb();
  }
  return buildLocalDb();
}

function buildLocalDb() {
  return {
    stades: jsonCollection('stades.json'),
    clubs: jsonCollection('clubs.json'),

    matchs: {
      ...jsonCollection('matchs.json'),
      getFiltered(filters = {}) {
        let items = readFile('matchs.json', []);
        if (filters.discipline) items = items.filter(m => m.discipline === filters.discipline);
        if (filters.competition) items = items.filter(m => m.competition === filters.competition);
        if (filters.stadeId) items = items.filter(m => m.stadeId === Number(filters.stadeId));
        if (filters.date) items = items.filter(m => m.date === filters.date);
        return items.sort((a, b) => (a.date + a.heure).localeCompare(b.date + b.heure));
      }
    },

    users: {
      ...jsonCollection('users.json'),
      findByEmail(email) {
        return readFile('users.json', []).find(u => u.email.toLowerCase() === String(email).toLowerCase()) || null;
      },
      register({ nom, telephone, email, password }) {
        const users = readFile('users.json', []);
        if (users.find(u => u.email.toLowerCase() === String(email).toLowerCase())) {
          return { error: 'Un compte existe deja avec cet email' };
        }
        const user = {
          id: newId(), nom, telephone, email,
          password: hashPassword(password),
          createdAt: new Date().toISOString()
        };
        users.push(user);
        writeFile('users.json', users);
        const { password: _p, ...safe } = user;
        return safe;
      },
      login({ email, password }) {
        const user = readFile('users.json', []).find(u => u.email.toLowerCase() === String(email).toLowerCase());
        if (!user || user.password !== hashPassword(password)) return null;
        const { password: _p, ...safe } = user;
        return safe;
      }
    },

    tickets: {
      ...jsonCollection('tickets.json'),
      getByCode(code) {
        return readFile('tickets.json', []).find(t => t.code === code) || null;
      },
      getByUser(userId) {
        return readFile('tickets.json', []).filter(t => t.userId === Number(userId));
      },
      getByMatch(matchId) {
        return readFile('tickets.json', []).filter(t => t.matchId === Number(matchId));
      },
      countSold(matchId, zone) {
        return readFile('tickets.json', []).filter(t =>
          t.matchId === Number(matchId) && t.zone === zone).length;
      },
      scan(code) {
        const items = readFile('tickets.json', []);
        const idx = items.findIndex(t => t.code === code);
        if (idx === -1) return { ok: false, reason: 'introuvable' };
        if (items[idx].statut === 'scanne') {
          return { ok: false, reason: 'deja_scanne', ticket: items[idx] };
        }
        items[idx].statut = 'scanne';
        items[idx].scannedAt = new Date().toISOString();
        writeFile('tickets.json', items);
        return { ok: true, ticket: items[idx] };
      }
    },

    transactions: jsonCollection('transactions.json'),

    config: {
      get() {
        return readFile('config.json', { adminPassword: 'admin2026' });
      },
      getAdminPassword() {
        return this.get().adminPassword || 'admin2026';
      }
    },

    ticketCode,
    hashPassword
  };
}

function buildPgDb() {
  const stades = pgCollection('stades', ['nom', 'ville']);
  const clubs = pgCollection('clubs', ['nom', 'discipline', 'competition']);
  const matchsTable = 'matchs';
  const ticketsTable = 'tickets';
  const usersTable = 'users';
  const txTable = 'transactions';

  const matchs = {
    ...pgCollection(matchsTable, ['discipline', 'competition', 'equipe_a', 'equipe_b', 'categorie', 'stade_id', 'date', 'heure', 'prix_signe', 'prix_loge', 'places_signe', 'places_loge']),
    async getFiltered(filters = {}) {
      let sql = 'SELECT * FROM ' + matchsTable + ' WHERE 1=1';
      const params = [];
      let idx = 1;
      if (filters.discipline) { sql += ' AND discipline = $' + idx++; params.push(filters.discipline); }
      if (filters.competition) { sql += ' AND competition = $' + idx++; params.push(filters.competition); }
      if (filters.stadeId) { sql += ' AND stade_id = $' + idx++; params.push(Number(filters.stadeId)); }
      if (filters.date) { sql += ' AND date = $' + idx++; params.push(filters.date); }
      sql += ' ORDER BY date, heure';
      const r = await pgQuery(sql, params);
      return toCamelAll(r.rows);
    }
  };

  const users = {
    ...pgCollection(usersTable, ['nom', 'telephone', 'email', 'password']),
    async findByEmail(email) {
      const r = await pgQuery('SELECT * FROM ' + usersTable + ' WHERE LOWER(email) = LOWER($1)', [email]);
      return toCamel(r.rows[0]) || null;
    },
    async register({ nom, telephone, email, password }) {
      const existing = await pgQuery('SELECT id FROM ' + usersTable + ' WHERE LOWER(email) = LOWER($1)', [email]);
      if (existing.rows.length) return { error: 'Un compte existe deja avec cet email' };
      const r = await pgQuery('INSERT INTO ' + usersTable + ' (nom, telephone, email, password, created_at) VALUES ($1, $2, $3, $4, NOW()) RETURNING id, nom, telephone, email, created_at',
        [nom, telephone, email, hashPassword(password)]);
      return r.rows[0];
    },
    async login({ email, password }) {
      const r = await pgQuery('SELECT * FROM ' + usersTable + ' WHERE LOWER(email) = LOWER($1)', [email]);
      const user = r.rows[0];
      if (!user || user.password !== hashPassword(password)) return null;
      const { password: _p, ...safe } = user;
      return toCamel(safe);
    }
  };

  const tickets = {
    ...pgCollection(ticketsTable, ['code', 'match_id', 'user_id', 'transaction_id', 'zone', 'prix', 'statut', 'scanned_at']),
    async getByCode(code) {
      const r = await pgQuery('SELECT * FROM ' + ticketsTable + ' WHERE code = $1', [code]);
      return toCamel(r.rows[0]) || null;
    },
    async getByUser(userId) {
      const r = await pgQuery('SELECT * FROM ' + ticketsTable + ' WHERE user_id = $1', [userId]);
      return toCamelAll(r.rows);
    },
    async getByMatch(matchId) {
      const r = await pgQuery('SELECT * FROM ' + ticketsTable + ' WHERE match_id = $1', [matchId]);
      return toCamelAll(r.rows);
    },
    async countSold(matchId, zone) {
      const r = await pgQuery('SELECT COUNT(*) as c FROM ' + ticketsTable + ' WHERE match_id = $1 AND zone = $2', [matchId, zone]);
      return parseInt(r.rows[0].c, 10);
    },
    async scan(code) {
      const r = await pgQuery('SELECT * FROM ' + ticketsTable + ' WHERE code = $1', [code]);
      if (!r.rows.length) return { ok: false, reason: 'introuvable' };
      const t = r.rows[0];
      if (t.statut === 'scanne') {
        return { ok: false, reason: 'deja_scanne', ticket: toCamel(t) };
      }
      const u = await pgQuery('UPDATE ' + ticketsTable + ' SET statut = $1, scanned_at = NOW() WHERE id = $2 RETURNING *', ['scanne', t.id]);
      return { ok: true, ticket: toCamel(u.rows[0]) };
    }
  };

  const transactions = {
    ...pgCollection(txTable, ['user_id', 'match_id', 'zone', 'quantite', 'montant', 'methode', 'statut', 'reference', 'ticket_ids'])
  };

  return {
    stades, clubs, matchs, users, tickets, transactions,
    config: {
      async get() {
        const r = await pgQuery("SELECT value FROM config WHERE key = 'admin_password'");
        return { adminPassword: r.rows.length ? r.rows[0].value : 'admin2026' };
      },
      async getAdminPassword() {
        const c = await this.get();
        return c.adminPassword || 'admin2026';
      }
    },
    ticketCode,
    hashPassword
  };
}

let dbInstance = null;

async function getDb() {
  if (!dbInstance) dbInstance = await buildDb();
  return dbInstance;
}

module.exports = { getDb, buildDb, buildLocalDb, buildPgDb, ticketCode, hashPassword };
