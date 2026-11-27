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
  invest: {name: 'Investisseur infrastructure', kpis: ['spot','spot30','oat','spread','e3m','dfr'], order: ['elec','taux','calc','cross','reg']},
  bank:   {name: 'Banquier project finance', kpis: ['e3m','dfr','oat','spread','estr','spot30'], order: ['taux','calc','cross','elec','reg']},
  dev:    {name: 'Développeur renouvelable', kpis: ['spot','tomorrow','spot30','co2','e3m','oat'], order: ['elec','reg','calc','taux','cross']},
  buyer:  {name: "Acheteur d'énergie", kpis: ['spot','tomorrow','spot30','conso','co2','nuc'], order: ['elec','cross','taux','reg','calc']}
};

let D, R, profile = store.get('te-profile') || 'invest';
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
    estr: ['€STR', f2(D.rates.estr[0]), '%', 'au ' + D.rates.estr[1], '']
  };
}
function renderKpis() {
  const K = kpiDefs();
  $('kpis').innerHTML = PROFILES[profile].kpis.map(id => {
    const k = K[id];
    return `<div class="kpi"><div class="l">${esc(k[0])}</div><div class="v num">${esc(k[1])}<small>${esc(k[2])}</small></div><div class="d ${k[4]}">${esc(k[3])}</div></div>`;
  }).join('');
  PROFILES[profile].order.forEach((k, i) => { const s = document.querySelector(`[data-k="${k}"]`); if (s) s.style.order = i; });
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
  $('mixLeg').innerHTML = SRC.map(s => `<span><i style="background:${s[1]}"></i>${s[0]}</span>`).join('') + '<span><i style="background:var(--ink);height:3px;vertical-align:3px"></i>Consommation</span>';
  const d12 = (m.fr10[L] - m.fr10[L - 12]) * 100, spr = (m.fr10[L] - m.de10[L]) * 100;
  $('rateLead').textContent = `L'OAT 10 ans est à ${f2(m.fr10[L])} % en ${frMonth(m.months[L])}, ${d12 >= 0 ? '+' : ''}${f0(d12)} pb sur un an, et l'écart avec le Bund atteint ${f0(spr)} pb. L'Euribor 3 mois est à ${f2(m.e3m[L])} %. Le calculateur plus bas montre ce que 100 pb de plus retirent au TRI d'un parc.`;
  const RT = [['Taux de dépôt BCE', D.rates.dfr], ['Refinancement principal BCE', D.rates.mro], ['€STR', D.rates.estr], ['Euribor 3 mois (moy. mensuelle)', [m.e3m[L], frMonth(m.months[L])]], ['OAT 10 ans (moy. mensuelle)', [m.fr10[L], frMonth(m.months[L])]], ['Bund 10 ans (moy. mensuelle)', [m.de10[L], frMonth(m.months[L])]]];
  $('rateTab').innerHTML = RT.map(r => `<tr><td>${esc(r[0])}</td><td class="n">${f2(r[1][0])} %</td><td class="n">${esc(r[1][1])}</td></tr>`).join('');
  $('rateLeg').innerHTML = [['OAT 10 ans', 'var(--ink)'], ['Bund 10 ans', '#7d8a92'], ['Euribor 3M', '#2772b2'], ['Taux de dépôt BCE', '#e4a800']].map(s => `<span><i style="background:${s[1]}"></i>${s[0]}</span>`).join('');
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

function drawMix() {
  const svg = $('mixSvg'), W = svg.clientWidth, H = svg.clientHeight; if (!W || !D) return;
  const P = {l: 36, r: 10, t: 10, b: 26}, m = D.mix.hours, N = m.length;
  const top = Math.max(...m.map(d => SRC.reduce((a, s) => a + Math.max(0, d[s[2]]), 0)), ...m.map(d => d[1]));
  const st = nice(top / 4), ymax = Math.ceil(top / st) * st;
  const x = i => P.l + i * (W - P.l - P.r) / (N - 1), y = v => H - P.b - v / ymax * (H - P.t - P.b);
  let g = axisY(W, H, P, 0, ymax, st, v => v), base = new Array(N).fill(0);
  SRC.forEach(s => {
    const t = m.map((d, i) => base[i] + Math.max(0, d[s[2]] || 0));
    g += `<polygon points="${t.map((v, i) => x(i) + ',' + y(v)).join(' ')} ${base.map((v, i) => x(i) + ',' + y(v)).reverse().join(' ')}" fill="${s[1]}" opacity=".92"/>`;
    base = t;
  });
  g += `<polyline points="${m.map((d, i) => x(i) + ',' + y(d[1])).join(' ')}" fill="none" stroke="var(--ink)" stroke-width="2"/>`;
  const ev = W < 520 ? 6 : 3;
  m.forEach((d, i) => { if (i % ev === 0) g += `<text x="${x(i)}" y="${H - 8}" text-anchor="middle" font-size="12" fill="var(--mut)">${esc(i === 0 || d[0].endsWith('00h') ? d[0] : d[0].slice(3))}</text>`; });
  svg.innerHTML = g;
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
  const left = scale(series.filter(s => !s.right).flatMap(s => s.data));
  const right = opts.right ? scale(series.filter(s => s.right).flatMap(s => s.data)) : null;
  const Y = (v, sc) => H - P.b - (v - sc.lo) / (sc.hi - sc.lo) * (H - P.t - P.b);
  let g = axisY(W, H, P, left.lo, left.hi, left.st, v => fmt(v, left.st < 1 ? 1 : 0) + (opts.unitL || ''));
  if (right) g += axisY(W, H, P, right.lo, right.hi, right.st, v => fmt(v, right.st < 1 ? 1 : 0) + (opts.unitR || ''), 'r');
  series.forEach(s => {
    const sc = s.right ? right : left; let pts = [], segs = [];
    s.data.forEach((v, i) => { if (v == null) { if (pts.length) segs.push(pts); pts = []; } else pts.push(x(i) + ',' + Y(v, sc)); });
    if (pts.length) segs.push(pts);
    segs.forEach(p => { g += `<polyline points="${p.join(' ')}" fill="none" stroke="${s.color}" stroke-width="${s.w || 2}" ${s.dash ? 'stroke-dasharray="5 4"' : ''}/>`; });
    const li = s.data.map((v, i) => v == null ? -1 : i).filter(i => i >= 0).pop();
    if (!opts.right && li != null) g += `<text x="${x(li) + 5}" y="${Y(s.data[li], sc) + 4}" font-size="12" fill="${s.color}">${f1(s.data[li])}</text>`;
  });
  months.forEach((m, i) => { if (i % (W < 520 ? 12 : 6) === 0 || i === N - 1) g += `<text x="${x(i)}" y="${H - 8}" text-anchor="middle" font-size="12" fill="var(--mut)">${frMonth(m)}</text>`; });
  svg.innerHTML = g;
}
function drawRates() {
  if (!D) return; const m = D.rates.monthly;
  drawLines($('rateSvg'), m.months, [{data: m.fr10, color: 'var(--ink)', w: 2.5}, {data: m.de10, color: '#7d8a92'}, {data: m.e3m, color: '#2772b2'}, {data: m.dfr, color: '#e4a800', dash: 1}], {unitL: ' %'});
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
    dfr: {name: 'Taux de dépôt BCE (%)', data: m.dfr, unit: ' %'}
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
  $('agTab').innerHTML = R.agenda.filter(a => a.date >= today).map((a, i) => `<tr><td class="nowrap"><span class="tag">${esc(a.approx || frDate(a.date))}</span></td><td><b>${esc(a.titre)}</b></td><td>${esc(a.pourquoi)}</td><td class="cal"><button class="ghost small" data-ics="${R.agenda.indexOf(a)}">Ajouter</button></td></tr>`).join('');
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
const PRE = {pv: {mw: 20, capex: 850, yld: 1300, tarif: 74.13, opex: 20, deg: 0.4, merch: 60, gear: 70}, wd: {mw: 20, capex: 1500, yld: 2300, tarif: 77.08, opex: 45, deg: 0.2, merch: 60, gear: 70}};
const FIELDS = [['mw', 'Puissance (MW)', 1], ['capex', 'CAPEX (€/kW)', 10], ['yld', 'Productible (kWh/kW/an)', 10], ['tarif', 'Tarif CRE 20 ans (€/MWh)', 0.5], ['merch', 'Prix après contrat (€/MWh)', 1], ['opex', 'OPEX (€/kW/an)', 1], ['gear', 'Part de dette (%)', 1], ['base', 'Taux de base Euribor/swap (%)', 0.05], ['marge', 'Marge bancaire (%)', 0.05], ['tenor', 'Maturité de la dette (ans)', 1]];
let tech = 'pv', V = {};
const finDefaults = () => ({base: D ? +D.rates.monthly.e3m[D.rates.monthly.e3m.length - 1].toFixed(2) : 2.6, marge: 1.7, tenor: 18});
function irr(cf) {
  const npv = r => cf.reduce((a, c, t) => a + c / Math.pow(1 + r, t), 0); let lo = -0.9, hi = 1;
  if (npv(lo) * npv(hi) > 0) return NaN;
  for (let i = 0; i < 120; i++) { const m = (lo + hi) / 2; if (npv(lo) * npv(m) <= 0) hi = m; else lo = m; }
  return (lo + hi) / 2;
}
function model(shock) {
  const kw = V.mw * 1000, capex = kw * V.capex, eb = [];
  for (let t = 1; t <= 30; t++) eb.push(kw * V.yld * Math.pow(1 - V.deg / 100, t - 1) / 1000 * (t <= 20 ? V.tarif : V.merch) - kw * V.opex * Math.pow(1.02, t - 1));
  const r = (V.base + V.marge) / 100 + shock / 10000, n = Math.max(1, Math.min(30, Math.round(V.tenor))), af = r > 0 ? (1 - Math.pow(1 + r, -n)) / r : n;
  const debt = capex * V.gear / 100, ds = debt / af, minE = Math.min(...eb.slice(0, n));
  return {pj: irr([-capex, ...eb]), eq: irr([-(capex - debt), ...eb.map((e, i) => i < n ? e - ds : e)]), dscr: minE / ds, dmax: minE / 1.3 * af / capex * 100, rate: r * 100};
}
const pc = x => isNaN(x) ? 'n.d.' : f1(x * 100) + ' %';
function calc() {
  FIELDS.forEach(([k]) => { const v = parseFloat($('in-' + k).value); if (!isNaN(v)) V[k] = v; });
  const m = model(0);
  $('rEq').textContent = pc(m.eq); $('rPj').textContent = pc(m.pj);
  $('rDs').textContent = isFinite(m.dscr) ? f2(m.dscr) + 'x' : 'n.d.'; $('rDm').textContent = f0(m.dmax) + ' %';
  $('shockTab').innerHTML = [0, 100, 200, 300].map(s => { const k = model(s); return `<tr><td>${s ? '+' + s + ' pb' : 'Aujourd\'hui'}</td><td class="n">${f2(k.rate)} %</td><td class="n">${pc(k.eq)}</td><td class="n">${f0(k.dmax)} % du CAPEX</td></tr>`; }).join('');
}
function setTech(t, reset) {
  tech = t; V = reset ? {...PRE[t], ...finDefaults()} : {...V, ...PRE[t]};
  document.querySelectorAll('#techSeg button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === t));
  FIELDS.forEach(([k]) => { $('in-' + k).value = V[k]; }); calc(); store.set('te-tech', t);
}

// ---------- Démarrage ----------
const ro = new ResizeObserver(() => { drawMix(); drawSpot(); drawRates(); if (D) drawCross(); });
['mixSvg', 'spotSvg', 'rateSvg', 'crossSvg'].forEach(id => ro.observe($(id)));

$('profile').value = profile;
$('profile').addEventListener('change', e => { profile = e.target.value; store.set('te-profile', profile); if (D) renderKpis(); });
$('spotSeg').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; spotView = b.dataset.v; document.querySelectorAll('#spotSeg button').forEach(x => x.setAttribute('aria-pressed', x === b)); drawSpot(); });
$('chips').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; tag = b.dataset.t; renderReg(); });
$('q').addEventListener('input', () => renderReg());
$('agTab').addEventListener('click', e => { const b = e.target.closest('[data-ics]'); if (b) { const a = R.agenda[+b.dataset.ics]; downloadIcs([a], 'terminal-energie-' + a.date + '.ics'); } });
$('icsAll').addEventListener('click', () => { const t = new Date().toISOString().slice(0, 10); downloadIcs(R.agenda.filter(a => a.date >= t), 'terminal-energie-agenda.ics'); });
$('pdfBtn').addEventListener('click', () => { $('studyDate').textContent = new Date().toLocaleDateString('fr-FR'); $('studyProfile').textContent = PROFILES[profile].name; window.print(); });
$('inputs').innerHTML = FIELDS.map(([k, l, s]) => `<div><label for="in-${k}">${l}</label><input id="in-${k}" type="number" inputmode="decimal" step="${s}"></div>`).join('');
$('inputs').addEventListener('input', calc);
$('techSeg').addEventListener('click', e => { const b = e.target.closest('button'); if (b) setTech(b.dataset.v, false); });
$('resetCalc').addEventListener('click', () => setTech(tech, true));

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
  renderKpis(); renderText(); renderReg();
  setTech(store.get('te-tech') === 'wd' ? 'wd' : 'pv', true);
  drawMix(); drawSpot(); drawRates(); drawCross();
}).catch(e => { $('stamp').textContent = 'Les données n\'ont pas pu être chargées. Recharge la page dans un instant.'; console.error(e); });
}
