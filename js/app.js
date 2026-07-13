const api = (p, opts) => fetch('/api' + p, opts).then(async r => {
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw data;
  return data;
});

let currentUser = JSON.parse(localStorage.getItem('user') || 'null');
let allMatchs = [];
let stades = [];
let selectedMatch = null;
let selectedZone = null;
let selectedPay = 'Orange Money';

const $ = id => document.getElementById(id);
const money = n => (n || 0).toLocaleString('fr-FR') + ' FCFA';
const fmtDate = (d, h) => {
  try {
    const dt = new Date(d + 'T00:00:00');
    return dt.toLocaleDateString('fr-FR', { weekday: 'short', day: '2-digit', month: 'short' }) + (h ? ' - ' + h : '');
  } catch { return d + ' ' + (h || ''); }
};

function openModal(id) { $(id).classList.add('open'); }
function closeModal(id) { $(id).classList.remove('open'); }
document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => closeModal(b.dataset.close));
document.querySelectorAll('.modal-overlay').forEach(o => o.onclick = e => { if (e.target === o) o.classList.remove('open'); });

// ---------- Auth ----------
function refreshAuthUI() {
  $('authBtn').textContent = currentUser ? ('Deconnexion (' + currentUser.nom.split(' ')[0] + ')') : 'Se connecter';
}
let authMode = 'login';
$('authBtn').onclick = () => {
  if (currentUser) {
    currentUser = null; localStorage.removeItem('user'); refreshAuthUI();
  } else { openAuth('login'); }
};
function openAuth(mode) {
  authMode = mode;
  $('authTitle').textContent = mode === 'login' ? 'Connexion' : 'Creer un compte';
  $('authSubmit').textContent = mode === 'login' ? 'Se connecter' : 'Creer mon compte';
  $('regFields').style.display = mode === 'login' ? 'none' : 'block';
  $('authSwitchText').textContent = mode === 'login' ? 'Pas de compte ?' : 'Deja inscrit ?';
  $('authSwitch').textContent = mode === 'login' ? 'Creer un compte' : 'Se connecter';
  $('authAlert').innerHTML = '';
  openModal('authModal');
}
$('authSwitch').onclick = e => { e.preventDefault(); openAuth(authMode === 'login' ? 'register' : 'login'); };
$('authSubmit').onclick = async () => {
  const email = $('aEmail').value.trim();
  const password = $('aPass').value;
  try {
    let user;
    if (authMode === 'login') {
      user = await api('/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
    } else {
      user = await api('/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nom: $('aNom').value.trim(), telephone: $('aTel').value.trim(), email, password }) });
    }
    currentUser = user; localStorage.setItem('user', JSON.stringify(user));
    refreshAuthUI(); closeModal('authModal');
    if (pendingReserve) { const m = pendingReserve; pendingReserve = null; openReserve(m); }
  } catch (err) {
    $('authAlert').innerHTML = '<div class="alert err">' + (err.error || 'Erreur') + '</div>';
  }
};

// ---------- Filtres ----------
async function loadStades() {
  stades = await api('/stades');
  const sel = $('fStade');
  stades.forEach(s => { const o = document.createElement('option'); o.value = s.id; o.textContent = s.nom; sel.appendChild(o); });
}
function buildCompetitionFilter() {
  const disc = $('fDiscipline').value;
  const comps = [...new Set(allMatchs.filter(m => !disc || m.discipline === disc).map(m => m.competition))];
  const sel = $('fCompetition');
  sel.innerHTML = '<option value="">Toutes</option>';
  comps.forEach(c => { const o = document.createElement('option'); o.value = c; o.textContent = c; sel.appendChild(o); });
}
['fDiscipline', 'fCompetition', 'fStade', 'fDate'].forEach(id => $(id).addEventListener('change', () => {
  if (id === 'fDiscipline') buildCompetitionFilter();
  loadMatchs();
}));
$('resetFilters').onclick = () => {
  ['fDiscipline', 'fCompetition', 'fStade', 'fDate'].forEach(id => $(id).value = '');
  buildCompetitionFilter(); loadMatchs();
};

// ---------- Matchs ----------
async function loadMatchs() {
  const params = new URLSearchParams();
  if ($('fDiscipline').value) params.set('discipline', $('fDiscipline').value);
  if ($('fCompetition').value) params.set('competition', $('fCompetition').value);
  if ($('fStade').value) params.set('stadeId', $('fStade').value);
  if ($('fDate').value) params.set('date', $('fDate').value);
  const list = await api('/matchs?' + params.toString());
  if (!allMatchs.length) { allMatchs = list; buildCompetitionFilter(); }
  renderMatchs(list);
}
function renderMatchs(list) {
  const el = $('matchList');
  if (!list.length) {
    el.innerHTML = '<div class="empty" style="grid-column:1/-1;"><div class="big">&#127937;</div><p>Aucun match ne correspond a ces criteres.</p></div>';
    return;
  }
  el.innerHTML = list.map(m => {
    const titre = (m.equipeA && m.equipeB) ? `${m.equipeA} <span style="color:var(--muted)">vs</span> ${m.equipeB}` : (m.categorie || m.competition);
    const dispo = m.dispoSigne + m.dispoLoge;
    return `<div class="card match-card">
      <div class="top disc-${m.discipline}">
        <span>${m.discipline}</span>
        <span class="tag">${m.competition}</span>
      </div>
      <div class="body">
        <div class="teams">${titre}</div>
        ${m.categorie && (m.equipeA && m.equipeB) ? `<div class="meta">${m.categorie}</div>` : ''}
        <div class="meta">&#128205; ${m.stadeNom}</div>
        <div class="meta">&#128197; ${fmtDate(m.date, m.heure)}</div>
        <div class="prices">
          <span class="badge">Signe : ${money(m.prixSigne)}</span>
          <span class="badge">Loge : ${money(m.prixLoge)}</span>
        </div>
        <div class="prices">
          <span class="badge ${m.dispoSigne ? 'dispo' : 'full'}">Signe : ${m.dispoSigne} places</span>
          <span class="badge ${m.dispoLoge ? 'dispo' : 'full'}">Loge : ${m.dispoLoge} places</span>
        </div>
      </div>
      <div class="foot">
        <button class="btn block" ${dispo ? '' : 'disabled'} onclick="reserve(${m.id})">${dispo ? 'Reserver' : 'Complet'}</button>
      </div>
    </div>`;
  }).join('');
}

// ---------- Reservation ----------
let pendingReserve = null;
window.reserve = async (id) => {
  const m = await api('/matchs/' + id);
  if (!currentUser) { pendingReserve = m; openAuth('login'); return; }
  openReserve(m);
};
function openReserve(m) {
  selectedMatch = m; selectedZone = null; selectedPay = 'Orange Money';
  const titre = (m.equipeA && m.equipeB) ? `${m.equipeA} vs ${m.equipeB}` : (m.categorie || m.competition);
  $('resBody').innerHTML = `
    <div id="resAlert"></div>
    <p style="font-weight:700; font-size:16px;">${titre}</p>
    <p class="meta" style="color:var(--muted); font-size:13px; margin-bottom:14px;">${m.stadeNom} &bull; ${fmtDate(m.date, m.heure)}</p>
    <div class="form-row"><label>Choisir une zone</label>
      <div class="zone-choice">
        <div class="zone-opt" data-zone="Signe" onclick="pickZone('Signe')">
          <div class="zn">Tribune / Signe</div>
          <div class="zp">${money(m.prixSigne)}</div>
          <div class="zd">${m.dispoSigne} places dispo</div>
        </div>
        <div class="zone-opt" data-zone="Loge" onclick="pickZone('Loge')">
          <div class="zn">Loge (VIP)</div>
          <div class="zp">${money(m.prixLoge)}</div>
          <div class="zd">${m.dispoLoge} places dispo</div>
        </div>
      </div>
    </div>
    <div class="form-row"><label>Nombre de tickets</label>
      <input type="number" id="resQte" value="1" min="1" max="10" oninput="updateTotal()">
    </div>
    <div class="form-row"><label>Paiement Mobile Money</label>
      <div class="pay-methods">
        ${['Orange Money', 'Wave', 'Free Money'].map(p => `<div class="pay-opt ${p === 'Orange Money' ? 'selected' : ''}" data-pay="${p}" onclick="pickPay('${p}')">${p}</div>`).join('')}
      </div>
    </div>
    <div class="alert ok" id="resTotal">Total : ${money(m.prixSigne)}</div>
    <button class="btn block accent" onclick="payer()">Payer et recevoir mon ticket</button>
  `;
  selectedZone = 'Signe';
  document.querySelector('[data-zone="Signe"]').classList.add('selected');
  updateTotal();
  openModal('resModal');
}
window.pickZone = z => {
  selectedZone = z;
  document.querySelectorAll('.zone-opt').forEach(e => e.classList.toggle('selected', e.dataset.zone === z));
  updateTotal();
};
window.pickPay = p => {
  selectedPay = p;
  document.querySelectorAll('.pay-opt').forEach(e => e.classList.toggle('selected', e.dataset.pay === p));
};
window.updateTotal = () => {
  if (!selectedMatch || !selectedZone) return;
  const prix = selectedZone === 'Signe' ? selectedMatch.prixSigne : selectedMatch.prixLoge;
  const qte = Math.max(1, parseInt($('resQte').value, 10) || 1);
  $('resTotal').textContent = 'Total : ' + money(prix * qte);
};
window.payer = async () => {
  const qte = parseInt($('resQte').value, 10) || 1;
  try {
    const r = await api('/reservations', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId: currentUser.id, matchId: selectedMatch.id, zone: selectedZone, quantite: qte, methode: selectedPay })
    });
    showTickets(r.tickets, r.montant);
    allMatchs = []; loadMatchs();
  } catch (err) {
    $('resAlert').innerHTML = '<div class="alert err">' + (err.error || 'Erreur de paiement') + '</div>';
  }
};

