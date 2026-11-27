"""Taux et financement : courbe des taux, taux souverains, inflation, crédit aux entreprises.

Sources :
- BCE Data Portal : courbe des taux zone euro (YC, quotidien), taux souverains 10 ans
  (IRS, mensuel), taux de dépôt (FM), coût du crédit aux entreprises en France (MIR)
- Eurostat : inflation IPCH en glissement annuel (prc_hicp_minr, France et zone euro)
"""
import csv
import io
import json
import urllib.parse
from collections import defaultdict
from datetime import date, timedelta

ECB = "https://data-api.ecb.europa.eu/service/data/"
EUROSTAT = "https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/"
MATS = ["3M", "6M", "1Y", "2Y", "3Y", "5Y", "7Y", "10Y", "15Y", "20Y", "30Y"]
MAT_YEARS = {"3M": 0.25, "6M": 0.5}
COUNTRIES = [("FR", "France"), ("DE", "Allemagne"), ("IT", "Italie"), ("ES", "Espagne"), ("BE", "Belgique"), ("NL", "Pays-Bas"), ("PT", "Portugal")]


def ecb_multi(get, key, start):
    """Renvoie {clé de série: [(période, valeur), ...]} pour une requête SDMX à plusieurs séries."""
    txt = get(ECB + key + "?" + urllib.parse.urlencode({"format": "csvdata", "startPeriod": start}))
    out = defaultdict(list)
    for r in csv.DictReader(io.StringIO(txt)):
        if r["OBS_VALUE"]:
            out[r["KEY"]].append((r["TIME_PERIOD"], float(r["OBS_VALUE"])))
    return out


def curve(get):
    start = (date.today() - timedelta(days=800)).isoformat()
    key = "YC/B.U2.EUR.4F.G_N_A+G_N_C.SV_C_YM." + "+".join("SR_" + m for m in MATS)
    data = ecb_multi(get, key, start)
    series = {}
    for k, obs in data.items():
        grade = "aaa" if ".G_N_A." in k else "all"
        mat = k.rsplit("SR_", 1)[1]
        series[(grade, mat)] = dict(obs)
    dates = sorted(series[("all", "10Y")])
    last = dates[-1]

    def nearest(target):
        c = [d for d in dates if d <= target]
        return c[-1] if c else dates[0]

    d_last = date.fromisoformat(last)
    snaps = [("today", last), ("m3", nearest((d_last - timedelta(days=91)).isoformat())), ("y1", nearest((d_last - timedelta(days=365)).isoformat()))]
    out = {"mats": MATS, "years": [MAT_YEARS.get(m, int(m[:-1]) if m.endswith("Y") else 0) for m in MATS]}
    for name, d in snaps:
        out[name] = {"date": d, "aaa": [round(series[("aaa", m)].get(d), 3) if series[("aaa", m)].get(d) is not None else None for m in MATS],
                     "all": [round(series[("all", m)].get(d), 3) if series[("all", m)].get(d) is not None else None for m in MATS]}
    # Série quotidienne du 2 ans et du 10 ans (toutes notations et AAA), 2 ans d'historique
    keep = [d for d in dates if d >= (d_last - timedelta(days=730)).isoformat()]
    daily = {"dates": keep}
    for grade in ("aaa", "all"):
        for m in ("2Y", "10Y"):
            daily[f"{grade}{m[:-1]}"] = [round(series[(grade, m)][d], 3) if d in series[(grade, m)] else None for d in keep]
    # Taux de dépôt BCE au jour le jour, aligné sur les mêmes dates
    dfr = dict(next(iter(ecb_multi(get, "FM/D.U2.EUR.4F.KR.DFR.LEV", keep[0]).values())))
    cur = None
    daily["dfr"] = []
    for d in keep:
        cur = dfr.get(d, cur)
        daily["dfr"].append(cur)
    out["daily"] = daily
    return out


def sovereigns(get, months):
    start = months[0]
    key = "IRS/M." + "+".join(c for c, _ in COUNTRIES) + ".L.L40.CI.0000.EUR.N.Z"
    data = ecb_multi(get, key, start)
    by_c = {k.split(".")[2]: dict(v) for k, v in data.items()}
    return {"countries": [{"id": c, "name": n} for c, n in COUNTRIES],
            "months": months,
            "values": {c: [by_c.get(c, {}).get(m) for m in months] for c, _ in COUNTRIES}}


def inflation(get, months):
    q = [("geo", "FR"), ("geo", "EA"), ("coicop18", "TOTAL"), ("unit", "RCH_A"), ("sinceTimePeriod", months[0])]
    j = json.loads(get(EUROSTAT + "prc_hicp_minr?" + urllib.parse.urlencode(q)))
    geos = list(j["dimension"]["geo"]["category"]["index"])
    times = list(j["dimension"]["time"]["category"]["index"])
    vals = j["value"]
    res = {}
    for gi, g in enumerate(geos):
        res[g] = {t: vals.get(str(gi * len(times) + ti)) for ti, t in enumerate(times)}
    all_m = sorted(set(months) | set(times))[-len(months) - 1:]
    return {"months": all_m, "FR": [res.get("FR", {}).get(m) for m in all_m], "EA": [res.get("EA", {}).get(m) for m in all_m]}


def credit(get, months):
    data = ecb_multi(get, "MIR/M.FR.B.A2I.AM.R.A.2240.EUR.N", months[0])
    obs = dict(next(iter(data.values())))
    ms = sorted(obs)[-len(months):]
    return {"months": ms, "cbi": [obs[m] for m in ms]}
