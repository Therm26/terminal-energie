{
'use strict';
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt = (x, d) => x.toLocaleString('fr-FR', {minimumFractionDigits: d, maximumFractionDigits: d});
const f0 = x => fmt(Math.round(x), 0), f1 = x => fmt(x, 1), f2 = x => fmt(x, 2);
const frDate = iso => iso.slice(0, 10).split('-').reverse().join('/');
const frMonth = ym => ym.slice(5) + '/' + ym.slice(2, 4);
const store = {get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }};

const SRC = [['Nucléaire','#e4a800',2],['Hydraulique','#2772b2',5],['Solaire','#f27406',4],['Gaz','#e8221f',6],['Éolien','#74cdb9',3],['Bioénergies','#166a57',8],['Charbon, fioul','#8a5a44',7]];

const PROFILES = {
  invest: {name: 'Investisseur infrastructure', kpis: ['spot','spot30','capsol','oat','spread','e3m'], order: ['elec','taux','fuel','bess','calc','cross','reg']},
  bank:   {name: 'Banquier project finance', kpis: ['e3m','dfr','oat','spread','estr','spot30'], order: ['taux','calc','elec','fuel','bess','cross','reg']},
  dev:    {name: 'Développeur renouvelable', kpis: ['spot','tomorrow','capsol','neg','e3m','oat'], order: ['elec','reg','calc','taux','fuel','bess','cross']},
  buyer:  {name: "Acheteur d'énergie", kpis: ['spot','tomorrow','spot30','peak','conso','co2'], order: ['elec','fuel','bess','cross','taux','reg','calc']}
};

let D, R, profile = 'invest';
if (!PROFILES[profile]) profile = 'invest';

