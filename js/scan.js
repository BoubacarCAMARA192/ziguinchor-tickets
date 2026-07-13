const $ = id => document.getElementById(id);
let html5Qr = null;
let scanning = false;
let lastScan = 0;

const api = (p, opts) => fetch('/api' + p, opts).then(async r => {
  const data = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, data };
});

async function loadMatchs() {
  const list = await fetch('/api/matchs').then(r => r.json());
  $('matchSel').innerHTML = list.map(m => {
    const titre = (m.equipeA && m.equipeB) ? `${m.equipeA} vs ${m.equipeB}` : (m.categorie || m.competition);
    return `<option value="${m.id}">${titre} - ${m.date} ${m.heure}</option>`;
  }).join('');
  loadScanStats();
}
$('matchSel').onchange = loadScanStats;

async function loadScanStats() {
  const id = $('matchSel').value;
  if (!id) { $('scanStats').innerHTML = ''; return; }
  const s = await fetch('/api/scan/stats?matchId=' + id).then(r => r.json());
  $('scanStats').innerHTML = [
    ['Tickets vendus', s.total],
    ['Entres', s.entres],
    ['Signe entres', s.entresSigne],
    ['Loge entres', s.entresLoge]
  ].map(([l, n]) => `<div class="stat"><div class="n">${n}</div><div class="l">${l}</div></div>`).join('');
}

async function validate(code) {
  if (!code) return;
  code = code.trim().toUpperCase();
  const r = await api('/scan', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }) });
  const d = r.data;
  const m = d.match;
  const titre = m ? ((m.equipeA && m.equipeB) ? `${m.equipeA} vs ${m.equipeB}` : (m.categorie || m.competition)) : '';
  let html;
  if (d.ok) {
    html = `<div class="card" style="padding:20px; border-left:6px solid var(--primary);">
      <h2 style="color:var(--primary);">&#10004; ${d.message}</h2>
      <p style="margin-top:8px;"><strong>${titre}</strong></p>
      <p>Zone : <span class="badge">${d.ticket.zone}</span></p>
      <p style="font-family:monospace; margin-top:6px;">${d.ticket.code}</p>
    </div>`;
  } else {
    const detail = d.ticket ? `<p style="margin-top:8px;"><strong>${titre}</strong> &bull; Zone ${d.ticket.zone}</p>${d.ticket.scannedAt ? '<p style="font-size:13px;">Scanne le ' + new Date(d.ticket.scannedAt).toLocaleString('fr-FR') + '</p>' : ''}` : '';
    html = `<div class="card" style="padding:20px; border-left:6px solid var(--danger);">
      <h2 style="color:var(--danger);">&#10006; ${d.message}</h2>
      ${detail}
      <p style="font-family:monospace; margin-top:6px;">${code}</p>
    </div>`;
  }
  $('result').innerHTML = html;
  loadScanStats();
}

$('manualBtn').onclick = () => { validate($('manualCode').value); $('manualCode').value = ''; };
$('manualCode').addEventListener('keydown', e => { if (e.key === 'Enter') $('manualBtn').click(); });

$('toggleCam').onclick = async () => {
  if (scanning) {
    await html5Qr.stop(); scanning = false;
    $('reader').style.display = 'none';
    $('toggleCam').textContent = 'Activer la camera';
    return;
  }
  $('reader').style.display = 'block';
  $('toggleCam').textContent = 'Arreter la camera';
  html5Qr = html5Qr || new Html5Qrcode('reader');
  try {
    await html5Qr.start({ facingMode: 'environment' }, { fps: 10, qrbox: 220 }, (text) => {
      const now = Date.now();
      if (now - lastScan < 2500) return;
      lastScan = now;
      validate(text);
    });
    scanning = true;
  } catch (err) {
    $('reader').style.display = 'none';
    $('toggleCam').textContent = 'Activer la camera';
    $('result').innerHTML = '<div class="alert err">Camera indisponible. Utilisez la saisie manuelle.</div>';
  }
};

loadMatchs();
setInterval(loadScanStats, 10000);
