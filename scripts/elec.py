"""Indicateurs avancés du marché électrique français, à partir d'Energy-Charts.

- Production par filière (public_power, MW, pas 15 min ou 1 h selon la période)
- Prix day-ahead (price, €/MWh)

Tout est ramené au pas horaire avant calcul :
- prix base = moyenne de toutes les heures
- prix pointe = moyenne des heures 8h-20h du lundi au vendredi, heure de Paris (définition EPEX)
- prix capté d'une filière = somme(prix x production) / somme(production)
- taux de capture = prix capté / prix base
- heures à prix négatif = nombre d'heures (fractions de quart d'heure comprises) où le prix est sous zéro

Les mois terminés sont gardés en cache dans latest.json : seuls le mois en cours
et le précédent sont recalculés à chaque passage, pour limiter les appels.
"""
import json
import time
from collections import defaultdict
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

PARIS = ZoneInfo("Europe/Paris")
API = "https://api.energy-charts.info/"
MONTHS_KEPT = 25

# Regroupement des filières Energy-Charts
GROUPS = {
    "nuc": ["Nuclear"],
    "hyd": ["Hydro Run-of-River", "Hydro water reservoir", "Hydro pumped storage"],
    "sol": ["Solar"],
    "won": ["Wind onshore"],
    "woff": ["Wind offshore"],
    "gas": ["Fossil gas"],
    "coal": ["Fossil hard coal", "Fossil oil", "Fossil brown coal / lignite"],
    "bio": ["Biomass", "Waste"],
}
ZONES = [("FR", "France"), ("DE-LU", "Allemagne"), ("BE", "Belgique"), ("ES", "Espagne"), ("IT-North", "Italie Nord"), ("CH", "Suisse")]


