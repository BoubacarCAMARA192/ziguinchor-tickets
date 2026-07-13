let token = sessionStorage.getItem('adminToken') || null;
let stades = [];

const $ = id => document.getElementById(id);
const money = n => (n || 0).toLocaleString('fr-FR') + ' FCFA';

function api(p, opts = {}) {
  opts.headers = Object.assign({ 'Content-Type': 'application/json', 'x-admin-token': token }, opts.headers || {});
  return fetch('/api' + p, opts).then(async r => {
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw data;
    return data;
  });
}

// ---------- Login ----------
$('loginBtn').onclick = async () => {
  try {
    const r = await fetch('/api/admin/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: $('adminPass').value })
    }).then(x => x.json());
    if (!r.token) throw r;
    token = r.token; sessionStorage.setItem('adminToken', token);
    showApp();
  } catch (err) {
    $('loginAlert').innerHTML = '<div class="alert err">' + (err.error || 'Erreur') + '</div>';
  }
};
$('logoutBtn').onclick = () => { token = null; sessionStorage.removeItem('adminToken'); location.reload(); };

function showApp() {
  $('loginView').style.display = 'none';
  $('appView').style.display = 'block';
  $('logoutBtn').style.display = 'inline-block';
  loadAll();
}

// ---------- Tabs ----------
document.querySelectorAll('.tab').forEach(t => t.onclick = () => {
  document.querySelectorAll('.tab').forEach(x => x.classList.remove('active'));
  document.querySelectorAll('.section').forEach(x => x.classList.remove('active'));
  t.classList.add('active');
  $('s-' + t.dataset.tab).classList.add('active');
});

document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => $(b.dataset.close).classList.remove('open'));

// ---------- Load all ----------
async function loadAll() {
  await loadStades();
  await Promise.all([loadStats(), loadMatchs(), loadStadesTable(), loadClubs(), loadTx(), loadUsers()]);
}

async function loadStades() {
  stades = await fetch('/api/stades').then(r => r.json());
  const sel = $('mStade');
  sel.innerHTML = stades.map(s => `<option value="${s.id}">${s.nom}</option>`).join('');
}

// ---------- Dashboard ----------
async function loadStats() {
  const s = await api('/admin/stats');
  $('statGrid').innerHTML = [
    ['Matchs programmes', s.totalMatchs],
    ['Tickets vendus', s.totalTickets],
    ['Recette totale', money(s.recetteTotale)],
    ['Tickets scannes', s.ticketsScannes],
    ['Spectateurs', s.totalUsers]
  ].map(([l, n]) => `<div class="stat"><div class="n">${n}</div><div class="l">${l}</div></div>`).join('');

  $('matchStats').innerHTML = s.parMatch.length ? s.parMatch.map(m => `
    <div class="card" style="padding:14px; margin-bottom:10px;">
      <div style="display:flex; justify-content:space-between; flex-wrap:wrap; gap:6px;">
        <strong>${m.libelle}</strong>
        <span class="badge">${m.discipline} - ${m.competition}</span>
      </div>
      <div style="font-size:13px; color:var(--muted); margin:6px 0;">${m.date} &bull; ${m.vendus}/${m.capacite} places &bull; ${money(m.recette)}</div>
      <div class="bar"><div style="width:${m.remplissage}%;"></div></div>
      <div style="font-size:12px; color:var(--muted); margin-top:4px;">Remplissage : ${m.remplissage}%</div>
    </div>`).join('') : '<p style="color:var(--muted)">Aucun match.</p>';

  $('compTable').innerHTML = '<tr><th>Competition</th><th>Tickets</th><th>Recette</th></tr>' +
    (s.parCompetition.length ? s.parCompetition.map(c => `<tr><td>${c.competition}</td><td>${c.vendus}</td><td>${money(c.recette)}</td></tr>`).join('') : '<tr><td colspan="3">Aucune donnee</td></tr>');
}