const ticketMap = {};
function registerTicket(t) { ticketMap[t.code] = t; }

function ticketData(t) {
  const m = t.match || selectedMatch;
  const titre = m ? ((m.equipeA && m.equipeB) ? `${m.equipeA} vs ${m.equipeB}` : (m.categorie || m.competition)) : '';
  const stadeNom = (m && m.stadeNom) || (t.stade && t.stade.nom) || '';
  const dateStr = m ? fmtDate(m.date, m.heure) : '';
  return { titre, stadeNom, dateStr, zone: t.zone, prix: t.prix, code: t.code, statut: t.statut };
}

function ticketHTML(t) {
  const m = selectedMatch || t.match;
  const titre = m ? ((m.equipeA && m.equipeB) ? `${m.equipeA} vs ${m.equipeB}` : (m.categorie || m.competition)) : '';
  return `<div class="ticket">
    <div style="font-weight:700;">${titre}</div>
    <div class="meta" style="color:var(--muted); font-size:12px;">${m ? (m.stadeNom || (t.stade && t.stade.nom) || '') : ''} &bull; ${m ? fmtDate(m.date, m.heure) : ''}</div>
    <div class="badge" style="margin:8px 0;">Zone ${t.zone} &bull; ${money(t.prix)}</div>
    <div class="qr" id="qr-${t.code}"></div>
    <div class="code">${t.code}</div>
    <div style="font-size:11px; color:var(--muted); margin-top:6px;">${t.statut === 'scanne' ? 'DEJA UTILISE' : 'A presenter a l entree'}</div>
    <button class="btn ghost block" style="margin-top:12px;" onclick="downloadTicketPDF('${t.code}')">&#11015; Telecharger le PDF</button>
  </div>`;
}
function renderQRs(tickets) {
  tickets.forEach(t => {
    const box = $('qr-' + t.code);
    if (box && window.QRCode) { box.innerHTML = ''; new QRCode(box, { text: t.code, width: 130, height: 130 }); }
  });
}
function showTickets(tickets, montant) {
  closeModal('resModal');
  tickets.forEach(registerTicket);
  $('ticketsBody').innerHTML =
    '<div class="alert ok">Paiement de ' + money(montant) + ' reussi ! Ticket(s) envoye(s) par SMS/email.</div>' +
    tickets.map(ticketHTML).join('');
  openModal('ticketsModal');
  setTimeout(() => renderQRs(tickets), 50);
}

