const express = require('express');
const path = require('path');
const crypto = require('crypto');
const { getDb } = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.static(__dirname));

// ---------- Auth admin ----------
const validTokens = new Set();

function generateToken() {
  return crypto.randomBytes(24).toString('hex');
}

function requireAdmin(req, res, next) {
  const token = req.headers['x-admin-token'];
  if (!token || !validTokens.has(token)) {
    return res.status(401).json({ error: 'Non autorise' });
  }
  next();
}

app.post('/api/admin/login', async (req, res) => {
  const { password } = req.body || {};
  if (!password) return res.status(400).json({ error: 'Mot de passe requis' });
  const db = await getDb();
  const adminPwd = await db.config.getAdminPassword();
  if (password !== adminPwd) return res.status(401).json({ error: 'Mot de passe incorrect' });
  const token = generateToken();
  validTokens.add(token);
  res.json({ token, success: true });
});

// ---------- Helpers ----------
async function matchWithAvailability(m) {
  const db = await getDb();
  const stade = await db.stades.getById(m.stadeId);
  const vendusSigne = await db.tickets.countSold(m.id, 'Signe');
  const vendusLoge = await db.tickets.countSold(m.id, 'Loge');
  return {
    ...m,
    stadeNom: stade ? stade.nom : 'Stade',
    dispoSigne: Math.max(0, (m.placesSigne || 0) - vendusSigne),
    dispoLoge: Math.max(0, (m.placesLoge || 0) - vendusLoge),
    vendusSigne,
    vendusLoge
  };
}

// ---------- Utilisateurs (spectateurs) ----------
app.post('/api/register', async (req, res) => {
  const { nom, telephone, email, password } = req.body || {};
  if (!nom || !telephone || !email || !password) {
    return res.status(400).json({ error: 'nom, telephone, email et mot de passe requis' });
  }
  const db = await getDb();
  const result = await db.users.register({ nom, telephone, email, password });
  if (result.error) return res.status(409).json({ error: result.error });
  res.status(201).json(result);
});

app.post('/api/login', async (req, res) => {
  const { email, password } = req.body || {};
  const db = await getDb();
  const user = await db.users.login({ email, password });
  if (!user) return res.status(401).json({ error: 'Identifiants incorrects' });
  res.json(user);
});

// ---------- Stades ----------
app.get('/api/stades', async (req, res) => {
  const db = await getDb();
  res.json(await db.stades.getAll());
});

// ---------- Matchs (public, avec filtres) ----------
app.get('/api/matchs', async (req, res) => {
  const db = await getDb();
  const items = await db.matchs.getFiltered(req.query);
  const result = await Promise.all(items.map(matchWithAvailability));
  res.json(result);
});

app.get('/api/matchs/:id', async (req, res) => {
  const db = await getDb();
  const m = await db.matchs.getById(Number(req.params.id));
  if (!m) return res.status(404).json({ error: 'Match introuvable' });
  res.json(await matchWithAvailability(m));
});

// ---------- Reservation / achat ----------
app.post('/api/reservations', async (req, res) => {
  const { userId, matchId, zone, quantite, methode } = req.body || {};
  if (!userId || !matchId || !zone || !quantite) {
    return res.status(400).json({ error: 'userId, matchId, zone et quantite requis' });
  }
  const qte = parseInt(quantite, 10);
  if (qte < 1 || qte > 10) return res.status(400).json({ error: 'Quantite invalide (1 a 10)' });

  const db = await getDb();
  const m = await db.matchs.getById(Number(matchId));
  if (!m) return res.status(404).json({ error: 'Match introuvable' });
  if (!['Signe', 'Loge'].includes(zone)) return res.status(400).json({ error: 'Zone invalide' });

  const total = zone === 'Signe' ? (m.placesSigne || 0) : (m.placesLoge || 0);
  const vendus = await db.tickets.countSold(m.id, zone);
  if (vendus + qte > total) {
    return res.status(409).json({ error: 'Places insuffisantes', disponibles: Math.max(0, total - vendus) });
  }

  const prix = zone === 'Signe' ? m.prixSigne : m.prixLoge;
  const montant = prix * qte;

  const tx = await db.transactions.create({
    userId: Number(userId), matchId: Number(matchId), zone,
    quantite: qte, montant, methode: methode || 'Orange Money',
    statut: 'paye', reference: 'PAY-' + crypto.randomBytes(4).toString('hex').toUpperCase()
  });

  const tickets = [];
  for (let i = 0; i < qte; i++) {
    tickets.push(await db.tickets.create({
      code: db.ticketCode(),
      matchId: Number(matchId),
      userId: Number(userId),
      transactionId: tx.id,
      zone, prix,
      statut: 'valide',
      scannedAt: null
    }));
  }
  await db.transactions.update(tx.id, { ticketIds: tickets.map(t => t.id) });

  res.status(201).json({ transaction: tx, tickets, montant });
});