// ---------- Matchs ----------
let matchsCache = [];
async function loadMatchs() {
  matchsCache = await fetch('/api/matchs').then(r => r.json());
  $('matchTable').innerHTML = '<tr><th>Discipline</th><th>Match</th><th>Competition</th><th>Stade</th><th>Date</th><th>Signe</th><th>Loge</th><th></th></tr>' +
    (matchsCache.length ? matchsCache.map(m => {
      const titre = (m.equipeA && m.equipeB) ? `${m.equipeA} vs ${m.equipeB}` : (m.categorie || '-');
      return `<tr>
        <td>${m.discipline}</td><td>${titre}</td><td>${m.competition}</td>
        <td>${m.stadeNom}</td><td>${m.date} ${m.heure}</td>
        <td>${m.dispoSigne}/${m.placesSigne}<br><small>${money(m.prixSigne)}</small></td>
        <td>${m.dispoLoge}/${m.placesLoge}<br><small>${money(m.prixLoge)}</small></td>
        <td style="white-space:nowrap;">
          <button class="btn ghost" style="padding:5px 10px;" onclick="editMatch(${m.id})">Modif.</button>
          <button class="btn danger" style="padding:5px 10px;" onclick="delMatch(${m.id})">Suppr.</button>
        </td></tr>`;
    }).join('') : '<tr><td colspan="8">Aucun match.</td></tr>');
}
window.openMatchForm = () => {
  $('matchFormTitle').textContent = 'Nouveau match';
  $('matchAlert').innerHTML = '';
  ['mId', 'mEqA', 'mEqB', 'mCat', 'mDate', 'mHeure'].forEach(id => $(id).value = '');
  $('mDisc').value = 'Football'; $('mComp').value = '';
  $('mPxS').value = 1000; $('mPxL').value = 1500; $('mPlS').value = 500; $('mPlL').value = 100;
  $('matchModal').classList.add('open');
};
window.editMatch = (id) => {
  const m = matchsCache.find(x => x.id === id);
  if (!m) return;
  $('matchFormTitle').textContent = 'Modifier le match';
  $('matchAlert').innerHTML = '';
  $('mId').value = m.id; $('mDisc').value = m.discipline; $('mComp').value = m.competition;
  $('mEqA').value = m.equipeA || ''; $('mEqB').value = m.equipeB || ''; $('mCat').value = m.categorie || '';
  $('mStade').value = m.stadeId; $('mDate').value = m.date; $('mHeure').value = m.heure;
  $('mPxS').value = m.prixSigne; $('mPxL').value = m.prixLoge; $('mPlS').value = m.placesSigne; $('mPlL').value = m.placesLoge;
  $('matchModal').classList.add('open');
};
$('matchSave').onclick = async () => {
  const body = {
    discipline: $('mDisc').value, competition: $('mComp').value,
    equipeA: $('mEqA').value, equipeB: $('mEqB').value, categorie: $('mCat').value,
    stadeId: $('mStade').value, date: $('mDate').value, heure: $('mHeure').value,
    prixSigne: $('mPxS').value, prixLoge: $('mPxL').value,
    placesSigne: $('mPlS').value, placesLoge: $('mPlL').value
  };
  const id = $('mId').value;
  try {
    if (id) await api('/admin/matchs/' + id, { method: 'PUT', body: JSON.stringify(body) });
    else await api('/admin/matchs', { method: 'POST', body: JSON.stringify(body) });
    $('matchModal').classList.remove('open');
    loadMatchs(); loadStats();
  } catch (err) {
    $('matchAlert').innerHTML = '<div class="alert err">' + (err.error || 'Erreur') + '</div>';
  }
};
window.delMatch = async (id) => {
  if (!confirm('Supprimer ce match ?')) return;
  await api('/admin/matchs/' + id, { method: 'DELETE' });
  loadMatchs(); loadStats();
};

// ---------- Stades ----------
async function loadStadesTable() {
  const list = await fetch('/api/stades').then(r => r.json());
  $('stadeTable').innerHTML = '<tr><th>Nom</th><th>Ville</th><th></th></tr>' +
    (list.length ? list.map(s => `<tr><td>${s.nom}</td><td>${s.ville}</td>
      <td><button class="btn danger" style="padding:5px 10px;" onclick="delStade(${s.id})">Suppr.</button></td></tr>`).join('') : '<tr><td colspan="3">Aucun stade.</td></tr>');
}
window.addStade = async () => {
  if (!$('stNom').value.trim()) return;
  await api('/admin/stades', { method: 'POST', body: JSON.stringify({ nom: $('stNom').value.trim(), ville: $('stVille').value.trim() }) });
  $('stNom').value = ''; loadStadesTable(); loadStades();
};
window.delStade = async (id) => {
  if (!confirm('Supprimer ce stade ?')) return;
  await api('/admin/stades/' + id, { method: 'DELETE' });
  loadStadesTable(); loadStades();
};

// ---------- Clubs ----------
async function loadClubs() {
  const list = await api('/admin/clubs');
  $('clubTable').innerHTML = '<tr><th>Nom</th><th>Discipline</th><th>Competition</th><th></th></tr>' +
    (list.length ? list.map(c => `<tr><td>${c.nom}</td><td>${c.discipline || '-'}</td><td>${c.competition || '-'}</td>
      <td><button class="btn danger" style="padding:5px 10px;" onclick="delClub(${c.id})">Suppr.</button></td></tr>`).join('') : '<tr><td colspan="4">Aucun club.</td></tr>');
}
window.addClub = async () => {
  if (!$('clNom').value.trim()) return;
  await api('/admin/clubs', { method: 'POST', body: JSON.stringify({ nom: $('clNom').value.trim(), discipline: $('clDisc').value, competition: $('clComp').value.trim() }) });
  $('clNom').value = ''; $('clComp').value = ''; loadClubs();
};
window.delClub = async (id) => {
  if (!confirm('Supprimer ?')) return;
  await api('/admin/clubs/' + id, { method: 'DELETE' });
  loadClubs();
};

// ---------- Transactions ----------
async function loadTx() {
  const list = await api('/admin/transactions');
  $('txTable').innerHTML = '<tr><th>Reference</th><th>Zone</th><th>Qte</th><th>Montant</th><th>Methode</th><th>Statut</th><th>Date</th></tr>' +
    (list.length ? list.map(t => `<tr><td>${t.reference || '-'}</td><td>${t.zone}</td><td>${t.quantite}</td><td>${money(t.montant)}</td><td>${t.methode}</td><td><span class="badge dispo">${t.statut}</span></td><td>${new Date(t.createdAt).toLocaleString('fr-FR')}</td></tr>`).join('') : '<tr><td colspan="7">Aucune transaction.</td></tr>');
}

// ---------- Users ----------
async function loadUsers() {
  const list = await api('/admin/users');
  $('userTable').innerHTML = '<tr><th>Nom</th><th>Telephone</th><th>Email</th><th>Inscrit le</th></tr>' +
    (list.length ? list.map(u => `<tr><td>${u.nom}</td><td>${u.telephone}</td><td>${u.email}</td><td>${new Date(u.createdAt).toLocaleDateString('fr-FR')}</td></tr>`).join('') : '<tr><td colspan="4">Aucun utilisateur.</td></tr>');
}

// ---------- Init ----------
if (token) showApp();