// ---------- Mes tickets ----------
$('navMyTickets').onclick = async e => {
  e.preventDefault();
  if (!currentUser) { openAuth('login'); return; }
  const tickets = await api('/my-tickets?userId=' + currentUser.id);
  if (!tickets.length) {
    $('ticketsBody').innerHTML = '<div class="empty"><div class="big">&#127915;</div><p>Vous n avez pas encore de ticket.</p></div>';
  } else {
    $('ticketsBody').innerHTML = tickets.map(t => {
      selectedMatch = null;
      registerTicket(t);
      return ticketHTMLFromMy(t);
    }).join('');
    setTimeout(() => renderQRs(tickets), 50);
  }
  openModal('ticketsModal');
};
function ticketHTMLFromMy(t) {
  const m = t.match;
  const titre = m ? ((m.equipeA && m.equipeB) ? `${m.equipeA} vs ${m.equipeB}` : (m.categorie || m.competition)) : '';
  const stadeNom = t.stade ? t.stade.nom : '';
  return `<div class="ticket">
    <div style="font-weight:700;">${titre}</div>
    <div class="meta" style="color:var(--muted); font-size:12px;">${stadeNom} &bull; ${m ? fmtDate(m.date, m.heure) : ''}</div>
    <div class="badge" style="margin:8px 0;">Zone ${t.zone} &bull; ${money(t.prix)}</div>
    <div class="qr" id="qr-${t.code}"></div>
    <div class="code">${t.code}</div>
    <div style="font-size:11px; color:${t.statut === 'scanne' ? 'var(--danger)' : 'var(--muted)'}; margin-top:6px;">${t.statut === 'scanne' ? 'DEJA UTILISE' : 'A presenter a l entree'}</div>
    <button class="btn ghost block" style="margin-top:12px;" onclick="downloadTicketPDF('${t.code}')">&#11015; Telecharger le PDF</button>
  </div>`;
}

