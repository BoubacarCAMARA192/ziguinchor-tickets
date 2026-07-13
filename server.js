const express = require('express');
const path = require('path');
const crypto = require('crypto');
const db = require('./db');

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

app.post('/api/admin/login', (req, res) => {
  const { password } = req.body || {};
  if (!password) return res.status(400).json({ error: 'Mot de passe requis' });
  if (password !== db.config.getAdminPassword()) {
    return res.status(401).json({ error: 'Mot de passe incorrect' });
  }
  const token = generateToken();
  validTokens.add(token);
  res.json({ token, success: true });
});

// ---------- Helpers ----------
function matchWithAvailability(m) {
  const stade = db.stades.getById(m.stadeId);
  const vendusSigne = db.tickets.countSold(m.id, 'Signe');
  const vendusLoge = db.tickets.countSold(m.id, 'Loge');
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
app.post('/api/register', (req, res) => {
  const { nom, telephone, email, password } = req.body || {};
  if (!nom || !telephone || !email || !password) {
    return res.status(400).json({ error: 'nom, telephone, email et mot de passe requis' });
  }
  const result = db.users.register({ nom, telephone, email, password });
  if (result.error) return res.status(409).json({ error: result.error });
  res.status(201).json(result);
});

app.post('/api/login', (req, res) => {
  const { email, password } = req.body || {};
  const user = db.users.login({ email, password });
  if (!user) return res.status(401).json({ error: 'Identifiants incorrects' });
  res.json(user);
});

// ---------- Stades ----------
app.get('/api/stades', (req, res) => {
  res.json(db.stades.getAll());
});

// ---------- Matchs (public, avec filtres) ----------
app.get('/api/matchs', (req, res) => {
  const items = db.matchs.getFiltered(req.query).map(matchWithAvailability);
  res.json(items);
});

app.get('/api/matchs/:id', (req, res) => {
  const m = db.matchs.getById(Number(req.params.id));
  if (!m) return res.status(404).json({ error: 'Match introuvable' });
  res.json(matchWithAvailability(m));
});

// ---------- Reservation / achat ----------
app.post('/api/reservations', (req, res) => {
  const { userId, matchId, zone, quantite, methode } = req.body || {};
  if (!userId || !matchId || !zone || !quantite) {
    return res.status(400).json({ error: 'userId, matchId, zone et quantite requis' });
  }
  const qte = parseInt(quantite, 10);
  if (qte < 1 || qte > 10) return res.status(400).json({ error: 'Quantite invalide (1 a 10)' });

  const m = db.matchs.getById(Number(matchId));
  if (!m) return res.status(404).json({ error: 'Match introuvable' });
  if (!['Signe', 'Loge'].includes(zone)) return res.status(400).json({ error: 'Zone invalide' });

  const total = zone === 'Signe' ? (m.placesSigne || 0) : (m.placesLoge || 0);
  const vendus = db.tickets.countSold(m.id, zone);
  if (vendus + qte > total) {
    return res.status(409).json({ error: 'Places insuffisantes', disponibles: Math.max(0, total - vendus) });
  }

  const prix = zone === 'Signe' ? m.prixSigne : m.prixLoge;
  const montant = prix * qte;

  // Paiement Mobile Money simule (validation immediate)
  const tx = db.transactions.create({
    userId: Number(userId), matchId: Number(matchId), zone,
    quantite: qte, montant, methode: methode || 'Orange Money',
    statut: 'paye', reference: 'PAY-' + crypto.randomBytes(4).toString('hex').toUpperCase()
  });

  const tickets = [];
  for (let i = 0; i < qte; i++) {
    tickets.push(db.tickets.create({
      code: db.ticketCode(),
      matchId: Number(matchId),
      userId: Number(userId),
      transactionId: tx.id,
      zone, prix,
      statut: 'valide',
      scannedAt: null
    }));
  }
  db.transactions.update(tx.id, { ticketIds: tickets.map(t => t.id) });

  res.status(201).json({ transaction: tx, tickets, montant });
});

// ---------- Tickets ----------
app.get('/api/tickets/:code', (req, res) => {
  const t = db.tickets.getByCode(req.params.code);
  if (!t) return res.status(404).json({ error: 'Ticket introuvable' });
  const m = db.matchs.getById(t.matchId);
  const stade = m ? db.stades.getById(m.stadeId) : null;
  res.json({ ...t, match: m, stade });
});

app.get('/api/my-tickets', (req, res) => {
  const { userId } = req.query;
  if (!userId) return res.status(400).json({ error: 'userId requis' });
  const tickets = db.tickets.getByUser(userId).map(t => {
    const m = db.matchs.getById(t.matchId);
    const stade = m ? db.stades.getById(m.stadeId) : null;
    return { ...t, match: m, stade };
  });
  res.json(tickets);
});

// ---------- Controle d'acces (scan) ----------
app.post('/api/scan', (req, res) => {
  const { code } = req.body || {};
  if (!code) return res.status(400).json({ error: 'Code requis' });
  const result = db.tickets.scan(code.trim());
  if (!result.ok && result.reason === 'introuvable') {
    return res.status(404).json({ ok: false, message: 'Ticket INVALIDE - introuvable' });
  }
  if (!result.ok && result.reason === 'deja_scanne') {
    const m = db.matchs.getById(result.ticket.matchId);
    return res.status(409).json({
      ok: false, message: 'Ticket DEJA UTILISE',
      ticket: result.ticket, match: m
    });
  }
  const m = db.matchs.getById(result.ticket.matchId);
  res.json({ ok: true, message: 'Acces AUTORISE', ticket: result.ticket, match: m });
});

app.get('/api/scan/stats', (req, res) => {
  const { matchId } = req.query;
  if (!matchId) return res.status(400).json({ error: 'matchId requis' });
  const tickets = db.tickets.getByMatch(matchId);
  const entres = tickets.filter(t => t.statut === 'scanne');
  res.json({
    total: tickets.length,
    entres: entres.length,
    entresSigne: entres.filter(t => t.zone === 'Signe').length,
    entresLoge: entres.filter(t => t.zone === 'Loge').length
  });
});

// ================= ADMIN / BACK-OFFICE =================

// Stades CRUD
app.post('/api/admin/stades', requireAdmin, (req, res) => {
  const { nom, ville } = req.body || {};
  if (!nom) return res.status(400).json({ error: 'nom requis' });
  res.status(201).json(db.stades.create({ nom, ville: ville || 'Ziguinchor' }));
});
app.put('/api/admin/stades/:id', requireAdmin, (req, res) => {
  const u = db.stades.update(Number(req.params.id), req.body);
  if (!u) return res.status(404).json({ error: 'Stade introuvable' });
  res.json(u);
});
app.delete('/api/admin/stades/:id', requireAdmin, (req, res) => {
  if (db.stades.delete(Number(req.params.id))) return res.json({ success: true });
  res.status(404).json({ error: 'Stade introuvable' });
});

// Clubs / organisateurs CRUD
app.get('/api/admin/clubs', requireAdmin, (req, res) => res.json(db.clubs.getAll()));
app.post('/api/admin/clubs', requireAdmin, (req, res) => {
  const { nom, discipline, competition } = req.body || {};
  if (!nom) return res.status(400).json({ error: 'nom requis' });
  res.status(201).json(db.clubs.create({ nom, discipline: discipline || '', competition: competition || '' }));
});
app.delete('/api/admin/clubs/:id', requireAdmin, (req, res) => {
  if (db.clubs.delete(Number(req.params.id))) return res.json({ success: true });
  res.status(404).json({ error: 'Club introuvable' });
});

// Matchs CRUD
app.post('/api/admin/matchs', requireAdmin, (req, res) => {
  const b = req.body || {};
  if (!b.discipline || !b.competition || !b.stadeId || !b.date || !b.heure) {
    return res.status(400).json({ error: 'discipline, competition, stade, date et heure requis' });
  }
  const item = db.matchs.create({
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
app.put('/api/admin/matchs/:id', requireAdmin, (req, res) => {
  const b = req.body || {};
  const data = {};
  ['discipline', 'competition', 'equipeA', 'equipeB', 'categorie', 'date', 'heure'].forEach(k => {
    if (b[k] !== undefined) data[k] = b[k];
  });
  ['stadeId', 'prixSigne', 'prixLoge', 'placesSigne', 'placesLoge'].forEach(k => {
    if (b[k] !== undefined) data[k] = Number(b[k]);
  });
  const u = db.matchs.update(Number(req.params.id), data);
  if (!u) return res.status(404).json({ error: 'Match introuvable' });
  res.json(u);
});
app.delete('/api/admin/matchs/:id', requireAdmin, (req, res) => {
  if (db.matchs.delete(Number(req.params.id))) return res.json({ success: true });
  res.status(404).json({ error: 'Match introuvable' });
});

// Utilisateurs
app.get('/api/admin/users', requireAdmin, (req, res) => {
  res.json(db.users.getAll().map(({ password, ...u }) => u));
});

// Transactions
app.get('/api/admin/transactions', requireAdmin, (req, res) => {
  res.json(db.transactions.getAll().sort((a, b) => b.id - a.id));
});

// Statistiques / recettes / remplissage
app.get('/api/admin/stats', requireAdmin, (req, res) => {
  const matchs = db.matchs.getAll();
  const tickets = db.tickets.getAll();
  const tx = db.transactions.getAll();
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
    totalUsers: db.users.getAll().length,
    ticketsScannes: tickets.filter(t => t.statut === 'scanne').length,
    recetteTotale,
    parMatch: parMatch.sort((a, b) => (a.date || '').localeCompare(b.date || '')),
    parCompetition: Object.values(parCompetition)
  });
});

app.get('/api/health', (req, res) => {
  res.json({ status: 'healthy', service: 'Ziguinchor Tickets', ville: 'Ziguinchor' });
});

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
