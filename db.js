const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA_DIR = path.join(__dirname, 'data');

function ensureDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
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

const collection = (file) => ({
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
});

const db = {
  stades: collection('stades.json'),
  clubs: collection('clubs.json'),

  matchs: {
    ...collection('matchs.json'),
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
    ...collection('users.json'),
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
    ...collection('tickets.json'),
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

  transactions: collection('transactions.json'),

  config: {
    get() {
      return readFile('config.json', { adminPassword: 'admin2026' });
    },
    getAdminPassword() {
      return this.get().adminPassword || 'admin2026';
    }
  }
};

db.ticketCode = ticketCode;
db.hashPassword = hashPassword;

module.exports = db;
