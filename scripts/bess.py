"""Batteries (BESS) : spreads de prix, revenu d'arbitrage théorique, réserve primaire FCR, parc et usage.

Sources publiques, sans clé :
- Prix spot France : déjà téléchargés par update.py (Energy-Charts, EPEX SPOT)
- Réserve primaire (FCR) : résultats des enchères de la coopération FCR, prix de règlement
  de la France par bloc de 4 heures (regelleistung.net)
- Charge et décharge des batteries, pompage et turbinage des STEP : RTE éCO2mix temps réel (ODRE)
- Puissance installée des batteries : registre national des installations (ODRE)

Définitions :
- TB1, TB2, TB4 : chaque jour, moyenne des 1, 2 ou 4 heures les plus chères moins moyenne des
  1, 2 ou 4 heures les moins chères (prix horaires)
- Revenu d'arbitrage théorique d'une batterie 1 MW / 2 MWh : un cycle par jour, décharge sur les
  2 heures les plus chères, charge sur les 2 moins chères, rendement aller-retour 88 %.
  C'est une borne haute : prévision parfaite, ordre charge/décharge non contraint, pas de frais.
"""
import io
import json
import re
import time
import urllib.parse
import zipfile
from collections import defaultdict
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

PARIS = ZoneInfo("Europe/Paris")
UA = {"User-Agent": "terminal-energie (github.com/Therm26/terminal-energie)"}
FCR_URL = ("https://www.regelleistung.net/apps/cpp-publisher/api/v1/download/tenders/resultsoverview"
           "?date={}&exportFormat=xlsx&market=CAPACITY&productTypes=FCR")
ODRE = "https://odre.opendatasoft.com/api/explore/v2.1/catalog/datasets/"
ETA = 0.88
DAYS = 400
FCR_PER_RUN = 120