async function getQRDataURL(code) {
  const box = document.getElementById('qr-' + code);
  const canvas = box && box.querySelector('canvas');
  if (canvas) return canvas.toDataURL('image/png');
  return new Promise((resolve) => {
    const tmp = document.createElement('div');
    tmp.style.position = 'absolute'; tmp.style.left = '-9999px';
    document.body.appendChild(tmp);
    new QRCode(tmp, { text: code, width: 300, height: 300 });
    setTimeout(() => {
      const c = tmp.querySelector('canvas');
      resolve(c ? c.toDataURL('image/png') : null);
      tmp.remove();
    }, 200);
  });
}

window.downloadTicketPDF = async (code) => {
  const t = ticketMap[code];
  if (!t || !window.jspdf) { alert('Generation du PDF impossible.'); return; }
  const { jsPDF } = window.jspdf;
  const d = ticketData(t);
  const doc = new jsPDF({ unit: 'pt', format: [360, 540] });
  const W = doc.internal.pageSize.getWidth();

  doc.setFillColor(10, 125, 52);
  doc.rect(0, 0, W, 64, 'F');
  doc.setTextColor(255); doc.setFont(undefined, 'bold'); doc.setFontSize(16);
  doc.text('Tickets Sport Ziguinchor', 20, 40);

  doc.setTextColor(30, 42, 34); doc.setFont(undefined, 'bold'); doc.setFontSize(14);
  doc.text(doc.splitTextToSize(d.titre, W - 40), 20, 100);
  doc.setFont(undefined, 'normal'); doc.setFontSize(11); doc.setTextColor(110, 124, 114);
  doc.text(doc.splitTextToSize(d.stadeNom + '   -   ' + d.dateStr, W - 40), 20, 124);

  doc.setTextColor(30, 42, 34); doc.setFontSize(12);
  doc.text('Zone : ' + d.zone, 20, 162);
  doc.text('Prix : ' + money(d.prix), 20, 184);
  doc.text('Statut : ' + (d.statut === 'scanne' ? 'DEJA UTILISE' : 'VALIDE'), 20, 206);

  doc.setDrawColor(226, 232, 228); doc.line(20, 226, W - 20, 226);
  doc.setFontSize(10); doc.setTextColor(110, 124, 114);
  doc.text('Code : ' + d.code, 20, 248);

  const img = await getQRDataURL(d.code);
  if (img) doc.addImage(img, 'PNG', W / 2 - 70, 270, 140, 140);

  doc.setFontSize(9); doc.setTextColor(110, 124, 114);
  doc.text('Presenter ce ticket a l entree du stade.', 20, 440);
  doc.text('Conserver precieusement. Non remboursable.', 20, 456);

  doc.save('ticket-' + d.code + '.pdf');
};

// ---------- Init ----------
(async function init() {
  refreshAuthUI();
  await loadStades();
  await loadMatchs();
})();