def hourly(unix, values):
    """Moyenne horaire d'une série (MW ou €/MWh). Renvoie {heure_unix: valeur}."""
    acc = defaultdict(list)
    for s, v in zip(unix, values):
        if v is not None:
            acc[s // 3600 * 3600].append(v)
    return {h: sum(v) / len(v) for h, v in acc.items()}


def neg_hours(unix, values):
    """Heures à prix négatif, en comptant la part de l'heure concernée."""
    acc = defaultdict(lambda: [0, 0])
    for s, v in zip(unix, values):
        if v is not None:
            a = acc[s // 3600 * 3600]
            a[0] += v < 0
            a[1] += 1
    return {h: n / t for h, (n, t) in acc.items()}


def month_key(h):
    return datetime.fromtimestamp(h, PARIS).strftime("%Y-%m")


def is_peak(h):
    t = datetime.fromtimestamp(h, PARIS)
    return t.weekday() < 5 and 8 <= t.hour < 20


def production(get, start, end):
    d = json.loads(get(f"{API}public_power?country=fr&start={start}&end={end}"))
    by_name = {p["name"]: p["data"] for p in d["production_types"]}
    out = {}
    for g, names in GROUPS.items():
        series = [hourly(d["unix_seconds"], by_name[n]) for n in names if n in by_name]
        hours = set().union(*series) if series else set()
        out[g] = {h: sum(s.get(h, 0) for s in series) for h in hours}
    out["load"] = hourly(d["unix_seconds"], by_name.get("Load", []))
    # Série brute (pas natif 15 min ou 1 h) pour un prix capté exact
    u = d["unix_seconds"]
    dt = (u[1] - u[0]) / 3600 if len(u) > 1 else 1
    raw = {}
    for g, names in GROUPS.items():
        cols = [by_name[n] for n in names if n in by_name]
        raw[g] = [(s, sum(c[i] or 0 for c in cols)) for i, s in enumerate(u)] if cols else []
    out["_raw"], out["_dt"] = raw, dt
    return out


def month_stats(m, price_h, neg_h, prod, price_q=None):
    now = time.time()
    hs = [h for h in price_h if month_key(h) == m and h <= now]
    if not hs:
        return None
    base = sum(price_h[h] for h in hs) / len(hs)
    pk = [price_h[h] for h in hs if is_peak(h)]

    def capture(keys):
        """Prix capté au pas natif : chaque point de production est valorisé au prix
        du même quart d'heure, ou de l'heure quand le prix est horaire."""
        num = den = 0.0
        raw = prod.get("_raw")
        if raw and price_q is not None:
            cols = [raw[k] for k in keys if raw.get(k)]
            if cols:
                now = time.time()
                for i, (ts, _) in enumerate(cols[0]):
                    if ts > now or month_key(ts) != m:
                        continue
                    p = price_q.get(ts, price_h.get(ts // 3600 * 3600))
                    g = sum(c[i][1] for c in cols)
                    if p is not None and g > 0:
                        num += p * g
                        den += g
                return round(num / den, 1) if den else None
        for h in hs:
            g = sum(prod[k].get(h, 0) for k in keys)
            if g > 0:
                num += price_h[h] * g
                den += g
        return round(num / den, 1) if den else None

    twh = lambda k: round(sum(v for h, v in prod[k].items() if month_key(h) == m) / 1e6, 2)
    return {
        "m": m,
        "hours": len(hs),
        "base": round(base, 1),
        "peak": round(sum(pk) / len(pk), 1) if pk else None,
        "cap_sol": capture(["sol"]),
        "cap_wind": capture(["won", "woff"]),
        "neg": round(sum(neg_h.get(h, 0) for h in hs), 1),
        "prod": {k: twh(k) for k in GROUPS},
        "load": twh("load"),
    }


def months_between(first, last):
    y, mo = map(int, first.split("-"))
    out = []
    while f"{y:04d}-{mo:02d}" <= last:
        out.append(f"{y:04d}-{mo:02d}")
        mo += 1
        if mo == 13:
            y, mo = y + 1, 1
    return out


def monthly(get, price_raw, cache):
    """Statistiques mensuelles, en réutilisant le cache pour les mois clos."""
    today = datetime.now(PARIS).date()
    cur = today.strftime("%Y-%m")
    prev = (today.replace(day=1) - timedelta(days=1)).strftime("%Y-%m")
    first = (today.replace(day=1) - timedelta(days=31 * (MONTHS_KEPT - 1))).strftime("%Y-%m")
    wanted = months_between(first, cur)[-MONTHS_KEPT:]
    known = {r["m"]: r for r in cache or [] if r.get("hours", 0) >= 600 and r.get("v") == 2}
    todo = [m for m in wanted if m not in known or m in (cur, prev)]
    print(f"  mois à calculer : {', '.join(todo) or 'aucun'}")

    price_h = hourly(price_raw["unix_seconds"], price_raw["price"])
    neg_h = neg_hours(price_raw["unix_seconds"], price_raw["price"])
    price_q = {s: p for s, p in zip(price_raw["unix_seconds"], price_raw["price"]) if p is not None}
    for m in todo:
        y, mo = map(int, m.split("-"))
        start = date(y, mo, 1)
        end = (start + timedelta(days=32)).replace(day=1) - timedelta(days=1)
        end = min(end, today)
        prod = production(get, start.isoformat(), end.isoformat())
        st = month_stats(m, price_h, neg_h, prod, price_q)
        if st:
            st["partial"] = m == cur
            st["v"] = 2
            known[m] = st
        time.sleep(3)
    return [known[m] for m in wanted if m in known]


def week(get, price_raw):
    """Production horaire et prix sur les 7 derniers jours."""
    today = datetime.now(PARIS).date()
    prod = production(get, (today - timedelta(days=7)).isoformat(), today.isoformat())
    price_h = hourly(price_raw["unix_seconds"], price_raw["price"])
    hours = sorted(h for h in prod["nuc"] if h in prod["load"])[-168:]
    return {
        "t": [datetime.fromtimestamp(h, PARIS).strftime("%Y-%m-%dT%H") for h in hours],
        "prod": {k: [round(prod[k].get(h, 0) / 1000, 2) for h in hours] for k in GROUPS},
        "load": [round(prod["load"].get(h, 0) / 1000, 2) for h in hours],
        "price": [None if h not in price_h else round(price_h[h], 1) for h in hours],
    }


def neighbours(get):
    """Prix base journaliers (31 jours) et mensuels (13 mois) de la France et de ses voisins."""
    today = datetime.now(PARIS).date()
    start = (today.replace(day=1) - timedelta(days=370)).replace(day=1)
    daily, monthly_avg, tb2 = {}, {}, {}
    for z, _ in ZONES:
        d = json.loads(get(f"{API}price?bzn={z}&start={start}&end={today}"))
        days, months = defaultdict(list), defaultdict(list)
        for h, p in hourly(d["unix_seconds"], d["price"]).items():
            t = datetime.fromtimestamp(h, PARIS)
            days[t.date().isoformat()].append(p)
            months[t.strftime("%Y-%m")].append(p)
        daily[z] = {k: round(sum(v) / len(v), 1) for k, v in days.items() if len(v) >= 20}
        monthly_avg[z] = {k: round(sum(v) / len(v), 1) for k, v in months.items()}
        tbm = defaultdict(list)
        for k, v in days.items():
            if len(v) >= 23:
                s_ = sorted(v)
                tbm[k[:7]].append(sum(s_[-2:]) / 2 - sum(s_[:2]) / 2)
        tb2[z] = {k: round(sum(v) / len(v), 1) for k, v in tbm.items()}
        time.sleep(3)
    dates = [d for d in sorted(daily["FR"]) if d <= today.isoformat()][-31:]
    months = sorted(monthly_avg["FR"])[-13:]
    return {
        "zones": [{"id": z, "name": n} for z, n in ZONES],
        "dates": dates,
        "daily": {z: [daily[z].get(d) for d in dates] for z, _ in ZONES},
        "months": months,
        "monthly": {z: [monthly_avg[z].get(m) for m in months] for z, _ in ZONES},
        "tb2": {z: [tb2[z].get(m) for m in months] for z, _ in ZONES},
    }