// ---------- KPI ----------
function kpiDefs() {
  const n = D.mix.now, sp = D.spot, m = D.rates.monthly, L = m.months.length - 1;
  const days = sp.daily, last = days[days.length - 1], prev = days[days.length - 2];
  const avg30 = days.slice(-30).reduce((a, d) => a + d[1], 0) / Math.min(30, days.length);
  const prod = n.nuc + n.hyd + n.sol + n.gaz + n.eol + n.bio + n.foss;
  const spr = (m.fr10[L] - m.de10[L]) * 100, spr12 = (m.fr10[L - 12] - m.de10[L - 12]) * 100;
  const arrow = (a, b) => (a >= b ? '▲ ' : '▼ ');
  const hh = new Date(n.at).toLocaleTimeString('fr-FR', {timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit'}).replace(':', 'h');
  const tm = sp.tomorrow;
  const tmAvg = tm ? tm.hourly.reduce((a, b) => a + b, 0) / tm.hourly.length : null;
  return {
    spot: ['Prix spot du ' + frDate(last[0]).slice(0, 5), f0(last[1]), '€/MWh', arrow(last[1], prev[1]) + f1(Math.abs((last[1] / prev[1] - 1) * 100)) + ' % sur la veille', last[1] >= prev[1] ? 'up' : 'dn'],
    tomorrow: tm ? ['Prix spot de demain', f0(tmAvg), '€/MWh', arrow(tmAvg, last[1]) + f1(Math.abs((tmAvg / last[1] - 1) * 100)) + " % sur aujourd'hui", tmAvg >= last[1] ? 'up' : 'dn'] : ['Prix spot de demain', 'vers 13h', '', 'publication EPEX en début d\'après-midi', ''],
    spot30: ['Spot moyen 30 jours', f0(avg30), '€/MWh', 'dernier jour ' + (last[1] > avg30 ? 'au-dessus' : 'en dessous'), ''],
    conso: ['Consommation à ' + hh, f1(n.conso), 'GW', 'production ' + f1(prod) + ' GW', ''],
    co2: ['CO2 du kWh à ' + hh, f0(n.co2), 'g/kWh', 'production France', ''],
    nuc: ['Part du nucléaire à ' + hh, f0(n.nuc / prod * 100), '%', (n.ech < 0 ? 'export ' : 'import ') + f1(Math.abs(n.ech)) + ' GW', ''],
    oat: ['OAT 10 ans, ' + frMonth(m.months[L]), f2(m.fr10[L]), '%', arrow(m.fr10[L], m.fr10[L - 12]) + f0(Math.abs(m.fr10[L] - m.fr10[L - 12]) * 100) + ' pb sur 12 mois', m.fr10[L] >= m.fr10[L - 12] ? 'up' : 'dn'],
    spread: ['Spread OAT-Bund', f0(spr), 'pb', 'contre ' + f0(spr12) + ' pb il y a un an', spr >= spr12 ? 'up' : 'dn'],
    e3m: ['Euribor 3 mois, ' + frMonth(m.months[L]), f2(m.e3m[L]), '%', arrow(m.e3m[L], m.e3m[L - 12]) + f0(Math.abs(m.e3m[L] - m.e3m[L - 12]) * 100) + ' pb sur 12 mois', m.e3m[L] >= m.e3m[L - 12] ? 'up' : 'dn'],
    dfr: ['Taux de dépôt BCE', f2(D.rates.dfr[0]), '%', 'au ' + D.rates.dfr[1], ''],
    estr: ['€STR', f2(D.rates.estr[0]), '%', 'au ' + D.rates.estr[1], ''],
    ...elecKpis()
  };
}
function elecKpis() {
  const M = EM(), r = M[M.length - 1]; if (!r) return {capsol: ['Prix capté solaire', 'n.d.', '', '', ''], neg: ['Heures à prix négatif', 'n.d.', '', '', ''], peak: ['Prix pointe', 'n.d.', '', '', '']};
  const ly = findM(prevYear(r.m)), mo = moisCourt(r.m);
  return {
    capsol: ['Prix capté solaire, ' + mo, r.cap_sol == null ? 'n.d.' : f0(r.cap_sol), '€/MWh', r.cap_sol == null ? '' : 'taux de capture ' + f0(r.cap_sol / r.base * 100) + ' %', ''],
    neg: ['Heures à prix négatif, ' + mo, f0(r.neg), 'h', ly ? f0(ly.neg) + ' h un an avant' : '', ''],
    peak: ['Prix pointe, ' + mo, r.peak == null ? 'n.d.' : f0(r.peak), '€/MWh', r.peak == null ? '' : 'base ' + f0(r.base) + ' €/MWh', '']
  };
}
function renderKpis() {
  const K = kpiDefs();
  $('kpis').innerHTML = PROFILES[profile].kpis.map(id => {
    const k = K[id];
    return `<div class="kpi"><div class="l">${esc(k[0])}</div><div class="v num">${esc(k[1])}<small>${esc(k[2])}</small></div><div class="d ${k[4]}">${esc(k[3])}</div></div>`;
  }).join('');
  if (D) renderCards();
}

// ---------- Texte ----------
function renderText() {
  const n = D.mix.now, m = D.rates.monthly, L = m.months.length - 1, days = D.spot.daily, last = days[days.length - 1];
  const prod = n.nuc + n.hyd + n.sol + n.gaz + n.eol + n.bio + n.foss;
  const hh = new Date(n.at).toLocaleTimeString('fr-FR', {timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit'}).replace(':', 'h');
  const up = new Date(D.updated);
  $('stamp').textContent = 'Mis à jour le ' + up.toLocaleDateString('fr-FR', {timeZone: 'Europe/Paris'}) + ' à ' + up.toLocaleTimeString('fr-FR', {timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit'}).replace(':', 'h') + ' · production RTE à ' + hh + ' · taux BCE au ' + D.rates.dfr[1];
  $('headline').textContent = `Spot à ${f0(last[1])} €/MWh, OAT à ${f2(m.fr10[L]).replace(/0$/, '')} % : ce que paie un projet d'énergie en France`;
  $('mixLead').textContent = `À ${hh}, la France consomme ${f1(n.conso)} GW et en produit ${f1(prod)}. Le nucléaire couvre ${f0(n.nuc / prod * 100)} % de la production et le pays ${n.ech < 0 ? 'exporte' : 'importe'} ${f1(Math.abs(n.ech))} GW. Le prix spot dépend de la dernière centrale appelée en Europe, souvent au gaz : il est à ${f0(last[1])} €/MWh le ${frDate(last[0])}.`;
  $('nowTitle').textContent = 'Mix à ' + hh;
  const vals = [n.nuc, n.hyd, n.sol, n.gaz, n.eol, n.bio, n.foss];
  $('nowRows').innerHTML = SRC.map((s, i) => `<div class="row"><span>${s[0]}</span><div class="bar"><span style="width:${(vals[i] / prod * 100).toFixed(1)}%;background:${s[1]}"></span></div><b>${f1(vals[i])}</b></div>`).join('') +
    `<div class="row"><span>Échanges</span><div class="bar"><span style="width:${Math.min(100, Math.abs(n.ech) / prod * 100).toFixed(1)}%;background:var(--mut)"></span></div><b>${n.ech < 0 ? '−' : '+'}${f1(Math.abs(n.ech))}</b></div>`;
}

// ---------- Graphiques ----------
function axisY(W, H, P, lo, hi, step, fmtv, side) {
  let g = '';
  for (let v = lo; v <= hi + 1e-9; v += step) {
    const y = H - P.b - (v - lo) / (hi - lo) * (H - P.t - P.b);
    if (side !== 'r') g += `<line x1="${P.l}" x2="${W - P.r}" y1="${y}" y2="${y}" stroke="var(--line)"/>`;
    g += side === 'r' ? `<text x="${W - P.r + 6}" y="${y + 4}" font-size="12" fill="var(--mut)">${fmtv(v)}</text>` : `<text x="${P.l - 6}" y="${y + 4}" text-anchor="end" font-size="12" fill="var(--mut)">${fmtv(v)}</text>`;
  }
  return g;
}
function nice(max) { const p = Math.pow(10, Math.floor(Math.log10(max || 1))); const s = [1, 2, 2.5, 5, 10].map(k => k * p).find(s => s >= max); return s; }

const GCOL = {nuc: '#e4a800', hyd: '#2772b2', sol: '#f27406', gas: '#e8221f', won: '#74cdb9', woff: '#2f9c86', bio: '#166a57', coal: '#8a5a44'};
const GNAME = {nuc: 'Nucléaire', hyd: 'Hydraulique', sol: 'Solaire', gas: 'Gaz', won: 'Éolien terrestre', woff: 'Éolien en mer', bio: 'Bioénergies', coal: 'Charbon, fioul'};
const GORDER = ['nuc', 'hyd', 'sol', 'gas', 'won', 'woff', 'bio', 'coal'];
let prodView = 'day';

function drawStack(svg, labels, layers, line, price, ticks) {
  const W = svg.clientWidth, H = svg.clientHeight; if (!W) return;
  const N = labels.length, P = {l: 36, r: price ? 48 : 10, t: 10, b: 26};
  const tot = labels.map((_, i) => layers.reduce((a, l) => a + Math.max(0, l.data[i] || 0), 0));
  const top = Math.max(...tot, ...(line ? line.data : [0])), st = nice(top / 4), ymax = Math.ceil(top / st) * st;
  const x = i => P.l + i * (W - P.l - P.r) / (N - 1), y = v => H - P.b - v / ymax * (H - P.t - P.b);
  let g = axisY(W, H, P, 0, ymax, st, v => v), base = new Array(N).fill(0);
  layers.forEach(l => {
    const t = l.data.map((v, i) => base[i] + Math.max(0, v || 0));
    g += `<polygon points="${t.map((v, i) => x(i) + ',' + y(v)).join(' ')} ${base.map((v, i) => x(i) + ',' + y(v)).reverse().join(' ')}" fill="${l.color}" opacity=".92"/>`;
    base = t;
  });
  if (line) g += `<polyline points="${line.data.map((v, i) => x(i) + ',' + y(v)).join(' ')}" fill="none" stroke="var(--ink)" stroke-width="2"/>`;
  if (price) {
    const pv = price.filter(v => v != null), lo = Math.min(0, ...pv), hi = Math.max(...pv), ps = nice((hi - lo) / 4), plo = Math.floor(lo / ps) * ps, phi = Math.ceil(hi / ps) * ps;
    const py = v => H - P.b - (v - plo) / (phi - plo) * (H - P.t - P.b);
    g += axisY(W, H, P, plo, phi, ps, v => v + ' €', 'r');
    const segs = []; let cur = [];
    price.forEach((v, i) => { if (v == null) { if (cur.length) segs.push(cur); cur = []; } else cur.push(x(i) + ',' + py(v)); });
    if (cur.length) segs.push(cur);
    segs.forEach(sg => { g += `<polyline points="${sg.join(' ')}" fill="none" stroke="#fff" stroke-width="4" opacity=".8"/><polyline points="${sg.join(' ')}" fill="none" stroke="#7a1fa2" stroke-width="2"/>`; });
  }
  labels.forEach((d, i) => { const t = ticks(i, W); if (t) g += `<text x="${x(i)}" y="${H - 8}" text-anchor="middle" font-size="12" fill="var(--mut)">${esc(t)}</text>`; });
  svg.innerHTML = g;
}
function drawMix() {
  const svg = $('mixSvg'); if (!D) return;
  if (prodView === 'week' && D.elec && D.elec.week) {
    const w = D.elec.week, days = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];
    drawStack(svg, w.t, GORDER.map(k => ({color: GCOL[k], data: w.prod[k]})), {data: w.load}, w.price,
      (i, W) => w.t[i].endsWith('T12') ? days[new Date(w.t[i].slice(0, 10) + 'T12:00').getDay()] + ' ' + w.t[i].slice(8, 10) : (W > 700 && w.t[i].endsWith('T00') ? '|' : ''));
    $('prodTitle').textContent = 'Production par filière sur 7 jours, en GW, et prix spot en €/MWh';
    $('prodSrc').textContent = 'Source : Energy-Charts (production ENTSO-E et RTE, prix EPEX SPOT), pas horaire. Le prix spot se lit sur l\'axe de droite.';
    $('mixLeg').innerHTML = GORDER.map(k => `<span><i style="background:${GCOL[k]}"></i>${GNAME[k]}</span>`).join('') + '<span><i style="background:var(--ink);height:3px;vertical-align:3px"></i>Consommation</span><span><i style="background:#7a1fa2;height:3px;vertical-align:3px"></i>Prix spot</span>';
  } else {
    const m = D.mix.hours, ev = svg.clientWidth < 520 ? 6 : 3;
    drawStack(svg, m.map(d => d[0]), SRC.map(s => ({color: s[1], data: m.map(d => d[s[2]])})), {data: m.map(d => d[1])}, null,
      i => i % ev === 0 ? (i === 0 || m[i][0].endsWith('00h') ? m[i][0] : m[i][0].slice(3)) : '');
    $('prodTitle').textContent = 'Production par filière sur 24 h, en GW';
    $('prodSrc').textContent = 'Source : RTE éCO2mix temps réel via ODRE, pas horaire, heure de Paris.';
    $('mixLeg').innerHTML = SRC.map(s => `<span><i style="background:${s[1]}"></i>${s[0]}</span>`).join('') + '<span><i style="background:var(--ink);height:3px;vertical-align:3px"></i>Consommation</span>';
  }
}

// ---------- Électricité avancée ----------
const MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const moisLong = ym => ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'][+ym.slice(5) - 1] + ' ' + ym.slice(0, 4);
const moisCourt = ym => MOIS[+ym.slice(5) - 1] + ' ' + ym.slice(2, 4);
const EM = () => (D.elec && D.elec.monthly) || [];
const findM = ym => EM().find(r => r.m === ym);
const prevYear = ym => (+ym.slice(0, 4) - 1) + ym.slice(4);
const pct = (a, b) => (a / b - 1) * 100;
const wind = r => (r.prod.won || 0) + (r.prod.woff || 0);
function last12(off) { const M = EM().filter(r => !r.partial); return M.slice(Math.max(0, M.length - 12 - off), M.length - off); }
function wavg(rows, val, w) { let n = 0, d = 0; rows.forEach(r => { const v = val(r), k = w(r); if (v != null && k) { n += v * k; d += k; } }); return d ? n / d : null; }

function renderElec() {
  const M = EM(); if (!M.length) { document.querySelectorAll('#e-mois,#e-capture,#e-neg,#e-annee,#e-table').forEach(e => e.hidden = true); return; }
  const cur = M[M.length - 1], ly = findM(prevYear(cur.m));
  const delta = (a, b, unit, d = 0) => b == null || a == null ? 'pas de point de comparaison' : `${a >= b ? '▲' : '▼'} ${fmt(Math.abs(a - b), d)} ${unit} sur ${moisCourt(prevYear(cur.m))}`;
  const cls = (a, b, up) => b == null || a == null ? 'mut' : ((a >= b) === up ? 'up' : 'dn');
  $('moisTitle').textContent = `Le mois en cours : ${moisLong(cur.m)}${cur.partial ? ', au ' + frDate(D.updated).slice(0, 5) : ''}`;
  const K = [
    ['Prix base', f1(cur.base), '€/MWh', delta(cur.base, ly && ly.base, '€', 1), cls(cur.base, ly && ly.base, true)],
    ['Prix pointe', cur.peak == null ? 'n.d.' : f1(cur.peak), '€/MWh', 'écart avec la base : ' + (cur.peak == null ? 'n.d.' : (cur.peak >= cur.base ? '+' : '') + f1(cur.peak - cur.base) + ' €'), 'mut'],
    ['Prix capté solaire', cur.cap_sol == null ? 'n.d.' : f1(cur.cap_sol), '€/MWh', cur.cap_sol == null ? '' : 'taux de capture ' + f0(cur.cap_sol / cur.base * 100) + ' %' + (ly && ly.cap_sol ? ' (' + f0(ly.cap_sol / ly.base * 100) + ' % un an avant)' : ''), 'mut'],
    ['Prix capté éolien', cur.cap_wind == null ? 'n.d.' : f1(cur.cap_wind), '€/MWh', cur.cap_wind == null ? '' : 'taux de capture ' + f0(cur.cap_wind / cur.base * 100) + ' %' + (ly && ly.cap_wind ? ' (' + f0(ly.cap_wind / ly.base * 100) + ' % un an avant)' : ''), 'mut'],
    ['Heures à prix négatif', f0(cur.neg), 'h', ly ? `${f0(ly.neg)} h en ${moisCourt(ly.m)}` : '', cls(cur.neg, ly && ly.neg, true)],
    ['Consommation du mois', f1(cur.load), 'TWh', delta(cur.load, ly && ly.load, 'TWh', 1) + (cur.partial ? ' (mois partiel)' : ''), 'mut']
  ];
  $('moisKpis').innerHTML = K.map(k => `<div class="kpi"><div class="l">${esc(k[0])}</div><div class="v num">${esc(k[1])}<small>${esc(k[2])}</small></div><div class="d ${k[4]}">${esc(k[3])}</div></div>`).join('');

  const A = last12(0), B = last12(12);
  const base12 = wavg(A, r => r.base, r => r.hours), sol12 = wavg(A, r => r.cap_sol, r => r.prod.sol), win12 = wavg(A, r => r.cap_wind, wind);
  const solB = wavg(B, r => r.cap_sol, r => r.prod.sol) / wavg(B, r => r.base, r => r.hours);
  $('capLead').textContent = A.length < 12 ? '' : `Sur les 12 derniers mois complets (${moisCourt(A[0].m)} à ${moisCourt(A[11].m)}), le solaire a capté ${f1(sol12)} €/MWh en moyenne, soit ${f0(sol12 / base12 * 100)} % du prix base (${f1(base12)} €/MWh)` + (B.length === 12 ? `, contre ${f0(solB * 100)} % sur les 12 mois d'avant` : '') + `. L'éolien a capté ${f1(win12)} €/MWh, soit ${f0(win12 / base12 * 100)} %. Plus le solaire est installé, plus il produit aux mêmes heures et fait baisser le prix qu'il touche : c'est l'effet de cannibalisation à intégrer dans un PPA ou un plan d'affaires merchant.`;
  const N = M.filter(r => !r.partial), negA = A.reduce((a, r) => a + r.neg, 0), negB = B.reduce((a, r) => a + r.neg, 0);
  const negMax = N.reduce((a, r) => r.neg > a.neg ? r : a, N[0]);
  $('negLead').textContent = A.length < 12 ? '' : `${f0(negA)} heures à prix négatif sur les 12 derniers mois complets` + (B.length === 12 ? `, contre ${f0(negB)} sur les 12 mois d'avant` : '') + `. Record de la période : ${moisLong(negMax.m)}, avec ${f0(negMax.neg)} heures. Ces heures se concentrent d'avril à juin, autour de midi, quand la production solaire dépasse la demande.`;
  const years = [...new Set(M.map(r => r.m.slice(0, 4)))], YC = ['#b9c0c4', '#7d8a92', '#121416', '#e8221f'];
  $('negLeg').innerHTML = years.map((y, i) => `<span><i style="background:${YC[i + YC.length - years.length]}"></i>${y}</span>`).join('');
  $('capLeg').innerHTML = [['Prix base', 'var(--ink)'], ['Capté solaire', '#f27406'], ['Capté éolien', '#2f9c86']].map(s => `<span><i style="background:${s[1]}"></i>${s[0]}</span>`).join('');

  // production 12 mois
  if (A.length === 12 && B.length === 12) {
    const sum = (R, k) => R.reduce((a, r) => a + (k === 'wind' ? wind(r) : (r.prod[k] || 0)), 0);
    const keys = ['nuc', 'hyd', 'sol', 'wind', 'gas', 'bio', 'coal'], nm = {...GNAME, wind: 'Éolien'}, col = {...GCOL, wind: '#2f9c86'};
    const mx = Math.max(...keys.flatMap(k => [sum(A, k), sum(B, k)]));
    $('yearRows').innerHTML = keys.map(k => { const a = sum(A, k), b = sum(B, k), d = pct(a, b);
      return `<div class="row"><span>${nm[k]}</span><div class="bar2"><div class="bar"><span style="width:${(a / mx * 100).toFixed(1)}%;background:${col[k]}"></span></div><div class="bar"><span style="width:${(b / mx * 100).toFixed(1)}%;background:${col[k]};opacity:.35"></span></div></div><b>${f1(a)}<small>${isFinite(d) ? (d >= 0 ? '+' : '') + f0(d) + ' %' : ''}</small></b></div>`; }).join('');
    $('yearLeg').innerHTML = `<span><i style="background:var(--ink)"></i>${moisCourt(A[0].m)} à ${moisCourt(A[11].m)}</span><span><i style="background:var(--ink);opacity:.35"></i>${moisCourt(B[0].m)} à ${moisCourt(B[11].m)}</span>`;
    const tA = keys.reduce((a, k) => a + sum(A, k), 0), tB = keys.reduce((a, k) => a + sum(B, k), 0), lA = A.reduce((a, r) => a + r.load, 0), lB = B.reduce((a, r) => a + r.load, 0);
    const sA = sum(A, 'sol'), sB = sum(B, 'sol');
    $('yearLead').textContent = `La France a produit ${f0(tA)} TWh sur les 12 derniers mois complets (${(tA >= tB ? '+' : '') + f1(pct(tA, tB))} % sur un an) pour une consommation de ${f0(lA)} TWh (${(lA >= lB ? '+' : '') + f1(pct(lA, lB))} %). Le solaire progresse de ${f0(pct(sA, sB))} % à ${f1(sA)} TWh.`;
  }
  // tableau
  const T = M.slice(-13).reverse();
  $('mTab').innerHTML = T.map(r => `<tr class="${r.partial ? 'part' : ''}"><td>${moisCourt(r.m)}${r.partial ? ' *' : ''}</td><td class="n">${f1(r.base)}</td><td class="n">${r.peak == null ? '' : f1(r.peak)}</td><td class="n">${r.cap_sol == null ? '' : f1(r.cap_sol)}</td><td class="n">${r.cap_sol == null ? '' : f0(r.cap_sol / r.base * 100) + ' %'}</td><td class="n">${r.cap_wind == null ? '' : f1(r.cap_wind)}</td><td class="n">${r.cap_wind == null ? '' : f0(r.cap_wind / r.base * 100) + ' %'}</td><td class="n">${f0(r.neg)}</td><td class="n">${f1(r.prod.nuc)}</td><td class="n">${f1(r.prod.sol)}</td><td class="n">${f1(wind(r))}</td><td class="n">${f1(r.load)}</td></tr>`).join('');
  renderNb();
}

let capView = 'eur', nbView = 'daily';
function drawCap() {
  const M = EM(); if (!M.length) return;
  const months = M.map(r => r.m);
  const s = capView === 'eur'
    ? [{data: M.map(r => r.base), color: 'var(--ink)', w: 2.5}, {data: M.map(r => r.cap_sol), color: '#f27406'}, {data: M.map(r => r.cap_wind), color: '#2f9c86'}]
    : [{data: M.map(r => r.cap_sol == null ? null : r.cap_sol / r.base * 100), color: '#f27406'}, {data: M.map(r => r.cap_wind == null ? null : r.cap_wind / r.base * 100), color: '#2f9c86'}];
  drawLines($('capSvg'), months, s, {unitL: capView === 'eur' ? ' €' : ' %'});
  $('capTitle').textContent = capView === 'eur' ? 'Prix captés par le solaire et l\'éolien, en €/MWh' : 'Taux de capture : prix capté / prix base, en %';
  $('capLeg').innerHTML = (capView === 'eur' ? [['Prix base', 'var(--ink)']] : []).concat([['Solaire', '#f27406'], ['Éolien', '#2f9c86']]).map(x => `<span><i style="background:${x[1]}"></i>${x[0]}</span>`).join('');
}
function drawNeg() {
  const M = EM(), svg = $('negSvg'), W = svg.clientWidth, H = svg.clientHeight; if (!M.length || !W) return;
  const years = [...new Set(M.map(r => r.m.slice(0, 4)))], YC = ['#b9c0c4', '#7d8a92', '#121416', '#e8221f'].slice(-years.length);
  const P = {l: 40, r: 10, t: 20, b: 26}, N = M.length, mx = Math.max(...M.map(r => r.neg), 10), st = nice(mx / 4), hi = Math.ceil(mx / st) * st;
  const bw = (W - P.l - P.r) / N, y = v => H - P.b - v / hi * (H - P.t - P.b);
  let g = axisY(W, H, P, 0, hi, st, v => v);
  M.forEach((r, i) => {
    const X = P.l + i * bw, c = YC[years.indexOf(r.m.slice(0, 4))].replace('#121416', 'var(--ink)');
    g += `<rect x="${X + bw * .14}" y="${y(r.neg)}" width="${bw * .72}" height="${H - P.b - y(r.neg)}" fill="${c}" opacity="${r.partial ? .5 : 1}"><title>${moisLong(r.m)} : ${f0(r.neg)} h</title></rect>`;
    if (r.neg >= mx * .6) g += `<text x="${X + bw / 2}" y="${y(r.neg) - 5}" text-anchor="middle" font-size="12" font-weight="600" fill="var(--ink)">${f0(r.neg)}</text>`;
    if (r.m.endsWith('-01')) g += `<text x="${X + bw / 2}" y="${H - 8}" text-anchor="middle" font-size="12" fill="var(--mut)">${'janv. ' + r.m.slice(2, 4)}</text>`;
  });
  svg.innerHTML = g;
}
function drawProdM() {
  const M = EM(); if (!M.length) return;
  const svg = $('prodMSvg');
  drawStackBars(svg, M.map(r => r.m), ['nuc', 'hyd', 'won', 'woff', 'sol', 'gas', 'bio', 'coal'].map(k => ({color: GCOL[k], data: M.map(r => r.prod[k] || 0)})), M.map(r => r.partial));
}
function drawStackBars(svg, labels, layers, faded) {
  const W = svg.clientWidth, H = svg.clientHeight; if (!W) return;
  const P = {l: 36, r: 10, t: 10, b: 26}, N = labels.length;
  const tot = labels.map((_, i) => layers.reduce((a, l) => a + l.data[i], 0)), st = nice(Math.max(...tot) / 4), hi = Math.ceil(Math.max(...tot) / st) * st;
  const bw = (W - P.l - P.r) / N, y = v => H - P.b - v / hi * (H - P.t - P.b);
  let g = axisY(W, H, P, 0, hi, st, v => v);
  labels.forEach((m, i) => {
    let b = 0; const X = P.l + i * bw + bw * .12;
    layers.forEach(l => { const v = l.data[i]; g += `<rect x="${X}" y="${y(b + v)}" width="${bw * .76}" height="${y(b) - y(b + v)}" fill="${l.color}" opacity="${faded[i] ? .45 : 1}"/>`; b += v; });
    if (m.endsWith('-01')) g += `<text x="${X + bw * .38}" y="${H - 8}" text-anchor="middle" font-size="12" fill="var(--mut)">${'janv. ' + m.slice(2, 4)}</text>`;
  });
  svg.innerHTML = g;
}
const NBC = {FR: 'var(--ink)', 'DE-LU': '#e8221f', BE: '#7a1fa2', ES: '#f27406', 'IT-North': '#2f9c86', CH: '#2772b2'};
function drawNb() {
  const nb = D.elec && D.elec.neighbours; if (!nb) { $('e-voisins').hidden = true; return; }
  const series = nb.zones.map(z => ({data: nbView === 'daily' ? nb.daily[z.id] : nb.monthly[z.id], color: NBC[z.id], w: z.id === 'FR' ? 3 : 1.6}));
  drawLines($('nbSvg'), nbView === 'daily' ? nb.dates : nb.months, series, {unitL: ' €', noLast: true, xfmt: nbView === 'daily' ? (m, i) => frDate(nb.dates[i]).slice(0, 5) : null});
  $('nbLeg').innerHTML = nb.zones.map(z => `<span><i style="background:${NBC[z.id]}"></i>${esc(z.name)}</span>`).join('');
}
function renderNb() {
  const nb = D.elec && D.elec.neighbours; if (!nb) return;
  const L = nb.dates.length - 1, LM = nb.months.length - 1, today = new Date().toISOString().slice(0, 10);
  const di = nb.dates[L] === today && L > 0 ? L - 1 : L;
  $('nbH1').textContent = frDate(nb.dates[di]).slice(0, 5); $('nbH2').textContent = moisCourt(nb.months[LM]); $('nbH3').textContent = moisCourt(nb.months[0]);
  const fr = nb.daily.FR[di], frm = nb.monthly.FR[LM];
  const sp = (a, b) => a == null || b == null ? '' : (a - b >= 0 ? '+' : '−') + f1(Math.abs(a - b));
  $('nbTab').innerHTML = nb.zones.map(z => `<tr><td><i style="display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:6px;background:${NBC[z.id]}"></i>${esc(z.name)}</td><td class="n">${nb.daily[z.id][di] == null ? '' : f1(nb.daily[z.id][di])}</td><td class="n">${z.id === 'FR' ? '' : sp(nb.daily[z.id][di], fr)}</td><td class="n">${nb.monthly[z.id][LM] == null ? '' : f1(nb.monthly[z.id][LM])}</td><td class="n">${z.id === 'FR' ? '' : sp(nb.monthly[z.id][LM], frm)}</td><td class="n">${nb.monthly[z.id][0] == null ? '' : f1(nb.monthly[z.id][0])}</td></tr>`).join('');
  const cheaper = nb.zones.filter(z => z.id !== 'FR' && nb.monthly[z.id][LM] != null && nb.monthly[z.id][LM] < frm).map(z => z.name);
  $('nbLead').textContent = `En ${moisLong(nb.months[LM])}, la France est à ${f1(frm)} €/MWh en moyenne. ` + (cheaper.length ? `Moins cher que la France : ${cheaper.join(', ')}. ` : 'C\'est la zone la moins chère de la liste. ') + 'Quand les écarts se resserrent, les interconnexions sont peu saturées et le prix français suit celui de ses voisins, souvent fixé par le gaz.';
}
function downloadCsv() {
  const rows = [['mois', 'base_eur_mwh', 'pointe_eur_mwh', 'capte_solaire_eur_mwh', 'capte_eolien_eur_mwh', 'heures_prix_negatif', 'nucleaire_twh', 'hydraulique_twh', 'solaire_twh', 'eolien_terrestre_twh', 'eolien_mer_twh', 'gaz_twh', 'bioenergies_twh', 'charbon_fioul_twh', 'consommation_twh', 'mois_partiel']];
  EM().forEach(r => rows.push([r.m, r.base, r.peak, r.cap_sol, r.cap_wind, r.neg, ...['nuc', 'hyd', 'sol', 'won', 'woff', 'gas', 'bio', 'coal'].map(k => r.prod[k]), r.load, r.partial ? 1 : 0]));
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([rows.map(r => r.map(v => v == null ? '' : v).join(';')).join('\n')], {type: 'text/csv'}));
  a.download = 'terminal-energie-electricite-mensuel.csv'; document.body.appendChild(a); a.click(); a.remove();
}

let spotView = 'today';
function drawBars(svg, labels, vals, every, unit) {
  const W = svg.clientWidth, H = svg.clientHeight; if (!W) return;
  const P = {l: 40, r: 10, t: 20, b: 26}, N = vals.length;
  const mx = Math.max(...vals), mn = Math.min(0, ...vals), st = nice((mx - mn) / 4), hi = Math.ceil(mx / st) * st, lo = Math.floor(mn / st) * st;
  const bw = (W - P.l - P.r) / N, y = v => H - P.b - (v - lo) / (hi - lo) * (H - P.t - P.b);
  let g = axisY(W, H, P, lo, hi, st, v => v);
  const imax = vals.indexOf(mx), imin = vals.indexOf(Math.min(...vals));
  vals.forEach((v, i) => {
    const X = P.l + i * bw, hot = i === imax || i === N - 1, cold = i === imin;
    g += `<rect x="${X + bw * .14}" y="${Math.min(y(v), y(0))}" width="${Math.max(1, bw * .72)}" height="${Math.abs(y(0) - y(v))}" fill="${i === imax ? '#e4a800' : cold ? '#2772b2' : i === N - 1 ? '#e8221f' : 'var(--mut)'}" opacity="${hot || cold ? 1 : .5}"><title>${esc(labels[i])} : ${f1(v)} ${unit}</title></rect>`;
    if (hot || cold) g += `<text x="${X + bw / 2}" y="${y(v) - 5}" text-anchor="middle" font-size="12" font-weight="600" fill="var(--ink)">${f0(v)}</text>`;
    const e = W < 520 ? every * 2 : every;
    if (i % e === 0 || (i === N - 1 && N - 1 - i < e)) g += `<text x="${X + bw / 2}" y="${H - 8}" text-anchor="middle" font-size="12" fill="var(--mut)">${esc(labels[i])}</text>`;
  });
  svg.innerHTML = g;
}
function drawSpot() {
  const svg = $('spotSvg'); if (!D) return;
  const s = D.spot, hours = h => h.map((_, i) => i + 'h');
  let title = 'Prix spot day-ahead France', src = 'Source : EPEX SPOT via Energy-Charts (Fraunhofer ISE), €/MWh hors taxes.';
  if (spotView === 'today' && s.today) { title += ' le ' + frDate(s.today.date) + ', heure par heure'; drawBars(svg, hours(s.today.hourly), s.today.hourly, 3, '€/MWh'); }
  else if (spotView === 'tomorrow') {
    if (s.tomorrow) { title += ' le ' + frDate(s.tomorrow.date) + ', heure par heure'; drawBars(svg, hours(s.tomorrow.hourly), s.tomorrow.hourly, 3, '€/MWh'); }
    else { title += ' de demain'; svg.innerHTML = `<text x="50%" y="50%" text-anchor="middle" font-size="15" fill="var(--mut)">Les prix de demain sont publiés vers 13h. Prochaine mise à jour à 14h.</text>`; }
  }
  else if (spotView === 'monthly') { title += ', moyenne mensuelle'; drawBars(svg, s.monthly.map(d => frMonth(d[0])), s.monthly.map(d => d[1]), 4, '€/MWh'); }
  else { title += ', moyenne journalière'; drawBars(svg, s.daily.map(d => frDate(d[0]).slice(0, 5)), s.daily.map(d => d[1]), 5, '€/MWh'); }
  $('spotTitle').textContent = title + ' (€/MWh)';
  $('spotSrc').textContent = src + ' En jaune le plus haut, en bleu le plus bas, en rouge le dernier point.';
}

function drawLines(svg, months, series, opts = {}) {
  const W = svg.clientWidth, H = svg.clientHeight; if (!W) return;
  const P = {l: 44, r: opts.right ? 52 : 44, t: 12, b: 26}, N = months.length;
  const x = i => P.l + i * (W - P.l - P.r) / (N - 1);
  const scale = arr => { const v = arr.filter(a => a != null), mn = Math.min(...v), mx = Math.max(...v), st = nice((mx - mn) / 4 || 1); return {lo: Math.floor(mn / st) * st, hi: Math.ceil(mx / st) * st, st}; };
  const left = scale(series.filter(s => !s.right).flatMap(s => s.area ? [...s.area.lo, ...s.area.hi] : s.data).concat(opts.zero ? [0] : []));
  const right = opts.right ? scale(series.filter(s => s.right).flatMap(s => s.data)) : null;
  const Y = (v, sc) => H - P.b - (v - sc.lo) / (sc.hi - sc.lo) * (H - P.t - P.b);
  let g = axisY(W, H, P, left.lo, left.hi, left.st, v => fmt(v, left.st < 1 ? 1 : 0) + (opts.unitL || ''));
  if (right) g += axisY(W, H, P, right.lo, right.hi, right.st, v => fmt(v, right.st < 1 ? 1 : 0) + (opts.unitR || ''), 'r');
  if (left.lo < 0 && left.hi > 0) g += `<line x1="${P.l}" x2="${W - P.r}" y1="${Y(0, left)}" y2="${Y(0, left)}" stroke="var(--mut)" stroke-width="1"/>`;
  series.filter(s => s.area).forEach(s => { const a = s.area, idx = a.lo.map((v, i) => i).filter(i => a.lo[i] != null && a.hi[i] != null); g += `<polygon points="${idx.map(i => x(i) + ',' + Y(a.hi[i], left)).join(' ')} ${idx.slice().reverse().map(i => x(i) + ',' + Y(a.lo[i], left)).join(' ')}" fill="${s.color}" opacity=".22"/>`; });
  series.filter(s => !s.area).forEach(s => {
    const sc = s.right ? right : left; let pts = [], segs = [];
    s.data.forEach((v, i) => { if (v == null) { if (pts.length) segs.push(pts); pts = []; } else pts.push(x(i) + ',' + Y(v, sc)); });
    if (pts.length) segs.push(pts);
    segs.forEach(p => { g += `<polyline points="${p.join(' ')}" fill="none" stroke="${s.color}" stroke-width="${s.w || 2}" ${s.dash ? 'stroke-dasharray="5 4"' : ''}/>`; });
    const li = s.data.map((v, i) => v == null ? -1 : i).filter(i => i >= 0).pop();
    if (!opts.right && !opts.noLast && li != null) g += `<text x="${x(li) + 5}" y="${Y(s.data[li], sc) + 4}" font-size="12" fill="${s.color}">${f1(s.data[li])}</text>`;
  });
  months.forEach((m, i) => { if (opts.tick ? opts.tick(i, W) : (i % (W < 520 ? 12 : 6) === 0 || i === N - 1)) g += `<text x="${x(i)}" y="${H - 8}" text-anchor="middle" font-size="12" fill="var(--mut)">${esc(opts.xfmt ? opts.xfmt(m, i) : frMonth(m))}</text>`; });
  svg.innerHTML = g;
}

// ---------- Taux et financement ----------
const SCOL = {FR: 'var(--ink)', DE: '#7d8a92', IT: '#2f9c86', ES: '#f27406', BE: '#7a1fa2', NL: '#2772b2', PT: '#e8221f'};
let curveView = 'all';
const F = () => D.fin || {};
const sgn = (v, d = 0) => (v >= 0 ? '+' : '−') + fmt(Math.abs(v), d);
const at = (arr, i) => (i >= 0 && i < arr.length ? arr[i] : null);
function finCore() {
  const m = D.rates.monthly, L = m.months.length - 1, f = F(), inf = f.inflation;
  const infFR = inf ? inf.FR.filter(v => v != null) : [], infLast = infFR.length ? infFR[infFR.length - 1] : null;
  const infMonth = inf ? inf.months[inf.FR.map((v, i) => v == null ? -1 : i).filter(i => i >= 0).pop()] : null;
  const realM = inf ? m.months.map((mo, i) => { const k = inf.months.indexOf(mo); return k >= 0 && inf.FR[k] != null ? m.fr10[i] - inf.FR[k] : null; }) : [];
  return {m, L, f, inf, infLast, infMonth, realM};
}
function renderFin() {
  const {m, L, f, infLast, infMonth, realM} = finCore();
  const sv = f.sovereigns, c = f.curve, cr = f.credit;
  ['t-courbe', 't-jour'].forEach(id => $(id).hidden = !c); $('t-souv').hidden = !sv; $('t-infl').hidden = !f.inflation; $('t-credit').hidden = !cr;
  const spr = (m.fr10[L] - m.de10[L]) * 100;
  const it = sv ? at(sv.values.IT, sv.months.indexOf(m.months[L])) : null;
  const slope = c ? (c.today.all[MATSI('10Y')] - c.today.all[MATSI('2Y')]) * 100 : null;
  const realL = realM.filter(v => v != null).pop();
  const K = [
    ['OAT 10 ans, ' + frMonth(m.months[L]), f2(m.fr10[L]), '%', sgn((m.fr10[L] - m.fr10[L - 12]) * 100) + ' pb sur 12 mois', m.fr10[L] >= m.fr10[L - 12] ? 'up' : 'dn'],
    ['Écart OAT-Bund', f0(spr), 'pb', 'contre ' + f0((m.fr10[L - 12] - m.de10[L - 12]) * 100) + ' pb un an avant', 'mut'],
    ['Écart OAT-Italie', it == null ? 'n.d.' : sgn((m.fr10[L] - it) * 100), 'pb', it == null ? '' : (m.fr10[L] > it ? 'la France emprunte plus cher que l\'Italie' : 'la France emprunte moins cher que l\'Italie'), it != null && m.fr10[L] > it ? 'up' : 'mut'],
    ['Inflation France' + (infMonth ? ', ' + frMonth(infMonth) : ''), infLast == null ? 'n.d.' : f1(infLast), '%', 'IPCH sur un an', 'mut'],
    ['Taux réel 10 ans approché', realL == null ? 'n.d.' : f1(realL), '%', 'OAT moins inflation', 'mut'],
    ['Pente 10 ans - 2 ans', slope == null ? 'n.d.' : sgn(slope), 'pb', 'courbe zone euro au ' + (c ? frDate(c.today.date).slice(0, 5) : ''), 'mut']
  ];
  $('finKpis').innerHTML = K.map(k => `<div class="kpi"><div class="l">${esc(k[0])}</div><div class="v num">${esc(k[1])}<small>${esc(k[2])}</small></div><div class="d ${k[4]}">${esc(k[3])}</div></div>`).join('');
  $('rateLead').textContent = `L'OAT 10 ans est à ${f2(m.fr10[L])} % en ${frMonth(m.months[L])}, ${sgn((m.fr10[L] - m.fr10[L - 12]) * 100)} pb sur un an, et l'écart avec le Bund atteint ${f0(spr)} pb.` + (it != null && m.fr10[L] > it ? ` La France emprunte désormais plus cher que l'Italie (${f2(it)} %).` : '') + ` L'Euribor 3 mois est à ${f2(m.e3m[L])} % et le taux de dépôt de la BCE à ${f2(D.rates.dfr[0])} %.`;
  if (c) {
    const i10 = MATSI('10Y'), i2 = MATSI('2Y'), i30 = MATSI('30Y'), t = c.today.all, y = c.y1.all;
    $('curveLead').textContent = `Au ${frDate(c.today.date)}, l'État moyen de la zone euro emprunte à ${f2(t[i2])} % sur 2 ans, ${f2(t[i10])} % sur 10 ans et ${f2(t[i30])} % sur 30 ans. En un an, le 10 ans a pris ${sgn((t[i10] - y[i10]) * 100)} pb et la pente 2-10 ans est passée de ${sgn((y[i10] - y[i2]) * 100)} à ${sgn((t[i10] - t[i2]) * 100)} pb.` + ((t[i10] - t[i2]) < (y[i10] - y[i2]) ? ' Les taux courts ont monté plus vite que les taux longs : la courbe s\'aplatit.' : ' Les taux longs ont monté plus vite que les taux courts : la courbe se pentifie, ce qui renchérit surtout la dette longue des infrastructures.');
    const d = c.daily, n = d.dates.length - 1, i1y = d.dates.findIndex(x => x >= shiftYear(d.dates[n], -1));
    $('dailyLead').textContent = `Le 10 ans zone euro est à ${f2(d.all10[n])} % au ${frDate(d.dates[n])}, contre ${f2(d.all10[i1y])} % un an plus tôt. Plus haut sur deux ans : ${f2(Math.max(...d.all10.filter(v => v != null)))} %. Le taux de dépôt est passé de ${f2(d.dfr[i1y])} % à ${f2(d.dfr[n])} %.`;
  }
  if (sv) {
    const k = sv.months.length - 1, k12 = Math.max(0, k - 12), de = sv.values.DE[k], fr = sv.values.FR[k];
    $('souvH1').textContent = frMonth(sv.months[k]);
    const rows = sv.countries.map(c => ({...c, v: sv.values[c.id][k], v12: sv.values[c.id][k12]})).filter(r => r.v != null).sort((a, b) => b.v - a.v);
    $('souvTab').innerHTML = rows.map(r => `<tr><td><i style="display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:6px;background:${SCOL[r.id]}"></i>${esc(r.name)}</td><td class="n">${f2(r.v)} %</td><td class="n">${r.id === 'DE' ? '' : sgn((r.v - de) * 100)}</td><td class="n">${r.id === 'FR' ? '' : sgn((r.v - fr) * 100)}</td><td class="n">${r.v12 == null ? '' : sgn((r.v - r.v12) * 100) + ' pb'}</td></tr>`).join('');
    const rank = rows.findIndex(r => r.id === 'FR') + 1;
    $('souvLead').textContent = `En ${frMonth(sv.months[k])}, la France paie ${f2(fr)} % à 10 ans : ${rank === 1 ? 'le taux le plus élevé' : rank + 'e taux le plus élevé'} des ${rows.length} pays suivis, ${f0((fr - de) * 100)} pb au-dessus de l'Allemagne. Un an plus tôt, l'écart avec l'Allemagne était de ${f0((sv.values.FR[k12] - sv.values.DE[k12]) * 100)} pb. Pour un projet, cet écart pèse sur le taux sans risque retenu dans le coût des fonds propres.`;
    $('souvLeg').innerHTML = sv.countries.map(c => `<span><i style="background:${SCOL[c.id]}"></i>${esc(c.name)}</span>`).join('');
  }
  if (f.inflation) {
    const inf = f.inflation, ea = inf.EA.filter(v => v != null).pop();
    const k = inf.FR.map((v, i) => v == null ? -1 : i).filter(i => i >= 0).pop(), k12 = Math.max(0, k - 12);
    $('inflLead').textContent = `L'inflation française est à ${f1(inf.FR[k])} % sur un an en ${frMonth(inf.months[k])}, contre ${f1(inf.FR[k12])} % un an plus tôt, et ${f1(ea)} % dans la zone euro. Avec une OAT à ${f2(m.fr10[L])} %, le taux réel approché ressort à ${f1(realL)} %. Une inflation durable fait monter les OPEX d'un parc et réduit la valeur réelle de ses revenus si son tarif n'est pas entièrement indexé.`;
    $('inflLeg').innerHTML = [['Inflation France', '#e8221f'], ['Inflation zone euro', '#7d8a92'], ['Taux réel approché', 'var(--ink)']].map(x => `<span><i style="background:${x[1]}"></i>${x[0]}</span>`).join('');
  }
  const e = m.e3m[L];
  $('detteLead').textContent = `Avec un Euribor 3 mois à ${f2(e)} %, une dette projet à taux variable coûte autour de ${f1(e + 1.3)} à ${f1(e + 2.2)} %, contre ${f1(m.e3m[L - 12] + 1.3)} à ${f1(m.e3m[L - 12] + 2.2)} % il y a un an. Les prêteurs imposent en général une couverture de taux (swap) sur 70 à 100 % de la dette : le coût fixé dépend alors du swap du jour plus la marge.`;
  $('detteLeg').innerHTML = [['Euribor 3 mois', '#2772b2'], ['Fourchette Euribor + 1,3 à 2,2 pts', '#2772b2']].map((x, i) => `<span><i style="background:${x[1]};opacity:${i ? .3 : 1}"></i>${x[0]}</span>`).join('');
  if (cr) {
    const k = cr.cbi.length - 1, mo = cr.months[k], ie = m.months.indexOf(mo);
    $('creditLead').textContent = `Une entreprise française empruntait en moyenne à ${f2(cr.cbi[k])} % en ${frMonth(mo)}, contre ${f2(cr.cbi[Math.max(0, k - 12)])} % un an plus tôt` + (ie >= 0 ? `, soit ${f0((cr.cbi[k] - m.e3m[ie]) * 100)} pb au-dessus de l'Euribor 3 mois.` : '.');
    $('creditLeg').innerHTML = [['Coût du crédit aux entreprises', 'var(--ink)'], ['Euribor 3 mois', '#2772b2']].map(x => `<span><i style="background:${x[1]}"></i>${x[0]}</span>`).join('');
  }
  // tableau des taux du jour
  const yr = (arr) => at(arr, L - 12);
  const RT = [['Taux de dépôt BCE', D.rates.dfr[0], D.rates.dfr[1], c ? c.daily.dfr[c.daily.dates.findIndex(x => x >= shiftYear(c.daily.dates[c.daily.dates.length - 1], -1))] : null],
    ['Refinancement principal BCE', D.rates.mro[0], D.rates.mro[1], null], ['€STR', D.rates.estr[0], D.rates.estr[1], null],
    ['Euribor 3 mois (moy. mensuelle)', m.e3m[L], frMonth(m.months[L]), yr(m.e3m)]];
  if (c) { const i2 = MATSI('2Y'), i10 = MATSI('10Y'), i30 = MATSI('30Y'); RT.push(['Zone euro 2 ans', c.today.all[i2], frDate(c.today.date), c.y1.all[i2]], ['Zone euro 10 ans', c.today.all[i10], frDate(c.today.date), c.y1.all[i10]], ['Zone euro 10 ans AAA', c.today.aaa[i10], frDate(c.today.date), c.y1.aaa[i10]], ['Zone euro 30 ans', c.today.all[i30], frDate(c.today.date), c.y1.all[i30]]); }
  RT.push(['OAT 10 ans (moy. mensuelle)', m.fr10[L], frMonth(m.months[L]), yr(m.fr10)], ['Bund 10 ans (moy. mensuelle)', m.de10[L], frMonth(m.months[L]), yr(m.de10)]);
  if (cr) RT.push(['Crédit aux entreprises France', cr.cbi[cr.cbi.length - 1], frMonth(cr.months[cr.months.length - 1]), cr.cbi[Math.max(0, cr.cbi.length - 13)]]);
  $('rateTab').innerHTML = RT.map(r => `<tr><td>${esc(r[0])}</td><td class="n">${f2(r[1])} %</td><td class="n">${esc(r[2])}</td><td class="n">${r[3] == null ? '' : f2(r[3]) + ' %'}</td></tr>`).join('');
}
function MATSI(mat) { return F().curve ? F().curve.mats.indexOf(mat) : -1; }
function shiftYear(iso, n) { return (+iso.slice(0, 4) + n) + iso.slice(4); }
function drawFin() {
  if (!D) return;
  const {m, f, inf, realM} = finCore(), c = f.curve;
  if (c) {
    const v = curveView;
    drawLines($('curveSvg'), c.mats, [{data: c.y1[v], color: '#b9c0c4'}, {data: c.m3[v], color: '#7d8a92', dash: 1}, {data: c.today[v], color: 'var(--ink)', w: 3}], {unitL: ' %', noLast: true, tick: (i, W) => W >= 620 || ['1Y', '5Y', '10Y', '20Y', '30Y'].includes(c.mats[i]), xfmt: x => x.replace('M', ' mois').replace('Y', ' ans').replace('1 ans', '1 an')});
    $('curveTitle').textContent = 'Courbe des taux souverains de la zone euro' + (v === 'aaa' ? ', États notés AAA' : ', tous émetteurs') + ', en %';
    $('curveLeg').innerHTML = [[frDate(c.today.date), 'var(--ink)'], [frDate(c.m3.date) + ' (3 mois avant)', '#7d8a92'], [frDate(c.y1.date) + ' (1 an avant)', '#b9c0c4']].map(x => `<span><i style="background:${x[1]}"></i>${x[0]}</span>`).join('');
    const d = c.daily;
    drawLines($('dailySvg'), d.dates, [{data: d.dfr, color: '#e4a800', w: 2}, {data: d.all2, color: '#2772b2'}, {data: d.all10, color: 'var(--ink)', w: 2.5}], {unitL: ' %', xfmt: x => MOIS[+x.slice(5, 7) - 1] + ' ' + x.slice(2, 4), tick: (i, W) => { const x = d.dates[i], p = d.dates[i - 1]; return p && x.slice(5, 7) !== p.slice(5, 7) && (+x.slice(5, 7) - 1) % (W < 520 ? 6 : 3) === 0; }});
    $('dailyLeg').innerHTML = [['10 ans zone euro', 'var(--ink)'], ['2 ans zone euro', '#2772b2'], ['Taux de dépôt BCE', '#e4a800']].map(x => `<span><i style="background:${x[1]}"></i>${x[0]}</span>`).join('');
  }
  if (f.sovereigns) { const sv = f.sovereigns; drawLines($('souvSvg'), sv.months, sv.countries.map(c => ({data: sv.values[c.id], color: SCOL[c.id], w: c.id === 'FR' ? 3 : 1.6})), {unitL: ' %', noLast: true}); }
  if (inf) {
    const al = mo => inf.FR[inf.months.indexOf(mo)] ?? null, ale = mo => inf.EA[inf.months.indexOf(mo)] ?? null;
    drawLines($('inflSvg'), m.months, [{data: m.months.map(ale), color: '#7d8a92'}, {data: m.months.map(al), color: '#e8221f', w: 2.5}, {data: realM, color: 'var(--ink)', w: 2.5}], {unitL: ' %', zero: true});
  }
  drawLines($('detteSvg'), m.months, [{area: {lo: m.e3m.map(v => v + 1.3), hi: m.e3m.map(v => v + 2.2)}, color: '#2772b2', data: []}, {data: m.e3m, color: '#2772b2', w: 2.5}], {unitL: ' %', zero: true});
  if (f.credit) { const cr = f.credit; drawLines($('creditSvg'), cr.months, [{data: cr.months.map(mo => { const i = m.months.indexOf(mo); return i >= 0 ? m.e3m[i] : null; }), color: '#2772b2'}, {data: cr.cbi, color: 'var(--ink)', w: 2.5}], {unitL: ' %'}); }
}

// ---------- Gaz, CO2 et centrales ----------
const FU = () => D.fuels || null;
const lastIdx = arr => arr.map((v, i) => v == null ? -1 : i).filter(i => i >= 0).pop();
const monthTick = dates => (i, W) => { const x = dates[i], p = dates[i - 1]; return p && x.slice(5, 7) !== p.slice(5, 7) && (+x.slice(5, 7) - 1) % (W < 520 ? 6 : 3) === 0; };
const monthLabel = x => MOIS[+x.slice(5, 7) - 1] + ' ' + x.slice(2, 4);
function renderFuel() {
  const f = FU(); $('gaz').hidden = !f || !f.daily || !f.daily.dates.length; if ($('gaz').hidden) return;
  const d = f.daily, mo = f.monthly, n = d.dates.length - 1, h = f.hyp;
  const y1 = d.dates.findIndex(x => x >= shiftYear(d.dates[n], -1));
  const im = lastIdx(mo.ttf), imc = lastIdx(mo.css), ib = lastIdx(d.brent);
  const eua = d.eua[n], eua1 = d.eua[Math.max(0, y1)];
  const co2g = eua * h.gas_ef / h.gas_eff;
  const K = [
    ['CO2 (EUA), ' + frDate(d.fresh.eua || d.dates[n]).slice(0, 5), f1(eua), '€/t', sgn(pct(eua, eua1), 0) + ' % sur un an', eua >= eua1 ? 'up' : 'dn'],
    ['Coût CO2 d\'une centrale gaz', f1(co2g), '€/MWh', '0,404 t de CO2 par MWh produit', 'mut'],
    ['Gaz TTF, ' + (im != null ? moisCourt(mo.months[im]) : ''), im == null ? 'n.d.' : f1(mo.ttf[im]), '€/MWh', im == null ? '' : 'moyenne mensuelle FMI', 'mut'],
    ['Coût d\'une centrale gaz, ' + (im != null ? moisCourt(mo.months[im]) : ''), im == null || mo.gas_mc[im] == null ? 'n.d.' : f0(mo.gas_mc[im]), '€/MWh', im == null || mo.gas_mc[im] == null ? '' : 'spot base ' + f0(mo.base[im]) + ' €/MWh', 'mut'],
    ['Marge gaz en base, ' + (imc != null ? moisCourt(mo.months[imc]) : ''), imc == null ? 'n.d.' : sgn(mo.css[imc], 1), '€/MWh', imc == null ? '' : 'pointe : ' + sgn(mo.css_peak[imc], 1) + ' €', imc != null && mo.css[imc] < 0 ? 'up' : 'mut'],
    ['Brent, ' + (ib != null ? frDate(d.fresh.brent || d.dates[ib]).slice(0, 5) : ''), ib == null ? 'n.d.' : f0(d.brent[ib]), '$/b', ib == null ? '' : f0(d.brent_eur[ib]) + ' €/baril', 'mut']
  ];
  $('fuelKpis').innerHTML = K.map(k => `<div class="kpi"><div class="l">${esc(k[0])}</div><div class="v num">${esc(k[1])}<small>${esc(k[2])}</small></div><div class="d ${k[4]}">${esc(k[3])}</div></div>`).join('');
  const share = im != null && mo.gas_mc[im] ? (mo.eua[im] * h.gas_ef / h.gas_eff) / mo.gas_mc[im] * 100 : null;
  $('fuelLead').textContent = `Quand une centrale gaz fixe le prix de l'électricité, ce prix suit le gaz et le CO2. Le quota de CO2 coûte ${f1(eua)} €/t, soit ${f1(co2g)} €/MWh pour une centrale gaz.` + (im != null && mo.gas_mc[im] ? ` En ${moisLong(mo.months[im])}, cette centrale produisait à ${f0(mo.gas_mc[im])} €/MWh, dont ${f0(share)} % de CO2, pour un spot base de ${f0(mo.base[im])} €/MWh.` : '');
  const mx = Math.max(...d.eua.filter(v => v != null)), mn = Math.min(...d.eua.filter(v => v != null));
  $('co2Lead').textContent = `Le quota est à ${f2(eua)} €/t au ${frDate(d.fresh.eua || d.dates[n])}, contre ${f2(eua1)} € un an plus tôt. Sur la période affichée, il a évolué entre ${f0(mn)} et ${f0(mx)} €/t.`;
  if (im != null && mo.gas_mc[im]) {
    const i12 = Math.max(0, im - 12);
    $('coutLead').textContent = `En ${moisLong(mo.months[im])}, le gaz coûtait ${f1(mo.ttf[im])} €/MWh, soit ${f0(mo.ttf[im] / h.gas_eff)} € de combustible par MWh produit, plus ${f0(mo.eua[im] * h.gas_ef / h.gas_eff)} € de CO2.` + (mo.gas_mc[i12] ? ` Un an plus tôt, le total était de ${f0(mo.gas_mc[i12])} €/MWh.` : '');
  }
  $('coutLeg').innerHTML = [['Gaz consommé', '#e8221f'], ['Quotas de CO2', '#7d8a92']].map(x => `<span><i style="background:${x[1]}"></i>${x[0]}</span>`).join('');
  if (imc != null) {
    const pos = mo.css.filter(v => v != null && v > 0).length, tot = mo.css.filter(v => v != null).length;
    $('mcLead').textContent = `Le spot français suit le coût de la centrale gaz quand elle est appelée en Europe, et tombe en dessous quand le nucléaire et les renouvelables suffisent. ` + (pos === 0 ? `Sur les ${tot} derniers mois connus, le spot base est toujours resté sous ce coût : en France, la centrale gaz ne fixe le prix qu'une partie des heures.` : `Le spot base a dépassé ce coût ${pos} mois sur ${tot}.`);
    $('spreadLead').textContent = `En ${moisLong(mo.months[imc])}, une centrale gaz vendant en base gagnait ${sgn(mo.css[imc], 1)} €/MWh avant coûts fixes, et ${sgn(mo.css_peak[imc], 1)} € sur les heures de pointe. ` + (mo.css[imc] < 0 ? 'Une marge négative en base signifie que la centrale ne tourne que sur les heures les mieux payées.' : 'Une marge positive en base signifie que la centrale peut tourner en continu.');
  }
  $('mcLeg').innerHTML = [['Spot base France', 'var(--ink)'], ['Coût centrale gaz', '#e8221f'], ['Coût centrale charbon', '#8a5a44']].map(x => `<span><i style="background:${x[1]}"></i>${x[0]}</span>`).join('');
  $('spreadLeg').innerHTML = [['Marge gaz en base', '#e8221f'], ['Marge gaz en pointe', '#f27406'], ['Marge charbon en base', '#8a5a44']].map(x => `<span><i style="background:${x[1]}"></i>${x[0]}</span>`).join('');
  if (ib != null) {
    const b1 = d.brent[Math.max(0, y1)];
    $('brentLead').textContent = `Le Brent cote ${f2(d.brent[ib])} $ le baril au ${frDate(d.fresh.brent || d.dates[ib])}, contre ${f2(b1)} $ un an plus tôt (${sgn(pct(d.brent[ib], b1), 0)} %). En euros : ${f2(d.brent_eur[ib])} €.`;
  }
  $('brentLeg').innerHTML = [['$/baril', 'var(--ink)'], ['€/baril', '#2772b2']].map(x => `<span><i style="background:${x[1]}"></i>${x[0]}</span>`).join('');
  const T = mo.months.map((m, i) => i).slice(-13).reverse();
  const c = v => v == null ? '' : f1(v), cs = v => v == null ? '' : sgn(v, 1);
  $('gTab').innerHTML = T.map(i => `<tr><td>${moisCourt(mo.months[i])}</td><td class="n">${c(mo.ttf[i])}</td><td class="n">${c(mo.eua[i])}</td><td class="n">${c(mo.gas_mc[i])}</td><td class="n">${c(mo.coal_mc[i])}</td><td class="n">${c(mo.base[i])}</td><td class="n">${cs(mo.css[i])}</td><td class="n">${cs(mo.css_peak[i])}</td><td class="n">${cs(mo.cds[i])}</td></tr>`).join('');
}
function drawFuel() {
  const f = FU(); if (!f || !f.daily || !f.daily.dates.length) return;
  const d = f.daily, mo = f.monthly, h = f.hyp;
  drawLines($('co2Svg'), d.dates, [{data: d.eua, color: 'var(--ink)', w: 2.5}], {unitL: ' €', xfmt: monthLabel, tick: monthTick(d.dates)});
  drawLines($('brentSvg'), d.dates, [{data: d.brent, color: 'var(--ink)', w: 2.5}, {data: d.brent_eur, color: '#2772b2'}], {unitL: '', xfmt: monthLabel, tick: monthTick(d.dates)});
  const idx = mo.months.map((m, i) => i).filter(i => mo.ttf[i] != null && mo.eua[i] != null);
  drawStackBars($('coutSvg'), idx.map(i => mo.months[i]), [{color: '#e8221f', data: idx.map(i => mo.ttf[i] / h.gas_eff)}, {color: '#7d8a92', data: idx.map(i => mo.eua[i] * h.gas_ef / h.gas_eff)}], idx.map(() => false));
  drawLines($('mcSvg'), mo.months, [{data: mo.coal_mc, color: '#8a5a44'}, {data: mo.gas_mc, color: '#e8221f', w: 2.5}, {data: mo.base, color: 'var(--ink)', w: 2.5}], {unitL: ' €', noLast: true});
  drawLines($('spreadSvg'), mo.months, [{data: mo.cds, color: '#8a5a44'}, {data: mo.css_peak, color: '#f27406'}, {data: mo.css, color: '#e8221f', w: 2.5}], {unitL: ' €', zero: true, noLast: true});
}

// ---------- Journal officiel et appels d'offres ----------
let joTag = 'Tous', joShow = 25;
function renderJO() {
  const v = D.veille; $('r-jo').hidden = !v || !v.textes || !v.textes.length; if ($('r-jo').hidden) return;
  const T = v.textes, counts = {};
  T.forEach(t => t.tags.forEach(g => counts[g] = (counts[g] || 0) + 1));
  const tags = ['Tous', ...Object.keys(counts).sort((a, b) => counts[b] - counts[a])];
  $('joChips').innerHTML = tags.map(t => `<button data-t="${esc(t)}" aria-pressed="${t === joTag}">${esc(t)}${t === 'Tous' ? '' : ' · ' + counts[t]}</button>`).join('');
  const q = $('joQ').value.trim().toLowerCase();
  const rows = T.filter(t => (joTag === 'Tous' || t.tags.includes(joTag)) && (!q || (t.titre + ' ' + t.ministere + ' ' + t.nor).toLowerCase().includes(q)));
  $('joTab').innerHTML = rows.slice(0, joShow).map(t => `<tr><td class="nowrap">${frDate(t.date)}</td><td><a href="${esc(t.url)}" target="_blank" rel="noopener">${esc(t.titre)}</a><br><span class="src">${esc(t.nature)}${t.ministere ? ' · ' + esc(t.ministere) : ''}</span></td><td>${t.tags.map(x => `<span class="tag">${esc(x)}</span>`).join('')}</td></tr>`).join('');
  $('joEmpty').hidden = rows.length > 0; $('joMore').hidden = rows.length <= joShow;
  const d0 = T[T.length - 1].date, d1 = T[0].date, w = T.filter(t => t.date >= new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10)).length;
  $('joLead').textContent = `${T.length} textes liés à l'énergie publiés au Journal officiel entre le ${frDate(d0)} et le ${frDate(d1)}, dont ${w} ces 7 derniers jours. Chaque titre renvoie au texte sur Légifrance.`;
}
const AOC = {'Éolien terrestre': '#2f9c86', 'PV sol': '#f27406', 'PV bâtiment': '#e4a800', 'Neutre (PV)': '#e8221f', 'Neutre (éolien)': '#7d8a92', 'Petit PV bâtiment (100-500 kWc)': '#7a1fa2'};
const ymIdx = ym => (+ym.slice(0, 4)) * 12 + (+(ym.slice(5, 7) || 6)) - 1;
let aoSel = 'Tous';
function renderAO() {
  const A = (R.appels_offres || []); $('r-ao').hidden = !A.length; if (!A.length) return;
  const fams = [...new Set(A.map(r => r.ao))];
  if (!$('aoSel').options.length) $('aoSel').innerHTML = ['Tous', ...fams].map(f => `<option>${esc(f)}</option>`).join('');
  const rows = A.filter(r => aoSel === 'Tous' || r.ao === aoSel).sort((a, b) => ymIdx(b.depot) - ymIdx(a.depot) || a.ao.localeCompare(b.ao));
  const num = (v, d = 0) => v == null ? '' : fmt(v, d);
  const mlab = ym => ym.length === 4 ? ym : MOIS[+ym.slice(5, 7) - 1] + ' ' + ym.slice(0, 4);
  $('aoTab').innerHTML = rows.map(r => `<tr><td><i style="display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:6px;background:${AOC[r.ao] || 'var(--mut)'}"></i>${esc(r.ao)}</td><td class="n">${r.periode}</td><td class="n">${esc(mlab(r.depot))}</td><td class="n">${num(r.appele)}</td><td class="n">${num(r.retenu_mw, 1)}</td><td class="n">${num(r.laureats)}</td><td class="n"><b>${f2(r.prix)}</b></td><td><a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.source)}</a>${r.note ? '<br><span class="src">' + esc(r.note) + '</span>' : ''}</td></tr>`).join('');
  const last = f => A.filter(r => r.ao === f).sort((a, b) => ymIdx(b.depot) - ymIdx(a.depot));
  const e = last('Éolien terrestre'), pv = last('PV sol'), pb = last('PV bâtiment');
  $('aoLead').textContent = `Les prix des lauréats ont fortement baissé sur les dernières périodes : ${f2(pv[0].prix)} €/MWh pour le PV au sol (${pv[0].periode}e période, contre ${f2(pv[1].prix)} € à la précédente), ${f2(pb[0].prix)} € pour le PV sur bâtiment et ${f2(e[0].prix)} € pour l'éolien terrestre. Plus de dossiers pour un volume fixe pousse les candidats à baisser leur prix. Pour un investisseur, c'est un tarif garanti plus bas, donc moins de marge pour absorber une hausse des taux ou du CAPEX.`;
  $('aoLeg').innerHTML = fams.map(f => `<span><i style="background:${AOC[f] || 'var(--mut)'}"></i>${esc(f)}</span>`).join('');
}
function drawAO() {
  const A = (R && R.appels_offres) || [], svg = $('aoSvg'), W = svg.clientWidth, H = svg.clientHeight; if (!A.length || !W) return;
  const P = {l: 44, r: 12, t: 12, b: 26}, xs = A.map(r => ymIdx(r.depot)), x0 = Math.min(...xs) - 1, x1 = Math.max(...xs) + 1;
  const pv = A.map(r => r.prix), st = nice((Math.max(...pv) - 50) / 4), lo = Math.floor(50 / st) * st, hi = Math.ceil(Math.max(...pv) / st) * st;
  const X = v => P.l + (v - x0) / (x1 - x0) * (W - P.l - P.r), Y = v => H - P.b - (v - lo) / (hi - lo) * (H - P.t - P.b);
  let g = axisY(W, H, P, lo, hi, st, v => v + ' €');
  for (let y = Math.ceil((x0 + 1) / 12); y * 12 <= x1; y++) g += `<line x1="${X(y * 12)}" x2="${X(y * 12)}" y1="${P.t}" y2="${H - P.b}" stroke="var(--line)"/><text x="${X(y * 12 + 6)}" y="${H - 8}" text-anchor="middle" font-size="12" fill="var(--mut)">${y}</text>`;
  [...new Set(A.map(r => r.ao))].forEach(f => {
    const pts = A.filter(r => r.ao === f).sort((a, b) => ymIdx(a.depot) - ymIdx(b.depot)), c = AOC[f] || 'var(--mut)', on = aoSel === 'Tous' || aoSel === f;
    g += `<g opacity="${on ? 1 : .18}"><polyline points="${pts.map(r => X(ymIdx(r.depot)) + ',' + Y(r.prix)).join(' ')}" fill="none" stroke="${c}" stroke-width="2.2"/>` + pts.map(r => `<circle cx="${X(ymIdx(r.depot))}" cy="${Y(r.prix)}" r="3.5" fill="${c}"><title>${esc(f)}, ${r.periode}e période : ${f2(r.prix)} €/MWh</title></circle>`).join('') + '</g>';
  });
  svg.innerHTML = g;
}

// ---------- Batteries ----------
const BS = () => D.bess || null;
let revView = 'd';
const sum = a => a.reduce((x, y) => x + (y || 0), 0);
function fcrDaily() { const f = (BS() || {}).fcr || {}; return Object.entries(f).map(([d, v]) => [d, sum(v)]).sort((a, b) => a[0] < b[0] ? -1 : 1); }
function bessStats() {
  const b = BS(), sp = b.spreads, d = sp.daily, n = d.dates.length - 1;
  const last365 = i => i > n - 365, arbYear = h => sum(d['arb' + h].filter((v, i) => last365(i)));
  const F = fcrDaily(), F30 = F.slice(-30), F365 = F.slice(-365);
  const fcrAvg = F365.length ? sum(F365.map(x => x[1])) / F365.length : null;
  const tb30 = d.tb2.slice(-30), tb30p = d.tb2.slice(-395, -365);
  return {b, sp, d, n, arbYear, F, fcrAvg, fcr30: F30.length ? sum(F30.map(x => x[1])) / F30.length : null, fcrDays: F365.length,
    tb30: sum(tb30) / tb30.length, tb30p: tb30p.length ? sum(tb30p) / tb30p.length : null, days365: Math.min(365, n + 1)};
}
function renderBess() {
  const b = BS(); $('bess').hidden = !b || !b.spreads; if ($('bess').hidden) return;
  const S = bessStats(), d = S.d, n = S.n, p = b.parc, u = b.usage;
  const arb2 = S.arbYear(2) * 365 / S.days365, maxDis = u && u.bat_dis.length ? Math.max(...u.bat_dis) : null;
  const K = [
    ['TB2 du ' + frDate(d.dates[n]).slice(0, 5), f0(d.tb2[n]), '€/MWh', 'écart 2 h chères / 2 h creuses', 'mut'],
    ['TB2 moyen sur 30 jours', f0(S.tb30), '€/MWh', S.tb30p ? 'contre ' + f0(S.tb30p) + ' € un an plus tôt' : '', S.tb30p && S.tb30 > S.tb30p ? 'up' : 'mut'],
    ['Arbitrage théorique 2 h, 12 mois', f0(arb2 / 1000), 'k€/MW', 'plafond, prévision parfaite', 'mut'],
    ['FCR France, ' + (S.fcrDays >= 330 ? '12 mois' : S.fcrDays + ' derniers jours'), S.fcrAvg == null ? 'n.d.' : f0(S.fcrAvg * 365 / 1000), 'k€/MW/an', S.fcr30 == null ? '' : f0(S.fcr30) + ' €/MW/jour sur 30 jours', 'mut'],
    ['Batteries en service', p ? f0(p.bat_mw) : 'n.d.', 'MW', p ? f0(p.bat_mwh) + ' MWh, ' + f0(p.bat_n) + ' sites' : '', 'mut'],
    ['Décharge max sur 7 jours', maxDis == null ? 'n.d.' : f0(maxDis), 'MW', 'RTE éCO2mix', 'mut']
  ];
  $('bessKpis').innerHTML = K.map(k => `<div class="kpi"><div class="l">${esc(k[0])}</div><div class="v num">${esc(k[1])}<small>${esc(k[2])}</small></div><div class="d ${k[4]}">${esc(k[3])}</div></div>`).join('');
  $('bessLead').textContent = `Une batterie gagne de l'argent en achetant l'électricité aux heures creuses pour la revendre aux heures chères, ou en réservant sa puissance au réseau (réserve primaire FCR). Sur les 12 derniers mois, une batterie de 1 MW / 2 MWh aurait pu gagner au plus ${f0(arb2 / 1000)} k€ par MW en arbitrage parfait` + (S.fcrAvg != null ? `, contre environ ${f0(S.fcrAvg * 365 / 1000)} k€ par MW en FCR.` : '.');
  const M = S.sp.monthly, k = M.months.length - 1;
  const best = M.months[M.tb2.indexOf(Math.max(...M.tb2))];
  $('tbLead').textContent = `En ${moisLong(M.months[k])}, l'écart moyen entre les 2 heures les plus chères et les 2 moins chères de la journée est de ${f0(M.tb2[k])} €/MWh (${f0(M.tb4[k])} € sur 4 heures). Le mois le plus favorable de la période est ${moisLong(best)}, avec ${f0(Math.max(...M.tb2))} €/MWh. Les spreads montent avec les prix négatifs du midi et les pointes du soir.`;
  $('tbLeg').innerHTML = [['TB1', '#e8221f'], ['TB2', 'var(--ink)'], ['TB4', '#2772b2']].map(x => `<span><i style="background:${x[1]}"></i>${x[0]}</span>`).join('');
  $('revLeg').innerHTML = [['Arbitrage théorique 2 h', '#f27406'], ['FCR (6 blocs de 4 h)', '#2f9c86']].map(x => `<span><i style="background:${x[1]}"></i>${x[0]}</span>`).join('');
  const F90 = S.F.slice(-90), A90 = d.arb2.slice(-90);
  $('revLead').textContent = `Sur 90 jours, l'arbitrage théorique rapporte en moyenne ${f0(sum(A90) / A90.length)} € par MW et par jour` + (F90.length ? `, la réserve primaire ${f0(sum(F90.map(x => x[1])) / F90.length)} €.` : '.') + ' Les deux ne se cumulent pas sur la même puissance : un opérateur répartit sa batterie entre les marchés selon les prix.';
  const nb = D.elec && D.elec.neighbours;
  if (nb && nb.tb2) {
    const j = nb.months.length - 1, rows = nb.zones.map(z => ({...z, v: nb.tb2[z.id][j]})).filter(r => r.v != null).sort((a, b) => b.v - a.v);
    $('tbnLead').textContent = `En ${moisLong(nb.months[j])}, le TB2 le plus élevé est en ${rows[0].name} (${f0(rows[0].v)} €/MWh) ; la France est ${rows.findIndex(r => r.id === 'FR') + 1}e sur ${rows.length} avec ${f0(nb.tb2.FR[j])} €. Plus le spread est large, plus l'arbitrage rapporte.`;
    $('tbnLeg').innerHTML = nb.zones.map(z => `<span><i style="background:${NBC[z.id]}"></i>${esc(z.name)}</span>`).join('');
  } else $('b-voisins').hidden = true;
  if (u && u.t.length) {
    const ch = Math.min(...u.bat_ch), st = Math.max(...u.step_turb);
    $('useLead').textContent = `Sur 7 jours, les batteries ont déchargé jusqu'à ${f0(maxDis)} MW et chargé jusqu'à ${f0(-ch)} MW` + (p ? `, pour ${f0(p.bat_mw)} MW raccordés.` : '.') + ` Les STEP, beaucoup plus grandes, ont turbiné jusqu'à ${f1(st / 1000)} GW` + (p && p.step_mw ? ` (${f1(p.step_mw / 1000)} GW installés).` : '.');
    $('useLeg').innerHTML = [['Décharge batteries', '#2f9c86'], ['Charge batteries', '#e8221f'], ['Prix spot (axe droit)', '#7a1fa2']].map(x => `<span><i style="background:${x[1]}"></i>${x[0]}</span>`).join('');
    $('stepLeg').innerHTML = [['Turbinage STEP', '#2772b2'], ['Pompage STEP', '#e4a800']].map(x => `<span><i style="background:${x[1]}"></i>${x[0]}</span>`).join('');
  } else $('b-usage').hidden = true;
  if (p && p.years) {
    const k = p.years.length - 1, ytd = p.years[k] === +p.last.slice(0, 4);
    $('parcLead').textContent = `Le registre national compte ${f0(p.bat_mw)} MW de batteries en service (${f0(p.bat_mwh)} MWh), sur ${f0(p.bat_n)} sites. ${ytd ? `En ${p.years[k]}, ${f0(p.mw_y[k])} MW ont été mis en service au ${frDate(p.last)}, contre ${f0(p.mw_y[k - 1])} MW sur toute l'année ${p.years[k - 1]}.` : ''} Les données du registre ont quelques mois de retard sur le terrain.`;
  }
}
function drawBess() {
  const b = BS(); if (!b || !b.spreads) return;
  const M = b.spreads.monthly;
  drawLines($('tbSvg'), M.months, [{data: M.tb4, color: '#2772b2'}, {data: M.tb1, color: '#e8221f'}, {data: M.tb2, color: 'var(--ink)', w: 2.5}], {unitL: ' €'});
  const F = Object.fromEntries(fcrDaily());
  if (revView === 'd') {
    const d = b.spreads.daily, ds = d.dates.slice(-90);
    drawLines($('revSvg'), ds, [{data: d.arb2.slice(-90), color: '#f27406', w: 2}, {data: ds.map(x => F[x] ?? null), color: '#2f9c86', w: 2.5}], {unitL: ' €', zero: true, noLast: true, xfmt: x => frDate(x).slice(0, 5), tick: (i, W) => i % (W < 520 ? 30 : 15) === 0});
    $('revTitle').textContent = 'Revenu par MW et par jour : arbitrage théorique et réserve primaire (FCR), en €';
  } else {
    const fm = {}; Object.entries(F).forEach(([d, v]) => { (fm[d.slice(0, 7)] = fm[d.slice(0, 7)] || []).push(v); });
    const ms = M.months, full = m => fm[m] && fm[m].length >= 25;
    drawLines($('revSvg'), ms, [{data: M.arb2.map(v => v / 1000), color: '#f27406', w: 2}, {data: ms.map(m => full(m) ? sum(fm[m]) / 1000 : null), color: '#2f9c86', w: 2.5}], {unitL: ' k€', zero: true, noLast: true});
    $('revTitle').textContent = 'Revenu par MW et par mois : arbitrage théorique et réserve primaire (FCR), en k€';
  }
  const nb = D.elec && D.elec.neighbours;
  if (nb && nb.tb2) drawLines($('tbnSvg'), nb.months, nb.zones.map(z => ({data: nb.tb2[z.id], color: NBC[z.id], w: z.id === 'FR' ? 3 : 1.6})), {unitL: ' €', noLast: true});
  const u = b.usage;
  if (u && u.t.length) {
    const days = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'], tick = (i, W) => u.t[i].endsWith('T12'), xf = x => days[new Date(x.slice(0, 10) + 'T12:00').getDay()] + ' ' + x.slice(8, 10);
    const w = D.elec && D.elec.week, pmap = w ? Object.fromEntries(w.t.map((t, i) => [t, w.price[i]])) : {};
    drawLines($('useSvg'), u.t, [{data: u.bat_ch, color: '#e8221f'}, {data: u.bat_dis, color: '#2f9c86', w: 2}, {data: u.t.map(t => pmap[t] ?? null), color: '#7a1fa2', right: true}], {right: true, unitL: '', unitR: ' €', zero: true, tick, xfmt: xf});
    const p = b.parc; if (p && p.years) drawBars($('parcSvg'), p.years.map(String), p.mw_y, 1, 'MW');
    drawLines($('stepSvg'), u.t, [{data: u.step_pump, color: '#e4a800'}, {data: u.step_turb, color: '#2772b2', w: 2}], {unitL: '', zero: true, noLast: true, tick, xfmt: xf});
  }
}
const BDEF = {mw: 10, h: 2, capex: 300, opex: 10, real: 70, fcr: 30, deg: 2};
const BFIELDS = [['mw', 'Puissance (MW)', 1], ['h', 'Durée (1, 2 ou 4 h)', 1], ['capex', 'CAPEX (€/kWh)', 10], ['opex', 'OPEX (€/kW/an)', 1], ['real', 'Taux de réalisation de l\'arbitrage (%)', 5], ['fcr', 'Part de la puissance en FCR (%)', 5], ['deg', 'Baisse annuelle des revenus (%)', 0.5]];
let BV = {...BDEF};
function bessCalc() {
  BFIELDS.forEach(([k]) => { const v = parseFloat($('b-' + k).value); if (!isNaN(v)) BV[k] = v; });
  const S = bessStats(), h = BV.h >= 3 ? 4 : BV.h >= 2 ? 2 : 1;
  const arb = S.arbYear(h) * 365 / S.days365 * BV.real / 100, fcr = (S.fcrAvg || 0) * 365;
  const perMW = arb * (1 - BV.fcr / 100) + fcr * BV.fcr / 100, opex = BV.opex * 1000, net = perMW - opex;
  const capex = BV.capex * 1000 * h * BV.mw, tot = perMW * BV.mw;
  const cf = [-capex]; for (let t = 1; t <= 15; t++) cf.push((perMW * Math.pow(1 - BV.deg / 100, t - 1) - opex) * BV.mw);
  $('bRev').textContent = f0(perMW / 1000) + ' k€/MW'; $('bTot').textContent = meur(tot); $('bCapex').textContent = meur(capex);
  $('bPay').textContent = net > 0 ? f1(capex / (net * BV.mw)) + ' ans' : 'jamais'; $('bIrr').textContent = pc(irr(cf));
  $('bArb').textContent = f0(arb * (1 - BV.fcr / 100) / 1000) + ' k€/MW'; $('bFcr').textContent = f0(fcr * BV.fcr / 100 / 1000) + ' k€/MW';
  $('bNote').textContent = `Batterie de ${f0(BV.mw)} MW / ${f0(BV.mw * h)} MWh. Arbitrage ${h} h des 12 derniers mois : ${f0(S.arbYear(h) * 365 / S.days365 / 1000)} k€/MW en théorie, ${f0(arb / 1000)} k€ à ${f0(BV.real)} % de réalisation. FCR : ${S.fcrAvg == null ? 'pas encore de données' : f0(fcr / 1000) + ' k€/MW/an au prix moyen ' + (S.fcrDays >= 330 ? 'des 12 derniers mois' : 'des ' + S.fcrDays + ' derniers jours disponibles')}. TRI avant impôt et sans dette, sur 15 ans.`;
}
function initBessCalc() {
  $('bInputs').innerHTML = BFIELDS.map(([k, l, st]) => `<div><label for="b-${k}">${l}</label><input id="b-${k}" type="number" inputmode="decimal" step="${st}" value="${BV[k]}"></div>`).join('');
  $('bInputs').addEventListener('input', bessCalc); bessCalc();
}

// ---------- Croiser ----------
function crossSeries() {
  const m = D.rates.monthly, sp = Object.fromEntries(D.spot.monthly);
  return {
    spot: {name: 'Prix spot moyen (€/MWh)', data: m.months.map(k => sp[k] ?? null), unit: ' €'},
    fr10: {name: 'OAT 10 ans (%)', data: m.fr10, unit: ' %'},
    de10: {name: 'Bund 10 ans (%)', data: m.de10, unit: ' %'},
    spread: {name: 'Spread OAT-Bund (pb)', data: m.fr10.map((v, i) => Math.round((v - m.de10[i]) * 100)), unit: ' pb'},
    e3m: {name: 'Euribor 3 mois (%)', data: m.e3m, unit: ' %'},
    dfr: {name: 'Taux de dépôt BCE (%)', data: m.dfr, unit: ' %'},
    ...(D.fuels && D.fuels.monthly ? (() => { const fm = D.fuels.monthly, at = k => m.months.map(mo => { const i = fm.months.indexOf(mo); return i >= 0 ? fm[k][i] : null; });
      return {ttf: {name: 'Gaz TTF (€/MWh)', data: at('ttf'), unit: ' €'}, eua: {name: 'Quota de CO2 (€/t)', data: at('eua'), unit: ' €'}, gasmc: {name: 'Coût centrale gaz (€/MWh)', data: at('gas_mc'), unit: ' €'}}; })() : {})
  };
}
function pearson(a, b) {
  const p = a.map((v, i) => [v, b[i]]).filter(([u, v]) => u != null && v != null); const n = p.length; if (n < 6) return null;
  const ma = p.reduce((s, q) => s + q[0], 0) / n, mb = p.reduce((s, q) => s + q[1], 0) / n;
  let c = 0, va = 0, vb = 0; p.forEach(([u, v]) => { c += (u - ma) * (v - mb); va += (u - ma) ** 2; vb += (v - mb) ** 2; });
  return va && vb ? c / Math.sqrt(va * vb) : null;
}
function drawCross() {
  if (!D) return; const S = crossSeries(), a = S[$('serA').value], b = S[$('serB').value];
  drawLines($('crossSvg'), D.rates.monthly.months, [{data: a.data, color: 'var(--ink)', w: 2.5}, {data: b.data, color: '#e8221f', right: true}], {right: true, unitL: a.unit, unitR: b.unit});
  const r = pearson(a.data, b.data);
  $('corr').innerHTML = `<b style="border-bottom:3px solid var(--ink)">${esc(a.name)}</b> et <b style="border-bottom:3px solid #e8221f">${esc(b.name)}</b> : corrélation ${r == null ? 'non calculable' : f2(r)}` + (r == null ? '' : ` (${Math.abs(r) > .7 ? 'forte' : Math.abs(r) > .4 ? 'moyenne' : 'faible'}, ${r >= 0 ? 'elles montent ensemble' : 'elles vont en sens inverse'}). Une corrélation ne prouve pas un lien de cause.`);
}

// ---------- Textes et agenda ----------
let tag = 'Tous';
function renderReg() {
  const tags = ['Tous', ...new Set(R.textes.flatMap(t => t.tags))];
  $('chips').innerHTML = tags.map(t => `<button data-t="${esc(t)}" aria-pressed="${t === tag}">${esc(t)}</button>`).join('');
  const q = $('q').value.trim().toLowerCase();
  const rows = R.textes.filter(t => (tag === 'Tous' || t.tags.includes(tag)) && (!q || (t.titre + ' ' + t.change + ' ' + t.source).toLowerCase().includes(q))).sort((a, b) => b.date.localeCompare(a.date));
  $('regTab').innerHTML = rows.map(t => `<tr><td class="nowrap">${frDate(t.date)}</td><td><b>${esc(t.titre)}</b><br>${t.tags.map(x => `<span class="tag">${esc(x)}</span>`).join('')}</td><td>${esc(t.change)}</td><td><a href="${esc(t.url)}" target="_blank" rel="noopener">${esc(t.source)}</a></td></tr>`).join('');
  $('regEmpty').hidden = rows.length > 0;
  const today = new Date().toISOString().slice(0, 10);
  $('agTab').innerHTML = R.agenda.filter(a => a.date >= today).map((a, i) => `<tr><td class="nowrap"><span class="tag">${esc(a.approx || frDate(a.date))}</span></td><td><b>${esc(a.titre)}</b></td><td>${esc(a.pourquoi)}</td></tr>`).join('');
  $('regMaj').textContent = 'Textes et agenda relus le ' + frDate(R.maj) + '. Les dates marquées comme indicatives sont celles annoncées par l\'administration.';
}
function icsEvent(a) {
  const d = a.date.replace(/-/g, ''), uid = d + '-' + a.titre.replace(/\W+/g, '').slice(0, 20) + '@terminal-energie';
  const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  const clean = s => s.replace(/[,;\\]/g, m => '\\' + m);
  const lines = ['BEGIN:VEVENT', 'UID:' + uid, 'DTSTAMP:' + stamp];
  if (a.heure && !a.approx) { const h = a.heure.replace(':', ''); lines.push(`DTSTART;TZID=Europe/Paris:${d}T${h}00`, `DURATION:PT1H`); }
  else { const e = new Date(a.date + 'T12:00:00Z'); e.setUTCDate(e.getUTCDate() + 1); lines.push('DTSTART;VALUE=DATE:' + d, 'DTEND;VALUE=DATE:' + e.toISOString().slice(0, 10).replace(/-/g, '')); }
  lines.push('SUMMARY:' + clean(a.titre + (a.approx ? ' (date indicative : ' + a.approx + ')' : '')), 'DESCRIPTION:' + clean(a.pourquoi + ' Source : Terminal Énergie France.'));
  if (a.url) lines.push('URL:' + a.url);
  lines.push('END:VEVENT');
  return lines.join('\r\n');
}
function downloadIcs(list, name) {
  const body = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Terminal Energie France//FR', 'CALSCALE:GREGORIAN', ...list.map(icsEvent), 'END:VCALENDAR'].join('\r\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([body], {type: 'text/calendar'})); a.download = name; document.body.appendChild(a); a.click(); a.remove();
}

// ---------- Calculateur ----------
const TECH = {
  pv: {mw: 20, capex: 850, yld: 1300, deg: 0.4, life: 30, opex: 20, ifer: 3.588, tarif: 61.33, ppa: 65},
  wd: {mw: 20, capex: 1500, yld: 2300, deg: 0.2, life: 25, opex: 45, ifer: 8.62, tarif: 77.08, ppa: 75}
};
const COMMON = {infl: 2, crdur: 20, ppadur: 15, ppaidx: 0, mbase: 70, mesc: 2, debt: 'sculpt', gear: 70, dscr: 1.3, tenor: 18, marge: 1.7, is: 25, amort: 20, ke: 8};
const GROUPS = [
  ['Projet', [['mw', 'Puissance (MW)', 1], ['capex', 'CAPEX (€/kW)', 10], ['yld', 'Productible (kWh/kW/an)', 10], ['deg', 'Dégradation annuelle (%)', 0.05], ['life', 'Durée de vie (ans)', 1]]],
  ['Exploitation', [['opex', 'OPEX (€/kW/an)', 1], ['ifer', 'IFER (€/kW/an)', 0.01], ['infl', 'Inflation des coûts (%/an)', 0.1]]],
  ['Revenus', [['tarif', 'Tarif de référence CRE (€/MWh)', 0.5, 'cr'], ['crdur', 'Durée du contrat CRE (ans)', 1, 'cr'], ['ppa', 'Prix du PPA (€/MWh)', 0.5, 'ppa'], ['ppadur', 'Durée du PPA (ans)', 1, 'ppa'], ['ppaidx', 'Indexation du PPA (%/an)', 0.1, 'ppa'], ['mbase', 'Prix de marché base, année 1 (€/MWh)', 1], ['mesc', 'Évolution du prix de marché (%/an)', 0.1], ['capt', 'Taux de capture (%)', 1]]],
  ['Financement', [['debt', 'Dimensionnement de la dette', 0, 'sel'], ['gear', 'Part de dette (%)', 1, 'gear'], ['dscr', 'DSCR cible', 0.05, 'sculpt'], ['base', 'Taux de base, swap ou Euribor (%)', 0.05], ['marge', 'Marge bancaire (%)', 0.05], ['tenor', 'Maturité de la dette (ans)', 1]]],
  ['Fiscalité et rendement', [['is', 'Impôt sur les sociétés (%)', 0.5], ['amort', 'Durée d\'amortissement (ans)', 1], ['ke', 'Rendement exigé des fonds propres (%)', 0.5]]]
];
let tech = 'pv', mode = 'cr', V = {};
const capDefault = t => { const A = typeof last12 === 'function' && D ? last12(0) : []; if (A.length < 12) return t === 'pv' ? 60 : 85;
  const b = wavg(A, r => r.base, r => r.hours), c = t === 'pv' ? wavg(A, r => r.cap_sol, r => r.prod.sol) : wavg(A, r => r.cap_wind, wind); return Math.round(c / b * 100); };
const baseDefault = () => D ? +D.rates.monthly.e3m[D.rates.monthly.e3m.length - 1].toFixed(2) : 2.6;
function defaults(t) { return {...TECH[t], ...COMMON, capt: capDefault(t), base: baseDefault()}; }
function irr(cf) {
  const npv = r => cf.reduce((a, c, t) => a + c / Math.pow(1 + r, t), 0); let lo = -0.9, hi = 1.5;
  if (npv(lo) * npv(hi) > 0) return NaN;
  for (let i = 0; i < 120; i++) { const m = (lo + hi) / 2; if (npv(lo) * npv(m) <= 0) hi = m; else lo = m; }
  return (lo + hi) / 2;
}
function model(P, m) {
  const kw = P.mw * 1000, capex = kw * P.capex, N = Math.max(1, Math.round(P.life)), Y = [];
  for (let t = 1; t <= N; t++) {
    const prod = kw * P.yld * Math.pow(1 - P.deg / 100, t - 1) / 1000;
    const merch = P.mbase * Math.pow(1 + P.mesc / 100, t - 1) * P.capt / 100;
    const contract = m === 'cr' ? (t <= P.crdur ? P.tarif : null) : m === 'ppa' ? (t <= P.ppadur ? P.ppa * Math.pow(1 + P.ppaidx / 100, t - 1) : null) : null;
    const price = contract == null ? merch : contract;
    const opex = kw * (P.opex + P.ifer) * Math.pow(1 + P.infl / 100, t - 1);
    Y.push({t, prod, price, rev: prod * price, opex, ebitda: prod * price - opex, dep: t <= P.amort ? capex / P.amort : 0, contract: contract != null});
  }
  const r = (P.base + P.marge) / 100, n = Math.min(Math.max(1, Math.round(P.tenor)), N), is = P.is / 100;
  const taxes = interest => { let loss = 0; return Y.map((y, i) => { let base = y.ebitda - y.dep - (interest[i] || 0); if (base < 0) { loss -= base; return 0; } const used = Math.min(loss, base); loss -= used; return (base - used) * is; }); };
  const amortize = (D, ds) => { let bal = D; const it = [], pr = []; for (let i = 0; i < N; i++) { const iv = i < n ? bal * r : 0, p = i < n ? Math.max(0, Math.min(bal, ds[i] - iv)) : 0; it.push(iv); pr.push(p); bal -= p; } return {it, pr}; };
  let D, ds, sched;
  if (P.debt === 'gear') {
    D = capex * P.gear / 100; const a = r > 0 ? D * r / (1 - Math.pow(1 + r, -n)) : D / n;
    ds = Y.map((y, i) => i < n ? a : 0); sched = amortize(D, ds);
  } else {
    D = capex * 0.7; ds = Y.map((y, i) => i < n ? (r > 0 ? D * r / (1 - Math.pow(1 + r, -n)) : D / n) : 0); sched = amortize(D, ds);
    for (let k = 0; k < 30; k++) {
      const tax = taxes(sched.it);
      ds = Y.map((y, i) => i < n ? Math.max(0, (y.ebitda - tax[i]) / P.dscr) : 0);
      D = ds.reduce((a, v, i) => a + v / Math.pow(1 + r, i + 1), 0);
      const cap = capex * 0.9; if (D > cap) { ds = ds.map(v => v * cap / D); D = cap; }
      sched = amortize(D, ds);
    }
  }
  const tax = taxes(sched.it), utax = taxes(Y.map(() => 0));
  Y.forEach((y, i) => { y.interest = sched.it[i]; y.principal = sched.pr[i]; y.ds = i < n ? sched.it[i] + sched.pr[i] : 0; y.tax = tax[i]; y.cfads = y.ebitda - tax[i]; y.eq = y.cfads - y.ds; y.dscr = y.ds > 0 ? y.cfads / y.ds : null; });
  const eqcf = [-(capex - D), ...Y.map(y => y.eq)], pjcf = [-capex, ...Y.map((y, i) => y.ebitda - utax[i])];
  const ke = P.ke / 100, g = D / capex, w = g * r * (1 - is) + (1 - g) * ke;
  const pvC = Y.reduce((a, y) => a + y.opex / Math.pow(1 + w, y.t), capex), pvE = Y.reduce((a, y) => a + y.prod / Math.pow(1 + w, y.t), 0);
  const ds_ = Y.filter(y => y.dscr != null).map(y => y.dscr);
  return {Y, capex, D, r, eqIrr: irr(eqcf), pjIrr: irr(pjcf), npv: eqcf.reduce((a, c, t) => a + c / Math.pow(1 + ke, t), 0),
    lcoe: pvC / pvE, wacc: w, dscrMin: ds_.length ? Math.min(...ds_) : null, dscrAvg: ds_.length ? ds_.reduce((a, b) => a + b, 0) / ds_.length : null};
}
const pc = x => isNaN(x) || x == null ? 'n.d.' : f1(x * 100) + ' %';
const meur = x => (Math.abs(x) >= 1e6 ? f1(x / 1e6) + ' M€' : f0(x / 1e3) + ' k€');
function renderInputs() {
  $('inputs').innerHTML = GROUPS.map(([g, F]) => `<fieldset><legend>${g}</legend><div class="inputs">` + F.map(([k, l, st, tag]) => {
    if (tag === 'sel') return `<div><label for="in-${k}">${l}</label><select id="in-${k}"><option value="sculpt">Sculptée sur un DSCR cible</option><option value="gear">Part de dette fixe, annuités constantes</option></select></div>`;
    const hide = (tag === 'cr' && mode !== 'cr') || (tag === 'ppa' && mode !== 'ppa') || (tag === 'gear' && V.debt !== 'gear') || (tag === 'sculpt' && V.debt === 'gear');
    return `<div${hide ? ' hidden' : ''}><label for="in-${k}">${l}</label><input id="in-${k}" type="number" inputmode="decimal" step="${st}"></div>`;
  }).join('') + '</div></fieldset>').join('');
  GROUPS.forEach(([, F]) => F.forEach(([k]) => { $('in-' + k).value = V[k]; }));
  const mtxt = mode === 'cr' ? `Complément de rémunération : le parc touche le tarif de référence pendant ${V.crdur} ans, puis le prix de marché capté. Tarif par défaut : dernier prix moyen des lauréats CRE.` : mode === 'ppa' ? `PPA : prix fixe pendant ${V.ppadur} ans, indexé de ${f1(V.ppaidx)} %/an, puis prix de marché capté. Le prix par défaut est une hypothèse à remplacer par une offre réelle.` : 'Marché : le parc vend au prix spot et touche le prix base multiplié par son taux de capture.';
  $('calcNote').textContent = `${mtxt} Taux de capture par défaut : moyenne des 12 derniers mois complets en France (section électricité). Prix de marché futur : hypothèse, aucun prix à terme gratuit n'étant publié. IFER 2026 : 3,588 €/kW pour le solaire mis en service après 2021, 8,62 €/kW pour l'éolien. CAPEX, OPEX et productible sont des ordres de grandeur.`;
}
function readInputs() { GROUPS.forEach(([, F]) => F.forEach(([k, , , tag]) => { const el = $('in-' + k); if (!el) return; if (tag === 'sel') V[k] = el.value; else { const v = parseFloat(el.value); if (!isNaN(v)) V[k] = v; } })); }
function calc() {
  modeHelp();
  readInputs();
  const R0 = model(V, mode), y1 = R0.Y[0];
  $('rEq').textContent = pc(R0.eqIrr); $('rPj').textContent = pc(R0.pjIrr); $('rNpv').textContent = meur(R0.npv);
  $('rLcoe').textContent = f1(R0.lcoe) + ' €/MWh'; $('rDebt').textContent = f0(R0.D / R0.capex * 100) + ' %';
  $('rDs').textContent = R0.dscrMin == null ? 'n.d.' : f2(R0.dscrMin) + 'x'; $('rDsAvg').textContent = R0.dscrAvg == null ? 'n.d.' : f2(R0.dscrAvg) + 'x';
  $('shockTab').innerHTML = [0, 100, 200, 300].map(sh => { const k = model({...V, base: V.base + sh / 100}, mode); return `<tr><td>${sh ? '+' + sh + ' pb' : 'Aujourd\'hui'}</td><td class="n">${f2(k.r * 100)} %</td><td class="n">${f0(k.D / k.capex * 100)} % du CAPEX</td><td class="n">${pc(k.eqIrr)}</td></tr>`; }).join('');
  $('rNote').textContent = `Année 1 : ${f0(y1.prod)} MWh vendus à ${f1(y1.price)} €/MWh, EBITDA ${meur(y1.ebitda)}. CAPEX ${meur(R0.capex)}, dette ${meur(R0.D)} à ${f2(R0.r * 100)} %. VAN au taux de ${f1(V.ke)} % ; LCOE actualisé au coût moyen du capital (${f1(R0.wacc * 100)} %).` + (R0.dscrMin != null && R0.dscrMin < 1 ? ' Attention : certaines années, le service de la dette dépasse les flux disponibles ; aucune banque ne prêterait ce montant.' : '') + (R0.npv < 0 && !(R0.dscrMin < 1) ? ` Avec ces hypothèses, le TRI actionnaire reste sous le rendement exigé de ${f1(V.ke)} % : il faut un CAPEX plus bas, un meilleur productible ou un prix plus élevé.` : '');
  drawTorn(); drawCF(R0); renderCFTable(R0);
  store.set('te-calc', JSON.stringify({tech, mode, V}));
}
function drawTorn() {
  const svg = $('tornSvg'), W = svg.clientWidth, H = svg.clientHeight; if (!W) return;
  const base = model(V, mode).eqIrr, priceKey = mode === 'cr' ? 'tarif' : mode === 'ppa' ? 'ppa' : 'mbase';
  const cases = [['CAPEX ±10 %', {capex: V.capex * 1.1}, {capex: V.capex * 0.9}], ['Productible ±10 %', {yld: V.yld * 0.9}, {yld: V.yld * 1.1}],
    [(mode === 'cr' ? 'Tarif CRE' : mode === 'ppa' ? 'Prix PPA' : 'Prix de marché') + ' ±10 %', {[priceKey]: V[priceKey] * 0.9}, {[priceKey]: V[priceKey] * 1.1}],
    ['OPEX ±10 %', {opex: V.opex * 1.1}, {opex: V.opex * 0.9}], ['Taux ±100 pb', {base: V.base + 1}, {base: V.base - 1}],
    ['Taux de capture ±10 pts', {capt: V.capt - 10}, {capt: V.capt + 10}], ['Durée de vie ±5 ans', {life: V.life - 5}, {life: V.life + 5}]]
    .map(([l, lo, hi]) => ({l, lo: model({...V, ...lo}, mode).eqIrr, hi: model({...V, ...hi}, mode).eqIrr})).filter(c => isFinite(c.lo) && isFinite(c.hi))
    .sort((a, b) => Math.abs(b.hi - b.lo) - Math.abs(a.hi - a.lo));
  const P = {l: W < 520 ? 120 : 170, r: 50, t: 8, b: 20}, all = cases.flatMap(c => [c.lo, c.hi]).concat(base);
  const mn = Math.min(...all), mx = Math.max(...all), pad = (mx - mn) * .08 || .01, X = v => P.l + (v - mn + pad) / (mx - mn + 2 * pad) * (W - P.l - P.r);
  const bh = (H - P.t - P.b) / cases.length;
  let g = `<line x1="${X(base)}" x2="${X(base)}" y1="${P.t}" y2="${H - P.b}" stroke="var(--ink)" stroke-width="1.5"/><text x="${X(base)}" y="${H - 4}" text-anchor="middle" font-size="12" fill="var(--ink)">${pc(base)}</text>`;
  cases.forEach((c, i) => { const y = P.t + i * bh + bh * .2, h = bh * .6, a = Math.min(c.lo, c.hi), b = Math.max(c.lo, c.hi);
    g += `<text x="${P.l - 8}" y="${y + h / 2 + 4}" text-anchor="end" font-size="12" fill="var(--ink)">${esc(c.l)}</text>`;
    g += `<rect x="${X(Math.min(base, c.lo))}" y="${y}" width="${Math.abs(X(c.lo) - X(base))}" height="${h}" fill="#e8221f" opacity=".85"/><rect x="${X(Math.min(base, c.hi))}" y="${y}" width="${Math.abs(X(c.hi) - X(base))}" height="${h}" fill="#2f9c86" opacity=".85"/>`;
    g += `<text x="${X(a) - 4}" y="${y + h / 2 + 4}" text-anchor="end" font-size="11" fill="var(--mut)">${f1(a * 100)}</text><text x="${X(b) + 4}" y="${y + h / 2 + 4}" font-size="11" fill="var(--mut)">${f1(b * 100)}</text>`; });
  svg.innerHTML = g;
  $('tornSrc').textContent = 'En rouge le cas défavorable, en vert le cas favorable. Chaque barre fait varier un seul paramètre, les autres restant fixes' + (V.debt === 'gear' ? '.' : ' ; la dette sculptée se redimensionne à chaque cas.');
}
function drawCF(R0) {
  const svg = $('cfSvg'), W = svg.clientWidth, H = svg.clientHeight; if (!W) return;
  const Y = R0.Y, P = {l: 48, r: 10, t: 10, b: 24}, mx = Math.max(...Y.map(y => Math.max(y.cfads, y.ds))) / 1e3, mn = Math.min(0, ...Y.map(y => y.cfads / 1e3));
  const st = nice((mx - mn) / 4), hi = Math.ceil(mx / st) * st, lo = Math.floor(mn / st) * st, bw = (W - P.l - P.r) / Y.length, yv = v => H - P.b - (v - lo) / (hi - lo) * (H - P.t - P.b);
  let g = axisY(W, H, P, lo, hi, st, v => f0(v));
  Y.forEach((y, i) => { const x = P.l + i * bw, v = y.cfads / 1e3; g += `<rect x="${x + bw * .15}" y="${Math.min(yv(v), yv(0))}" width="${bw * .7}" height="${Math.abs(yv(0) - yv(v))}" fill="${y.contract ? '#2f9c86' : '#9fcfc4'}"><title>Année ${y.t} : CFADS ${f0(v)} k€, service de la dette ${f0(y.ds / 1e3)} k€${y.dscr ? ', DSCR ' + f2(y.dscr) : ''}</title></rect>`;
    if ((y.t % 5 === 0 || y.t === 1)) g += `<text x="${x + bw / 2}" y="${H - 6}" text-anchor="middle" font-size="12" fill="var(--mut)">${y.t}</text>`; });
  g += `<polyline points="${Y.map((y, i) => (P.l + i * bw + bw / 2) + ',' + yv(y.ds / 1e3)).join(' ')}" fill="none" stroke="var(--ink)" stroke-width="2.5"/>`;
  svg.innerHTML = g;
  $('cfLeg').innerHTML = [['CFADS sous contrat', '#2f9c86'], ['CFADS au prix de marché', '#9fcfc4'], ['Service de la dette', 'var(--ink)']].map(x => `<span><i style="background:${x[1]}"></i>${x[0]}</span>`).join('') + '<span class="src" style="margin:0">CFADS : flux disponibles pour la dette, après impôt. Années en abscisse.</span>';
}
const CFCOLS = [['t', 'Année', 0], ['prod', 'Production (MWh)', 0], ['price', 'Prix (€/MWh)', 2], ['rev', 'Revenus (k€)', 1e3], ['opex', 'OPEX et IFER (k€)', 1e3], ['ebitda', 'EBITDA (k€)', 1e3], ['tax', 'Impôt (k€)', 1e3], ['cfads', 'CFADS (k€)', 1e3], ['interest', 'Intérêts (k€)', 1e3], ['principal', 'Remboursement (k€)', 1e3], ['dscr', 'DSCR', 'x'], ['eq', 'Flux actionnaire (k€)', 1e3]];
function renderCFTable(R0) {
  const cell = (y, [k, , d]) => { const v = y[k]; if (v == null) return ''; return d === 1e3 ? f0(v / 1e3) : d === 'x' ? f2(v) : d === 2 ? f2(v) : f0(v); };
  $('cfTab').innerHTML = `<thead><tr>${CFCOLS.map(c => `<th class="n">${c[1]}</th>`).join('')}</tr></thead><tbody>` + R0.Y.map(y => `<tr>${CFCOLS.map(c => `<td class="n">${cell(y, c)}</td>`).join('')}</tr>`).join('') + '</tbody>';
}
function setMode(m) { mode = m; document.querySelectorAll('#modeSeg button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === m)); readInputs(); renderInputs(); calc(); }
function setTech(t, reset) {
  if (document.getElementById('in-mw')) readInputs();
  tech = t; V = reset || !V.mw ? defaults(t) : {...V, ...TECH[t], capt: capDefault(t)};
  document.querySelectorAll('#techSeg button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === t));
  renderInputs(); calc();
}
function scenarioLink() {
  const q = new URLSearchParams({tech, mode, ...Object.fromEntries(Object.entries(V).map(([k, v]) => [k, typeof v === 'number' ? +v.toFixed(4) : v]))});
  return location.origin + location.pathname + '#calc?' + q.toString();
}
function loadScenario() {
  const h = location.hash; if (!h.startsWith('#calc?')) return false;
  const q = new URLSearchParams(h.slice(6)); const t = q.get('tech') === 'wd' ? 'wd' : 'pv', m = ['cr', 'ppa', 'mkt'].includes(q.get('mode')) ? q.get('mode') : 'cr';
  V = defaults(t); q.forEach((v, k) => { if (k in V) V[k] = k === 'debt' ? (v === 'gear' ? 'gear' : 'sculpt') : (isNaN(parseFloat(v)) ? V[k] : parseFloat(v)); });
  tech = t; mode = m; document.querySelectorAll('#techSeg button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === t));
  document.querySelectorAll('#modeSeg button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === m));
  renderInputs(); calc(); show('#c-main'); return true;
}
async function exportXlsx() {
  $('calcMsg').textContent = 'Préparation du fichier…';
  try {
    if (!window.XLSX) await new Promise((ok, ko) => { const s = document.createElement('script'); s.src = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js'; s.onload = ok; s.onerror = ko; document.head.appendChild(s); });
    const R0 = model(V, mode), wb = XLSX.utils.book_new();
    const labels = Object.fromEntries(GROUPS.flatMap(([, F]) => F.map(([k, l]) => [k, l])));
    const hyp = [['Terminal Énergie France : calculateur de projet', ''], ['Date', new Date().toLocaleDateString('fr-FR')], ['Technologie', tech === 'pv' ? 'Solaire au sol' : 'Éolien terrestre'], ['Mode de vente', {cr: 'Complément de rémunération CRE', ppa: 'PPA', mkt: 'Marché'}[mode]], ['', ''], ...Object.entries(V).map(([k, v]) => [labels[k] || k, k === 'debt' ? (v === 'gear' ? 'Part de dette fixe' : 'Sculptée sur DSCR cible') : v])];
    const res = [['Indicateur', 'Valeur'], ['TRI actionnaire après impôt', R0.eqIrr], ['TRI projet après impôt', R0.pjIrr], ['VAN fonds propres (€)', Math.round(R0.npv)], ['LCOE (€/MWh)', +R0.lcoe.toFixed(2)], ['CAPEX (€)', Math.round(R0.capex)], ['Dette (€)', Math.round(R0.D)], ['Taux de la dette', R0.r], ['DSCR minimum', R0.dscrMin], ['DSCR moyen', R0.dscrAvg], ['Coût moyen du capital', R0.wacc]];
    const flux = [CFCOLS.map(c => c[1].replace(' (k€)', ' (€)'))].concat(R0.Y.map(y => CFCOLS.map(([k, , d]) => y[k] == null ? null : d === 1e3 ? Math.round(y[k]) : +(+y[k]).toFixed(d === 0 ? 0 : 3))));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(res), 'Résultats');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(hyp), 'Hypothèses');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(flux), 'Flux annuels');
    XLSX.writeFile(wb, `terminal-energie-${tech}-${mode}.xlsx`);
    $('calcMsg').textContent = 'Fichier téléchargé.';
  } catch (e) { $('calcMsg').textContent = 'L\'export n\'a pas pu se faire. Réessaie dans un instant.'; }
}

// ---------- Aide : « En clair » sous chaque graphique, lexique, mode de vente ----------
const CLAIR = {
  'e-prod': "Chaque couleur est une source de production, empilée sur les autres. La ligne noire est la consommation : quand la production passe au-dessus, la France exporte le surplus à ses voisins.",
  'e-spot': "Le prix spot est fixé la veille, sur la bourse EPEX SPOT, pour chaque quart d'heure du lendemain. Il monte quand il faut allumer des centrales chères (gaz) et baisse quand le nucléaire et les renouvelables suffisent.",
  'e-mois': "Base : prix moyen de toutes les heures. Pointe : heures de 8h à 20h en semaine. Prix capté : ce que touche vraiment une filière, car elle ne produit pas à toutes les heures.",
  'e-annee': "Production de chaque filière sur les 12 derniers mois, comparée aux 12 mois précédents : la barre claire est l'année d'avant.",
  'e-table': "Les mêmes chiffres, mois par mois. Le bouton télécharge le tableau pour l'ouvrir dans Excel.",
  'e-capture': "Le solaire produit à midi, au moment où tous les panneaux produisent : le prix est bas à ces heures-là. Un taux de capture de 60 % veut dire qu'il vend 40 % moins cher que le prix moyen du marché.",
  'e-neg': "Un prix négatif veut dire que les producteurs paient pour injecter leur électricité. Ça arrive quand le solaire et l'éolien produisent plus que la demande et que les centrales ne peuvent pas baisser assez vite.",
  'e-voisins': "Les marchés européens sont reliés par des lignes électriques. Quand un pays est bien moins cher que la France, c'est que ces lignes sont pleines et ne peuvent pas transporter plus.",
  't-courbe': "La courbe montre à quel taux les États de la zone euro empruntent selon la durée, de 3 mois à 30 ans. Le bouton « États notés AAA » ne garde que les pays les plus sûrs (Allemagne, Pays-Bas…), qui empruntent moins cher.",
  't-jour': "Le taux à 2 ans suit surtout les décisions de la BCE. Le taux à 10 ans dépend aussi de l'inflation et du risque attendus sur longue période : c'est lui qui sert de base pour un projet de 20 à 30 ans.",
  't-table': "Tous les taux du jour sur une ligne chacun, avec leur niveau d'il y a un an pour comparer.",
  't-souv': "Chaque pays emprunte à un taux qui reflète son risque. L'écart avec l'Allemagne, le pays jugé le plus sûr, mesure ce risque : plus il est grand, plus le pays paie cher.",
  't-infl': "Taux réel = taux d'intérêt moins inflation : c'est ce que rapporte vraiment un placement une fois la hausse des prix déduite. Une OAT à 4,8 % avec 3,2 % d'inflation rapporte 1,6 % en réel.",
  't-dette': "Une banque prête à un parc solaire ou éolien au taux Euribor plus une marge. Quand l'Euribor monte, le parc paie plus d'intérêts et peut emprunter moins pour le même revenu.",
  't-credit': "Taux moyen des nouveaux crédits accordés aux entreprises françaises, pour situer le coût d'une dette projet.",
  'g-cout': "Pour produire 1 MWh d'électricité, une centrale gaz brûle environ 2 MWh de gaz et émet 0,4 tonne de CO2. Le graphique additionne ces deux coûts.",
  'g-spot': "Quand le prix spot passe au-dessus du coût de la centrale gaz, elle gagne de l'argent à tourner. En dessous, elle a intérêt à rester à l'arrêt.",
  'g-spread': "Marge = prix de l'électricité moins le gaz et le CO2 qu'il a fallu payer. Négative, la centrale perd de l'argent sur chaque MWh produit.",
  'g-co2': "Une centrale qui émet du CO2 doit acheter un quota par tonne émise. Plus le quota est cher, plus l'électricité produite au gaz ou au charbon coûte cher.",
  'g-brent': "Le Brent est le prix de référence du pétrole en Europe. Il pèse sur l'inflation et sur certains contrats de gaz indexés sur le pétrole.",
  'g-table': "Tous les chiffres du mois sur une ligne. Une case vide veut dire que la donnée n'est pas encore publiée.",
  'b-spread': "Une batterie achète l'électricité quand elle est bon marché et la revend quand elle est chère. Le TB2 mesure cet écart sur les 2 meilleures heures de chaque jour : plus il est grand, plus la batterie peut gagner.",
  'b-voisins': "Le même écart dans les pays voisins, pour voir où une batterie rapporte le plus.",
  'b-rev': "Une batterie a deux grandes sources de revenus : l'arbitrage (acheter bas, revendre haut) et la réserve primaire FCR (être payée pour rester disponible et stabiliser le réseau en quelques secondes).",
  'b-calc': "Change les hypothèses pour estimer ce que rapporterait ta propre batterie sur les prix des 12 derniers mois.",
  'b-usage': "Ce que les batteries et les barrages à pompage (STEP) ont réellement fait cette semaine, et combien de batteries sont installées en France.",
  'r-retenir': "Les textes qui changent les règles ou les revenus des projets, avec ce qu'ils changent en une phrase. Les boutons filtrent par thème.",
  'r-agenda': "Les prochaines dates à surveiller.",
  'r-jo': "Tous les textes liés à l'énergie publiés au Journal officiel, triés par thème de façon automatique. Les boutons filtrent par thème.",
  'r-ao': "L'État lance des appels d'offres : les projets qui proposent le prix le plus bas gagnent un tarif garanti pendant 20 ans. Le graphique suit ces prix gagnants, période après période.",
  'c-main': "Choisis la technologie et la façon de vendre l'électricité, puis change les hypothèses. Le chiffre principal, le TRI actionnaire, est le rendement annuel de l'argent mis par les propriétaires : il doit dépasser le rendement qu'ils exigent.",
  'c-sens': "Chaque barre montre le TRI actionnaire quand un seul paramètre bouge. Plus la barre est longue, plus ce paramètre compte.",
  'c-flux': "Le détail année par année : revenus, coûts, impôt et remboursement de la dette.",
  'croiser': "Choisis deux séries. Si elles montent et baissent ensemble, la corrélation est proche de 1 ; si l'une monte quand l'autre baisse, elle est proche de -1."
};
const MODE_HELP = {
  cr: "Complément de rémunération : l'État garantit pendant 20 ans le prix gagné à l'appel d'offres. Si le marché paie moins, l'État verse la différence ; s'il paie plus, le parc la reverse.",
  ppa: "PPA : le parc vend directement à une entreprise, à prix fixe, pendant la durée du contrat. Ensuite, il vend au prix du marché.",
  mkt: "Marché : le parc vend au prix spot, sans garantie. Les revenus sont plus incertains, donc les banques prêtent moins."
};
const LEX = [
  ['MW, MWh, GW', "Le MW mesure une puissance, le MWh une énergie : 1 MW qui produit pendant une heure donne 1 MWh. 1 GW = 1 000 MW, à peu près la puissance d'un réacteur nucléaire."],
  ['Prix spot', "Prix de l'électricité fixé la veille sur la bourse EPEX SPOT pour chaque quart d'heure du lendemain, en €/MWh."],
  ['Base et pointe', "Base : prix moyen de toutes les heures. Pointe : prix moyen de 8h à 20h du lundi au vendredi, quand la demande est la plus forte."],
  ['Prix capté, taux de capture', "Prix moyen réellement touché par une filière, chaque heure pondérée par sa production. Taux de capture = prix capté / prix base. Exemple : base à 98 €/MWh et solaire capté à 57 € donnent un taux de 59 %."],
  ['Prix négatif', "Heure où le prix spot passe sous zéro : les producteurs paient pour injecter, parce qu'il y a trop de production pour la demande."],
  ['OAT, Bund', "Obligations d'État à 10 ans de la France (OAT) et de l'Allemagne (Bund). Ce sont les références des taux longs en euros."],
  ['Point de base (pb)', "Un centième de point de pourcentage. Passer de 3,00 % à 3,25 %, c'est +25 pb."],
  ['Spread', "Écart entre deux taux ou deux prix. Un spread OAT-Bund de 152 pb veut dire que la France paie 1,52 point de plus que l'Allemagne pour emprunter à 10 ans."],
  ['Euribor 3 mois', "Taux auquel les banques de la zone euro se prêtent entre elles sur 3 mois. C'est la base des prêts à taux variable, dont la dette des projets."],
  ['Taux de dépôt BCE, €STR', "Le taux de dépôt est le taux que la BCE verse aux banques sur leurs dépôts : c'est son principal outil pour piloter les taux. L'€STR est le taux au jour le jour entre banques, juste en dessous."],
  ['Swap de taux', "Contrat qui échange un taux variable contre un taux fixe. Un projet l'utilise pour connaître dès le départ le coût de sa dette."],
  ['Inflation (IPCH), taux réel', "L'IPCH mesure la hausse des prix sur un an. Taux réel = taux d'intérêt moins inflation."],
  ['Quota de CO2 (EUA)', "Droit d'émettre une tonne de CO2 dans l'Union européenne. Les centrales et les usines doivent en rendre un par tonne émise."],
  ['TTF', "Prix de référence du gaz naturel en Europe, coté aux Pays-Bas, en €/MWh de gaz."],
  ['Clean spark spread', "Marge d'une centrale gaz : prix de l'électricité moins gaz et CO2. Exemple : électricité à 166 €/MWh, coût de production à 209 € (gaz et CO2), marge de -43 €/MWh."],
  ['BESS', "Battery Energy Storage System : batterie raccordée au réseau électrique, qui stocke et restitue de l'électricité."],
  ['TB2', "Écart entre le prix moyen des 2 heures les plus chères et celui des 2 heures les moins chères d'une journée. Heures chères à 250 €, heures creuses à 40 € : TB2 de 210 €/MWh."],
  ['Arbitrage', "Acheter de l'électricité quand elle est bon marché pour la revendre plus tard, quand elle est chère. Le rendement de la batterie (environ 88 %) fait perdre un peu d'énergie au passage."],
  ['FCR (réserve primaire)', "Puissance gardée disponible pour corriger en quelques secondes la fréquence du réseau (50 Hz). La batterie est payée pour être disponible, en €/MW par bloc de 4 heures, même si elle ne sert pas."],
  ['STEP', "Station de transfert d'énergie par pompage : un barrage qui pompe l'eau vers un bassin haut quand l'électricité est bon marché, puis la turbine quand elle est chère."],
  ["Appel d'offres CRE, complément de rémunération", "L'État met en concurrence les projets ; ceux qui demandent le prix le plus bas gagnent. Pendant 20 ans, l'État complète si le marché paie moins que ce prix, et récupère l'écart s'il paie plus."],
  ['PPA', "Power Purchase Agreement : contrat de vente directe de l'électricité d'un parc à une entreprise, à prix fixé, souvent sur 10 à 20 ans."],
  ['CAPEX, OPEX', "CAPEX : coût de construction, payé au départ. OPEX : coûts d'exploitation chaque année (maintenance, loyers, assurance)."],
  ['IFER', "Impôt payé chaque année par kW installé pour les éoliennes et les centrales solaires."],
  ['CFADS', "Cash Flow Available for Debt Service : l'argent qui reste chaque année après les coûts et l'impôt, disponible pour rembourser la dette."],
  ['DSCR', "CFADS divisé par le remboursement de l'année. Un DSCR de 1,30 veut dire que pour 100 € à rembourser, le projet dégage 130 €. Les banques fixent un minimum."],
  ['Dette sculptée', "Dette dont le remboursement de chaque année est calé sur les flux de l'année, pour garder le même DSCR. C'est la méthode habituelle en financement de projet."],
  ['TRI', "Taux de rendement interne : le rendement annuel d'un investissement sur toute sa durée. TRI projet : sans tenir compte de la dette. TRI actionnaire : sur l'argent mis par les propriétaires, après la dette."],
  ['VAN', "Valeur actuelle nette : la somme des flux futurs ramenés à aujourd'hui, moins l'investissement. Positive, le projet rapporte plus que le rendement exigé."],
  ['LCOE', "Levelized Cost of Energy : le prix moyen auquel il faut vendre chaque MWh pour couvrir tous les coûts du parc sur sa durée de vie."],
  ['Coût moyen du capital (WACC)', "Moyenne du coût de la dette et du rendement exigé par les actionnaires, pondérée par leur part dans le financement."]
];
function initHelp() {
  Object.entries(CLAIR).forEach(([id, t]) => {
    const el = $(id); if (!el || el.querySelector(':scope .clair')) return;
    const p = document.createElement('p'); p.className = 'clair'; p.innerHTML = '<b>En clair</b> ' + esc(t);
    if (id === 'croiser') { el.querySelector('.lead').after(p); return; }
    if (id === 'c-main') { p.innerHTML += ' Les termes (DSCR, IFER, LCOE…) sont expliqués dans le <a href="#lexique">lexique</a>.'; el.firstElementChild.prepend(p); return; }
    const h = el.querySelector('h3');
    if (h) (h.closest('.headrow') || h).after(p); else el.prepend(p);
  });
  $('lexList').innerHTML = LEX.map(([t, d]) => `<div><dt>${esc(t)}</dt><dd>${esc(d)}</dd></div>`).join('');
}
function modeHelp() { if ($('modeHelp')) $('modeHelp').textContent = MODE_HELP[mode] || ''; }

// ---------- Onglets ----------
const PAGES = {accueil: ['accueil', 'home'], electricite: ['electricite'], taux: ['taux'], gaz: ['gaz'], bess: ['bess'], reglementation: ['reglementation'], calculateur: ['calculateur'], croiser: ['croiser'], methode: ['methode']};
const PK = {electricite: 'elec', taux: 'taux', gaz: 'fuel', bess: 'bess', reglementation: 'reg', calculateur: 'calc', croiser: 'cross', methode: 'src'};
let curPage = null;
const navOrder = () => [...document.querySelectorAll('.links a')].filter(a => !a.hidden).sort((a, b) => (+a.style.order || 0) - (+b.style.order || 0)).map(a => a.getAttribute('href').slice(1));
const groupsOf = sec => [...sec.querySelectorAll('.subnav a')].map(a => ({a, id: a.getAttribute('href').slice(1), panes: a.dataset.panes.split(' ').filter(i => $(i) && !$(i).hidden)})).filter(g => g.panes.length);
function show(hash) {
  let id = decodeURIComponent((hash || '').replace(/^#/, '')), page = null, pane = null;
  if (id.startsWith('calc?')) { page = 'calculateur'; pane = 'c-main'; }
  else if (id === 'top' || id === 'home') page = 'accueil';
  else if (PAGES[id]) page = id;
  else if (id && $(id)) { const sec = $(id).closest('.sec'); if (sec && PAGES[sec.id]) { page = sec.id; pane = id; } }
  if (!page || ($(page) && $(page).hidden)) page = 'accueil';
  const changed = page !== curPage; curPage = page;
  Object.entries(PAGES).forEach(([k, ids]) => ids.forEach(i => $(i) && $(i).classList.toggle('off', k !== page)));
  document.querySelectorAll('.links a').forEach(a => { const on = a.getAttribute('href') === '#' + page; a.setAttribute('aria-current', on ? 'page' : 'false'); if (on && changed) a.scrollIntoView({inline: 'nearest', block: 'nearest'}); });
  const sec = $(page), G = sec.classList.contains('sec') ? groupsOf(sec) : [];
  sec.querySelectorAll('.subnav a').forEach(a => a.hidden = !G.some(g => g.a === a));
  let gi = -1;
  if (G.length) {
    gi = G.findIndex(g => g.panes.includes(pane)); if (gi < 0) gi = G.findIndex(g => g.id === sec.dataset.group); if (gi < 0) gi = 0;
    sec.dataset.group = G[gi].id;
    G.forEach((g, k) => { g.a.setAttribute('aria-current', k === gi ? 'page' : 'false'); g.a.dataset.panes.split(' ').forEach(i => $(i) && $(i).classList.toggle('off', k !== gi)); });
  }
  const pg = sec.querySelector('.pager');
  if (pg) {
    const tabs = navOrder(), ti = tabs.indexOf(page), tname = h => document.querySelector(`.links a[href="#${h}"]`).textContent;
    const prev = gi > 0 ? G[gi - 1] : null, next = gi >= 0 && gi < G.length - 1 ? G[gi + 1] : null, nextTab = tabs[ti + 1];
    pg.innerHTML = (prev ? `<a href="#${prev.id}">Précédent<br><b>${esc(prev.a.textContent)}</b></a>` : '') + (next ? `<a class="nx" href="#${next.id}">Suivant<br><b>${esc(next.a.textContent)}</b></a>` : nextTab ? `<a class="nx" href="#${nextTab}">Rubrique suivante<br><b>${esc(tname(nextTab))}</b></a>` : '');
  }
  const deep = pane && G.length && G[gi].panes[0] !== pane;
  if (deep) setTimeout(() => $(pane).scrollIntoView({block: 'start'}), 30);
  else if (changed) window.scrollTo({top: 0, behavior: 'instant'});
  else { const sn = sec.querySelector('.subnav'), lead = sn && sn.previousElementSibling; if (lead) { const y = lead.getBoundingClientRect().bottom + window.scrollY - 52; if (window.scrollY > y) window.scrollTo({top: y, behavior: 'instant'}); } }
  document.title = (page === 'accueil' ? '' : document.querySelector(`.links a[href="#${page}"]`).textContent + ' · ') + 'Terminal Énergie France';
}
function kpiOf(id, i = 0) { const k = document.querySelectorAll('#' + id + ' .kpi')[i]; return k ? [k.querySelector('.l').textContent, k.querySelector('.v').firstChild.textContent, k.querySelector('.v small').textContent] : null; }
function renderCards() {
  const K = kpiDefs(), order = navOrder().filter(p => p !== 'accueil');
  const figs = {electricite: [K.spot[0], K.spot[1], K.spot[2]], taux: kpiOf('finKpis'), gaz: kpiOf('fuelKpis'), bess: kpiOf('bessKpis', 1), calculateur: $('rEq').textContent ? ['TRI actionnaire du scénario en cours', $('rEq').textContent, ''] : null};
  const desc = {electricite: 'Production par filière, prix spot, prix captés par le solaire et l\'éolien, prix négatifs, comparaison avec les voisins.', taux: 'Courbe des taux, OAT face au Bund et à l\'Italie, inflation, coût d\'une dette projet.', gaz: 'Prix du CO2, coût de production d\'une centrale gaz, marges des centrales, Brent.', bess: 'Écarts de prix dans la journée, revenus d\'arbitrage et de réserve primaire, parc installé.', calculateur: 'TRI, VAN, LCOE et DSCR d\'un parc solaire ou éolien, sous contrat CRE, en PPA ou au prix de marché.', reglementation: 'Textes à retenir, veille automatique du Journal officiel, prix des appels d\'offres CRE, agenda.', croiser: 'Deux séries mensuelles sur un graphique (spot, OAT, Euribor, gaz, CO2) et leur corrélation sur 25 mois.', methode: 'D\'où viennent les chiffres, quand ils sont mis à jour, comment ils sont calculés.'};
  $('cards').innerHTML = order.map(p => {
    const sec = $(p), f = figs[p], lead = desc[p] || '', P = sec.querySelector('.subnav') ? groupsOf(sec) : [];
    return `<div class="card"><h3><a href="#${p}">${esc(document.querySelector(`.links a[href="#${p}"]`).textContent)}</a></h3>` + (f ? `<div class="kl src">${esc(f[0])}</div><div class="fig1">${esc(f[1])}<small>${esc(f[2])}</small></div>` : '') + `<p>${esc(lead)}</p>` + (P.length ? `<div class="sub">${P.map(g => `<a href="#${g.id}">${esc(g.a.textContent)}</a>`).join('')}</div>` : '') + '</div>';
  }).join('');
}
window.addEventListener('beforeprint', () => { document.body.classList.add('printing'); redrawAll(); });
window.addEventListener('afterprint', () => { document.body.classList.remove('printing'); redrawAll(); });

// ---------- Démarrage ----------
function redrawAll() { drawMix(); drawSpot(); if (D) { drawFin(); drawFuel(); drawBess(); drawAO(); drawCross(); if (V.mw) { drawTorn(); drawCF(model(V, mode)); } drawCap(); drawNeg(); drawProdM(); drawNb(); } }
const ro = new ResizeObserver(() => redrawAll());
['mixSvg', 'spotSvg', 'tbSvg', 'revSvg', 'tbnSvg', 'useSvg', 'stepSvg', 'parcSvg', 'aoSvg', 'tornSvg', 'cfSvg', 'co2Svg', 'brentSvg', 'coutSvg', 'mcSvg', 'spreadSvg', 'curveSvg', 'dailySvg', 'souvSvg', 'inflSvg', 'detteSvg', 'creditSvg', 'crossSvg', 'capSvg', 'negSvg', 'prodMSvg', 'nbSvg'].forEach(id => ro.observe($(id)));
function seg(id, set) { $(id).addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; document.querySelectorAll('#' + id + ' button').forEach(x => x.setAttribute('aria-pressed', x === b)); set(b.dataset.v); }); }
seg('prodSeg', v => { prodView = v; drawMix(); });
seg('capSeg', v => { capView = v; drawCap(); });
seg('nbSeg', v => { nbView = v; drawNb(); });
seg('curveSeg', v => { curveView = v; drawFin(); });
seg('revSeg', v => { revView = v; drawBess(); });
$('csvBtn').addEventListener('click', downloadCsv);

$('spotSeg').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; spotView = b.dataset.v; document.querySelectorAll('#spotSeg button').forEach(x => x.setAttribute('aria-pressed', x === b)); drawSpot(); });
$('chips').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; tag = b.dataset.t; renderReg(); });
$('q').addEventListener('input', () => renderReg());
$('joChips').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; joTag = b.dataset.t; joShow = 25; renderJO(); });
$('joQ').addEventListener('input', () => { joShow = 25; renderJO(); });
$('joMore').addEventListener('click', () => { joShow += 50; renderJO(); });
$('aoSel').addEventListener('change', e => { aoSel = e.target.value; renderAO(); drawAO(); });
$('inputs').addEventListener('input', calc);
$('inputs').addEventListener('change', e => { if (e.target.id === 'in-debt') { readInputs(); renderInputs(); calc(); } });
$('techSeg').addEventListener('click', e => { const b = e.target.closest('button'); if (b) setTech(b.dataset.v, false); });
$('modeSeg').addEventListener('click', e => { const b = e.target.closest('button'); if (b) setMode(b.dataset.v); });
$('resetCalc').addEventListener('click', () => { setTech(tech, true); $('calcMsg').textContent = 'Valeurs par défaut rétablies.'; });
$('xlsBtn').addEventListener('click', exportXlsx);
$('linkBtn').addEventListener('click', async () => { const u = scenarioLink(); try { await navigator.clipboard.writeText(u); $('calcMsg').textContent = 'Lien copié.'; } catch (e) { $('calcMsg').textContent = u; } });
initHelp();
window.addEventListener('hashchange', () => { if (!loadScenario()) show(location.hash); });
show(location.hash);

Promise.all([
  fetch('data/latest.json?t=' + Date.now()).then(r => r.json()),
  fetch('data/reglementation.json?t=' + Date.now()).then(r => r.json())
]).then(([d, r]) => {
  D = d; R = r;
  if (!D.spot.today) spotView = 'daily';
  document.querySelectorAll('#spotSeg button').forEach(x => x.setAttribute('aria-pressed', x.dataset.v === spotView));
  const S = crossSeries();
  $('serA').innerHTML = $('serB').innerHTML = Object.entries(S).map(([k, s]) => `<option value="${k}">${esc(s.name)}</option>`).join('');
  $('serA').value = 'spot'; $('serB').value = 'fr10';
  $('serA').addEventListener('change', drawCross); $('serB').addEventListener('change', drawCross);
  renderKpis(); renderText(); renderReg(); renderElec(); renderJO(); renderAO(); drawAO();
  if (!loadScenario()) { let st = null; try { st = JSON.parse(store.get('te-calc') || 'null'); } catch (e) {}
    if (st && st.V && st.V.mw) { tech = st.tech === 'wd' ? 'wd' : 'pv'; mode = ['cr', 'ppa', 'mkt'].includes(st.mode) ? st.mode : 'cr'; V = {...defaults(tech), ...st.V}; document.querySelectorAll('#techSeg button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === tech)); document.querySelectorAll('#modeSeg button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === mode)); renderInputs(); calc(); }
    else setTech('pv', true); }
  renderFin(); renderFuel(); if (D.bess && D.bess.spreads) { renderBess(); initBessCalc(); } else $('bess').hidden = true; drawMix(); drawSpot(); drawFin(); drawFuel(); drawBess(); drawCross(); drawCap(); drawNeg(); drawProdM(); drawNb();
  if ($('bess').hidden) document.querySelector('.links a[href="#bess"]').hidden = true;
  $('navStamp').textContent = $('stamp').textContent.split(' · ')[0];
  renderCards(); show(location.hash);
}).catch(e => { $('stamp').textContent = 'Les données n\'ont pas pu être chargées. Recharge la page dans un instant.'; console.error(e); });
}
