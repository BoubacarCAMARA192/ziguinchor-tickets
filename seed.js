const { getDb, hashPassword } = require('./db');

function d(offset) {
  const dt = new Date();
  dt.setDate(dt.getDate() + offset);
  return dt.toISOString().split('T')[0];
}

async function seed() {
  const db = await getDb();

  if (process.env.DATABASE_URL) {
    const stades = await db.stades.getAll();
    if (stades.length) {
      console.log('Base deja initialisee.');
      return;
    }

    const s1 = await db.stades.create({ nom: 'Stade Aline Sitoe Diatta', ville: 'Ziguinchor' });
    const s2 = await db.stades.create({ nom: 'Stade Nema', ville: 'Ziguinchor' });
    const s3 = await db.stades.create({ nom: 'Salle de sport Ziguinchor', ville: 'Ziguinchor' });

    await db.clubs.create({ nom: 'Casa Sports', discipline: 'Football', competition: 'Ligue 1' });
    await db.clubs.create({ nom: 'Ligue Regionale de Basketball', discipline: 'Basketball', competition: 'Championnat regional' });
    await db.clubs.create({ nom: 'Comite Navetanes Ziguinchor', discipline: 'Football', competition: 'Navetanes' });

    const matchData = [
      { discipline: 'Football', competition: 'Ligue 1', equipeA: 'Casa Sports', equipeB: 'Jaraaf', stadeId: s1.id, date: d(3), heure: '16:30', prixSigne: 1000, prixLoge: 1500, placesSigne: 500, placesLoge: 100 },
      { discipline: 'Football', competition: 'Navetanes', equipeA: 'ASC Kandialang', equipeB: 'ASC Boucotte', stadeId: s2.id, date: d(5), heure: '17:00', prixSigne: 1000, prixLoge: 1500, placesSigne: 300, placesLoge: 50 },
      { discipline: 'Basketball', competition: 'Championnat regional', equipeA: 'UGB', equipeB: 'DUC', categorie: 'Messieurs', stadeId: s3.id, date: d(2), heure: '18:00', prixSigne: 1000, prixLoge: 1500, placesSigne: 200, placesLoge: 40 },
      { discipline: 'Volleyball', competition: 'Division 1', categorie: 'Dames - D1', stadeId: s3.id, date: d(4), heure: '19:00', prixSigne: 1000, prixLoge: 1500, placesSigne: 150, placesLoge: 30 },
      { discipline: 'Football', competition: 'Ligue 2', equipeA: 'AS Douanes', equipeB: 'Guediawaye FC', stadeId: s1.id, date: d(7), heure: '16:00', prixSigne: 1000, prixLoge: 1500, placesSigne: 500, placesLoge: 100 }
    ];
    for (const m of matchData) await db.matchs.create(m);

    const existing = await db.users.findByEmail('demo@zig.sn');
    if (!existing) {
      await db.users.register({ nom: 'Spectateur Demo', telephone: '770000000', email: 'demo@zig.sn', password: 'demo123' });
    }
  } else {
    const fs = require('fs');
    const path = require('path');
    const DATA_DIR = path.join(__dirname, 'data');
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

    function reset(name, data) {
      fs.writeFileSync(path.join(DATA_DIR, name), JSON.stringify(data, null, 2), 'utf8');
    }

    reset('config.json', { adminPassword: 'admin2026' });
    reset('stades.json', [
      { id: 1, nom: 'Stade Aline Sitoe Diatta', ville: 'Ziguinchor', createdAt: new Date().toISOString() },
      { id: 2, nom: 'Stade Nema', ville: 'Ziguinchor', createdAt: new Date().toISOString() },
      { id: 3, nom: 'Salle de sport Ziguinchor', ville: 'Ziguinchor', createdAt: new Date().toISOString() }
    ]);
    reset('clubs.json', [
      { id: 1, nom: 'Casa Sports', discipline: 'Football', competition: 'Ligue 1', createdAt: new Date().toISOString() },
      { id: 2, nom: 'Ligue Regionale de Basketball', discipline: 'Basketball', competition: 'Championnat regional', createdAt: new Date().toISOString() },
      { id: 3, nom: 'Comite Navetanes Ziguinchor', discipline: 'Football', competition: 'Navetanes', createdAt: new Date().toISOString() }
    ]);
    reset('matchs.json', [
      { id: 101, discipline: 'Football', competition: 'Ligue 1', equipeA: 'Casa Sports', equipeB: 'Jaraaf', categorie: '', stadeId: 1, date: d(3), heure: '16:30', prixSigne: 1000, prixLoge: 1500, placesSigne: 500, placesLoge: 100, createdAt: new Date().toISOString() },
      { id: 102, discipline: 'Football', competition: 'Navetanes', equipeA: 'ASC Kandialang', equipeB: 'ASC Boucotte', categorie: '', stadeId: 2, date: d(5), heure: '17:00', prixSigne: 1000, prixLoge: 1500, placesSigne: 300, placesLoge: 50, createdAt: new Date().toISOString() },
      { id: 103, discipline: 'Basketball', competition: 'Championnat regional', equipeA: 'UGB', equipeB: 'DUC', categorie: 'Messieurs', stadeId: 3, date: d(2), heure: '18:00', prixSigne: 1000, prixLoge: 1500, placesSigne: 200, placesLoge: 40, createdAt: new Date().toISOString() },
      { id: 104, discipline: 'Volleyball', competition: 'Division 1', equipeA: '', equipeB: '', categorie: 'Dames - D1', stadeId: 3, date: d(4), heure: '19:00', prixSigne: 1000, prixLoge: 1500, placesSigne: 150, placesLoge: 30, createdAt: new Date().toISOString() },
      { id: 105, discipline: 'Football', competition: 'Ligue 2', equipeA: 'AS Douanes', equipeB: 'Guediawaye FC', categorie: '', stadeId: 1, date: d(7), heure: '16:00', prixSigne: 1000, prixLoge: 1500, placesSigne: 500, placesLoge: 100, createdAt: new Date().toISOString() }
    ]);

    if (!fs.existsSync(path.join(DATA_DIR, 'users.json'))) reset('users.json', []);
    if (!fs.existsSync(path.join(DATA_DIR, 'tickets.json'))) reset('tickets.json', []);
    if (!fs.existsSync(path.join(DATA_DIR, 'transactions.json'))) reset('transactions.json', []);

    const users = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'users.json'), 'utf8'));
    if (!users.find(u => u.email === 'demo@zig.sn')) {
      users.push({
        id: 999, nom: 'Spectateur Demo', telephone: '770000000',
        email: 'demo@zig.sn', password: hashPassword('demo123'),
        createdAt: new Date().toISOString()
      });
      reset('users.json', users);
    }
  }

  console.log('Donnees de demonstration creees.');
  console.log('  Admin  : mot de passe = admin2026');
  console.log('  Client : demo@zig.sn / demo123');
}

seed().catch(err => { console.error('Erreur seed:', err); process.exit(1); });