// ---------- Tickets ----------
app.get('/api/tickets/:code', async (req, res) => {
  const db = await getDb();
  const t = await db.tickets.getByCode(req.params.code);
  if (!t) return res.status(404).json({ error: 'Ticket introuvable' });
  const m = await db.matchs.getById(t.matchId);
  const stade = m ? await db.stades.getById(m.stadeId) : null;
  res.json({ ...t, match: m, stade });
});

app.get('/api/my-tickets', async (req, res) => {
  const { userId } = req.query;
  if (!userId) return res.status(400).json({ error: 'userId requis' });
  const db = await getDb();
  const tickets = await db.tickets.getByUser(userId);
  const enriched = await Promise.all(tickets.map(async (t) => {
    const m = await db.matchs.getById(t.matchId);
    const stade = m ? await db.stades.getById(m.stadeId) : null;
    return { ...t, match: m, stade };
  }));
  res.json(enriched);
});

// ---------- Controle d'acces (scan) ----------
app.post('/api/scan', async (req, res) => {
  const { code } = req.body || {};
  if (!code) return res.status(400).json({ error: 'Code requis' });
  const db = await getDb();
  const result = await db.tickets.scan(code.trim());
  if (!result.ok && result.reason === 'introuvable') {
    return res.status(404).json({ ok: false, message: 'Ticket INVALIDE - introuvable' });
  }
  if (!result.ok && result.reason === 'deja_scanne') {
    const m = await db.matchs.getById(result.ticket.matchId);
    return res.status(409).json({
      ok: false, message: 'Ticket DEJA UTILISE',
      ticket: result.ticket, match: m
    });
  }
  const m = await db.matchs.getById(result.ticket.matchId);
  res.json({ ok: true, message: 'Acces AUTORISE', ticket: result.ticket, match: m });
});

app.get('/api/scan/stats', async (req, res) => {
  const { matchId } = req.query;
  if (!matchId) return res.status(400).json({ error: 'matchId requis' });
  const db = await getDb();
  const tickets = await db.tickets.getByMatch(matchId);
  const entres = tickets.filter(t => t.statut === 'scanne');
  res.json({
    total: tickets.length,
    entres: entres.length,
    entresSigne: entres.filter(t => t.zone === 'Signe').length,
    entresLoge: entres.filter(t => t.zone === 'Loge').length
  });
});

// ================= ADMIN / BACK-OFFICE =================

app.post('/api/admin/stades', requireAdmin, async (req, res) => {
  const { nom, ville } = req.body || {};
  if (!nom) return res.status(400).json({ error: 'nom requis' });
  const db = await getDb();
  res.status(201).json(await db.stades.create({ nom, ville: ville || 'Ziguinchor' }));
});

app.put('/api/admin/stades/:id', requireAdmin, async (req, res) => {
  const db = await getDb();
  const u = await db.stades.update(Number(req.params.id), req.body);
  if (!u) return res.status(404).json({ error: 'Stade introuvable' });
  res.json(u);
});

app.delete('/api/admin/stades/:id', requireAdmin, async (req, res) => {
  const db = await getDb();
  const ok = await db.stades.delete(Number(req.params.id));
  if (ok) return res.json({ success: true });
  res.status(404).json({ error: 'Stade introuvable' });
});

app.get('/api/admin/clubs', requireAdmin, async (req, res) => {
  const db = await getDb();
  res.json(await db.clubs.getAll());
});

app.post('/api/admin/clubs', requireAdmin, async (req, res) => {
  const { nom, discipline, competition } = req.body || {};
  if (!nom) return res.status(400).json({ error: 'nom requis' });
  const db = await getDb();
  res.status(201).json(await db.clubs.create({ nom, discipline: discipline || '', competition: competition || '' }));
});

app.delete('/api/admin/clubs/:id', requireAdmin, async (req, res) => {
  const db = await getDb();
  const ok = await db.clubs.delete(Number(req.params.id));
  if (ok) return res.json({ success: true });
  res.status(404).json({ error: 'Club introuvable' });
});