def hourly_by_day(price_raw):
    """{jour: [prix horaires]} à partir des prix bruts (pas 15 min ou 1 h)."""
    acc = defaultdict(list)
    for s, p in zip(price_raw["unix_seconds"], price_raw["price"]):
        if p is not None:
            acc[s // 3600 * 3600].append(p)
    days = defaultdict(list)
    for h in sorted(acc):
        days[datetime.fromtimestamp(h, PARIS).date().isoformat()].append(sum(acc[h]) / len(acc[h]))
    return {d: v for d, v in days.items() if len(v) >= 23}


def tb(prices, k):
    s = sorted(prices)
    return sum(s[-k:]) / k - sum(s[:k]) / k


def arbitrage(prices, hours=2, eta=ETA):
    """Revenu net (€) d'une batterie de 1 MW, durée `hours`, sur une journée."""
    s = sorted(prices)
    return sum(s[-hours:]) - sum(s[:hours]) / eta


def spreads(price_raw):
    days = hourly_by_day(price_raw)
    today = datetime.now(PARIS).date().isoformat()
    keys = sorted(d for d in days if d <= today)
    daily = {"dates": keys[-DAYS:]}
    for k in (1, 2, 4):
        daily[f"tb{k}"] = [round(tb(days[d], k), 1) for d in daily["dates"]]
    for h in (1, 2, 4):
        daily[f"arb{h}"] = [round(arbitrage(days[d], h), 1) for d in daily["dates"]]
    months = defaultdict(list)
    for d in keys:
        months[d[:7]].append(d)
    mo = {"months": sorted(months)[-25:]}
    for k in (1, 2, 4):
        mo[f"tb{k}"] = [round(sum(tb(days[d], k) for d in months[m]) / len(months[m]), 1) for m in mo["months"]]
    for h in (1, 2, 4):
        mo[f"arb{h}"] = [round(sum(arbitrage(days[d], h) for d in months[m]), 0) for m in mo["months"]]
    mo["days"] = [len(months[m]) for m in mo["months"]]
    return {"daily": daily, "monthly": mo}


def xlsx_cells(data):
    z = zipfile.ZipFile(io.BytesIO(data))
    strings = []
    if "xl/sharedStrings.xml" in z.namelist():
        strings = [re.sub(r"<[^>]+>", "", m) for m in re.findall(r"<si>(.*?)</si>", z.read("xl/sharedStrings.xml").decode("utf-8"), re.S)]
    rows = []
    for row in re.findall(r"<row[^>]*>(.*?)</row>", z.read("xl/worksheets/sheet1.xml").decode("utf-8"), re.S):
        cells = {}
        for col, attrs, inner in re.findall(r'<c r="([A-Z]+)\d+"([^>]*?)(?:/>|>(.*?)</c>)', row, re.S):
            t = re.search(r"<t[^>]*>(.*?)</t>", inner or "", re.S)
            v = re.search(r"<v>(.*?)</v>", inner or "", re.S)
            if t:
                cells[col] = t.group(1)
            elif v:
                cells[col] = strings[int(v.group(1))] if 't="s"' in attrs else v.group(1)
        rows.append(cells)
    return rows


def fcr_day(get_bytes, d):
    """Prix de règlement FCR France des 6 blocs de 4 h (€/MW par bloc)."""
    rows = xlsx_cells(get_bytes(FCR_URL.format(d), UA))
    head = {v: k for k, v in rows[0].items()}
    pc = next((k for n, k in head.items() if n.startswith("FRANCE_SETTLEMENTCAPACITY_PRICE")), None)
    nc = head.get("PRODUCTNAME")
    if not pc:
        raise RuntimeError("colonne France absente")
    blocks = {}
    for r in rows[1:]:
        try:
            blocks[r.get(nc, "")] = float(r[pc])
        except (KeyError, ValueError):
            continue
    if len(blocks) < 6:
        raise RuntimeError(f"{len(blocks)} blocs")
    return [round(blocks[k], 2) for k in sorted(blocks)]


def fcr(get_bytes, cache):
    cache = dict(cache or {})
    today = datetime.now(PARIS).date()
    wanted = [(today - timedelta(days=i)).isoformat() for i in range(0, DAYS)]
    todo = [d for d in wanted if d not in cache][:FCR_PER_RUN]
    ok = 0
    for d in todo:
        try:
            cache[d] = fcr_day(get_bytes, d)
            ok += 1
        except Exception as e:  # noqa: BLE001
            if d != today.isoformat():
                print(f"  FCR {d} : {e}")
        time.sleep(0.5)
    print(f"  FCR : {ok} jour(s) ajouté(s), {len(cache)} en mémoire")
    keep = set(wanted)
    return {d: v for d, v in sorted(cache.items()) if d in keep}


def usage(get):
    """Charge et décharge des batteries et des STEP, au pas horaire, sur 7 jours (MW)."""
    since = (datetime.now(PARIS) - timedelta(days=7)).strftime("%Y-%m-%dT%H:%M:%S")
    q = urllib.parse.urlencode({
        "select": "date_heure,stockage_batterie,destockage_batterie,pompage,hydraulique_step_turbinage",
        "where": f'destockage_batterie is not null and date_heure>="{since}"',
        "order_by": "date_heure", "limit": 100, "offset": 0})
    rows = []
    for off in range(0, 800, 100):
        page = json.loads(get(ODRE + "eco2mix-national-tr/records?" + q.replace("offset=0", f"offset={off}")))["results"]
        rows += page
        if len(page) < 100:
            break
    out = {"t": [], "bat_dis": [], "bat_ch": [], "step_turb": [], "step_pump": []}
    for r in rows:
        t = datetime.fromisoformat(r["date_heure"]).astimezone(PARIS)
        if t.minute:
            continue
        out["t"].append(t.strftime("%Y-%m-%dT%H"))
        out["bat_dis"].append(r.get("destockage_batterie") or 0)
        out["bat_ch"].append(r.get("stockage_batterie") or 0)
        out["step_turb"].append(r.get("hydraulique_step_turbinage") or 0)
        out["step_pump"].append(r.get("pompage") or 0)
    return out


def parc(get):
    """Batteries du registre national agrégé : puissance (MW) et énergie (MWh) par année de mise en service."""
    q = urllib.parse.urlencode({
        "select": "sum(puismaxinstallee) as kw,sum(energiestockable) as kwh,count(*) as n,max(datemiseenservice_date) as last",
        "where": 'technologie="Batterie"', "group_by": "year(datemiseenservice_date) as y", "limit": 100})
    rows = json.loads(get(ODRE + "registre-national-installation-production-stockage-electricite-agrege/records?" + q))["results"]
    q2 = urllib.parse.urlencode({"select": "sum(puismaxinstallee) as kw", "where": 'technologie="Pompage turbinage"'})
    step = json.loads(get(ODRE + "registre-national-installation-production-stockage-electricite-agrege/records?" + q2))["results"][0]["kw"]
    years = sorted((r for r in rows if r["y"]), key=lambda r: r["y"])
    last = max(r["last"] for r in years if r["last"])[:10]
    return {"bat_mw": round(sum(r["kw"] or 0 for r in rows) / 1000), "bat_mwh": round(sum(r["kwh"] or 0 for r in rows) / 1000),
            "bat_n": sum(r["n"] or 0 for r in rows), "step_mw": round((step or 0) / 1000), "last": last,
            "years": [r["y"] for r in years], "mw_y": [round((r["kw"] or 0) / 1000) for r in years]}


def build(get, get_bytes, price_raw, old):
    old = old or {}
    out = dict(old)
    for key, fn in (("spreads", lambda: spreads(price_raw)),
                    ("fcr", lambda: fcr(get_bytes, old.get("fcr"))),
                    ("usage", lambda: usage(get)),
                    ("parc", lambda: parc(get))):
        try:
            out[key] = fn()
            print(f"  bess.{key} : ok")
        except Exception as e:  # noqa: BLE001
            print(f"  bess.{key} : échec ({e!r})")
    return out