app.post('/api/admin/matchs', requireAdmin, async (req, res) => {
  const b = req.body || {};
  if (!b.discipline || !b.competition || !b.stadeId || !b.date || !b.heure) {
    return res.status(400).json({ error: 'discipline, competition, stade, date et heure requis' });
  }
  const db = await getDb();
  const item = await db.matchs.create({
    discipline: b.discipline,
    competition: b.competition,
    equipeA: b.equipeA || '',
    equipeB: b.equipeB || '',
    categorie: b.categorie || '',
    stadeId: Number(b.stadeId),
    date: b.date,
    heure: b.heure,
    prixSigne: Number(b.prixSigne) || 1000,
    prixLoge: Number(b.prixLoge) || 1500,
    placesSigne: Number(b.placesSigne) || 0,
    placesLoge: Number(b.placesLoge) || 0
  });
  res.status(201).json(item);
});

app.put('/api/admin/matchs/:id', requireAdmin, async (req, res) => {
  const b = req.body || {};
  const data = {};
  ['discipline', 'competition', 'equipeA', 'equipeB', 'categorie', 'date', 'heure'].forEach(k => {
    if (b[k] !== undefined) data[k] = b[k];
  });
  ['stadeId', 'prixSigne', 'prixLoge', 'placesSigne', 'placesLoge'].forEach(k => {
    if (b[k] !== undefined) data[k] = Number(b[k]);
  });
  const db = await getDb();
  const u = await db.matchs.update(Number(req.params.id), data);
  if (!u) return res.status(404).json({ error: 'Match introuvable' });
  res.json(u);
});

app.delete('/api/admin/matchs/:id', requireAdmin, async (req, res) => {
  const db = await getDb();
  const ok = await db.matchs.delete(Number(req.params.id));
  if (ok) return res.json({ success: true });
  res.status(404).json({ error: 'Match introuvable' });
});

app.get('/api/admin/users', requireAdmin, async (req, res) => {
  const db = await getDb();
  const users = await db.users.getAll();
  res.json(users.map(({ password, ...u }) => u));
});

app.get('/api/admin/transactions', requireAdmin, async (req, res) => {
  const db = await getDb();
  const tx = await db.transactions.getAll();
  res.json(tx.sort((a, b) => b.id - a.id));
});

app.get('/api/admin/stats', requireAdmin, async (req, res) => {
  const db = await getDb();
  const matchs = await db.matchs.getAll();
  const tickets = await db.tickets.getAll();
  const tx = await db.transactions.getAll();
  const recetteTotale = tx.reduce((s, t) => s + (t.montant || 0), 0);

  const parMatch = matchs.map(m => {
    const t = tickets.filter(x => x.matchId === m.id);
    const capacite = (m.placesSigne || 0) + (m.placesLoge || 0);
    const recette = t.reduce((s, x) => s + (x.prix || 0), 0);
    return {
      id: m.id,
      libelle: (m.equipeA && m.equipeB) ? `${m.equipeA} vs ${m.equipeB}` : (m.categorie || m.competition),
      discipline: m.discipline,
      competition: m.competition,
      date: m.date,
      vendus: t.length,
      capacite,
      remplissage: capacite ? Math.round((t.length / capacite) * 100) : 0,
      recette
    };
  });

  const parCompetition = {};
  parMatch.forEach(m => {
    if (!parCompetition[m.competition]) parCompetition[m.competition] = { competition: m.competition, vendus: 0, recette: 0 };
    parCompetition[m.competition].vendus += m.vendus;
    parCompetition[m.competition].recette += m.recette;
  });

  res.json({
    totalMatchs: matchs.length,
    totalTickets: tickets.length,
    totalUsers: (await db.users.getAll()).length,
    ticketsScannes: tickets.filter(t => t.statut === 'scanne').length,
    recetteTotale,
    parMatch: parMatch.sort((a, b) => (a.date || '').localeCompare(b.date || '')),
    parCompetition: Object.values(parCompetition)
  });
});

app.get('/api/health', (req, res) => {
  res.json({ status: 'healthy', service: 'Ziguinchor Tickets', ville: 'Ziguinchor' });
});

// ---------- Init et demarrage ----------
async function start() {
  const db = await getDb();
  console.log('Base de donnees initialisee.');

  app.listen(PORT, () => {
    console.log(`
  =====================================================
    Plateforme de tickets - Ziguinchor
    Serveur lance sur http://localhost:${PORT}
    Public   : http://localhost:${PORT}/
    Admin    : http://localhost:${PORT}/admin.html
    Controle : http://localhost:${PORT}/scan.html
  =====================================================
    `);
  });
}

start().catch(err => {
  console.error('Erreur au demarrage:', err);
  process.exit(1);
});
