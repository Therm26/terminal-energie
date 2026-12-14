"""Met à jour data/latest.json à partir de sources publiques gratuites.

Sources :
- RTE éCO2mix temps réel via ODRE (opendatasoft) : production, consommation, CO2
- EPEX SPOT day-ahead France via Energy-Charts (Fraunhofer ISE) : prix spot
- BCE Data Portal : taux de dépôt, refi, €STR, Euribor 3M, OAT et Bund 10 ans

Lancé chaque jour par .github/workflows/update.yml. Aucune dépendance externe.
Si une source échoue, la valeur précédente est gardée.
"""
import csv
import io
import json
import time
import urllib.parse
import urllib.request
from collections import OrderedDict
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import elec
import rates as rates2
import fuels
import veille
import bess

PARIS = ZoneInfo("Europe/Paris")
ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "latest.json"
PRICE_RAW = {}
UA = {"User-Agent": "terminal-energie (github.com/Therm26/terminal-energie)"}


import socket
socket.setdefaulttimeout(60)


def get(url, tries=4):
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers=UA)
            with urllib.request.urlopen(req, timeout=90) as r:
                return r.read().decode("utf-8")
        except Exception as e:  # noqa: BLE001
            print(f"  essai {i + 1} échoué : {url[:90]} ({e})", flush=True)
            # Energy-Charts limite le nombre d'appels : on attend plus longtemps sur un 429
            time.sleep(20 * (i + 1) if "429" in str(e) else 4)
    raise RuntimeError(url)


def get_bytes(url, headers=None, tries=3):
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers=headers or UA)
            with urllib.request.urlopen(req, timeout=90) as r:
                return r.read()
        except Exception as e:  # noqa: BLE001
            print(f"  essai {i + 1} échoué : {url[:90]} ({e})", flush=True)
            time.sleep(20 * (i + 1) if "429" in str(e) else 4)
    raise RuntimeError(url)


def r1(x):
    return None if x is None else round(x / 1000, 1)


def mix():
    since = (datetime.now(timezone.utc) - timedelta(hours=25)).strftime("%Y-%m-%dT%H:%M:%S")
    fields = "date_heure,consommation,nucleaire,eolien,solaire,hydraulique,gaz,charbon,fioul,bioenergies,ech_physiques,taux_co2"
    q = urllib.parse.urlencode({
        "select": fields,
        "where": f'consommation is not null and date_heure>="{since}"',
        "order_by": "date_heure",
        "limit": 100,
    })
    url = "https://odre.opendatasoft.com/api/explore/v2.1/catalog/datasets/eco2mix-national-tr/records?" + q
    rows = json.loads(get(url))["results"]
    if len(rows) < 8:
        raise RuntimeError("éCO2mix : trop peu de points")
    hours = []
    for x in rows:
        t = datetime.fromisoformat(x["date_heure"]).astimezone(PARIS)
        if t.minute != 0:
            continue
        hours.append([
            t.strftime("%d %Hh"), r1(x["consommation"]), r1(x["nucleaire"]), r1(x["eolien"]),
            r1(x["solaire"]), r1(x["hydraulique"]), r1(x["gaz"]),
            r1((x["charbon"] or 0) + (x["fioul"] or 0)), r1(x["bioenergies"]),
            r1(x["ech_physiques"]), x["taux_co2"],
        ])
    z = rows[-1]
    t = datetime.fromisoformat(z["date_heure"]).astimezone(PARIS)
    now = {
        "at": t.isoformat(), "conso": z["consommation"] / 1000, "nuc": z["nucleaire"] / 1000,
        "hyd": z["hydraulique"] / 1000, "sol": z["solaire"] / 1000, "gaz": z["gaz"] / 1000,
        "eol": z["eolien"] / 1000, "bio": z["bioenergies"] / 1000,
        "foss": ((z["charbon"] or 0) + (z["fioul"] or 0)) / 1000,
        "ech": z["ech_physiques"] / 1000, "co2": z["taux_co2"],
    }
    return {"now": now, "hours": hours[-24:]}


def spot():
    today = datetime.now(PARIS).date()
    start = today.replace(day=1) - timedelta(days=760)
    url = f"https://api.energy-charts.info/price?bzn=FR&start={start}&end={today + timedelta(days=2)}"
    d = json.loads(get(url))
    PRICE_RAW.update(d)
    days, months, hourly = OrderedDict(), OrderedDict(), {}
    for s, p in zip(d["unix_seconds"], d["price"]):
        if p is None:
            continue
        t = datetime.fromtimestamp(s, PARIS)
        k = t.date().isoformat()
        days.setdefault(k, []).append(p)
        months.setdefault(k[:7], []).append(p)
        hourly.setdefault(k, {}).setdefault(t.hour, []).append(p)
    avg = lambda a: round(sum(a) / len(a), 1)
    def day_profile(day):
        h = hourly.get(day.isoformat())
        if not h or len(h) < 23:
            return None
        return {"date": day.isoformat(), "hourly": [round(sum(v) / len(v), 1) for _, v in sorted(h.items())]}
    daily = [[k, avg(v)] for k, v in days.items() if k <= today.isoformat()]
    return {
        "today": day_profile(today),
        "tomorrow": day_profile(today + timedelta(days=1)),
        "daily": daily[-31:],
        "monthly": [[k, avg(v)] for k, v in months.items() if k <= today.isoformat()[:7]][-25:],
    }


def ecb(series, start=None, last=None):
    q = {"format": "csvdata"}
    if start:
        q["startPeriod"] = start
    if last:
        q["lastNObservations"] = last
    txt = get(f"https://data-api.ecb.europa.eu/service/data/{series}?" + urllib.parse.urlencode(q))
    return [(r["TIME_PERIOD"], float(r["OBS_VALUE"])) for r in csv.DictReader(io.StringIO(txt)) if r["OBS_VALUE"]]


def fr_date(iso):
    return "/".join(reversed(iso.split("-")))


def rates():
    start = (datetime.now(PARIS).date().replace(day=1) - timedelta(days=800)).isoformat()[:7]
    fr = dict(ecb("IRS/M.FR.L.L40.CI.0000.EUR.N.Z", start=start))
    de = dict(ecb("IRS/M.DE.L.L40.CI.0000.EUR.N.Z", start=start))
    e3 = dict(ecb("FM/M.U2.EUR.RT.MM.EURIBOR3MD_.HSTA", start=start))
    dfr_daily = ecb("FM/D.U2.EUR.4F.KR.DFR.LEV", start=start + "-01")
    dfr_m = OrderedDict()
    for d, v in dfr_daily:
        dfr_m[d[:7]] = v
    months = sorted(set(fr) & set(de) & set(e3))[-25:]
    dfr = ecb("FM/D.U2.EUR.4F.KR.DFR.LEV", last=1)[-1]
    mro = ecb("FM/D.U2.EUR.4F.KR.MRR_FR.LEV", last=1)[-1]
    estr = ecb("EST/B.EU000A2X2A25.WT", last=1)[-1]
    return {
        "dfr": [dfr[1], fr_date(dfr[0])], "mro": [mro[1], fr_date(mro[0])], "estr": [estr[1], fr_date(estr[0])],
        "monthly": {
            "months": months,
            "fr10": [fr[m] for m in months], "de10": [de[m] for m in months],
            "e3m": [round(e3[m], 3) for m in months], "dfr": [dfr_m.get(m) for m in months],
        },
    }


def main():
    data = json.loads(OUT.read_text("utf-8")) if OUT.exists() else {}
    ok = []
    print("début", datetime.now(PARIS).isoformat(timespec="seconds"))
    for key, fn in (("mix", mix), ("spot", spot), ("rates", rates)):
        try:
            data[key] = fn()
            ok.append(key)
            print(f"{key} : ok")
        except Exception as e:  # noqa: BLE001
            print(f"{key} : échec, valeur précédente gardée ({e})")
    if PRICE_RAW:
        old = data.get("elec", {})
        new = dict(old)
        for key, fn in (
            ("monthly", lambda: elec.monthly(get, PRICE_RAW, old.get("monthly"))),
            ("week", lambda: elec.week(get, PRICE_RAW)),
            ("neighbours", lambda: elec.neighbours(get)),
        ):
            try:
                new[key] = fn()
                print(f"elec.{key} : ok")
            except Exception as e:  # noqa: BLE001
                print(f"elec.{key} : échec, valeur précédente gardée ({e!r})")
        data["elec"] = new
    months = (data.get("rates") or {}).get("monthly", {}).get("months")
    if months:
        old = data.get("fin", {})
        new = dict(old)
        for key, fn in (
            ("curve", lambda: rates2.curve(get)),
            ("sovereigns", lambda: rates2.sovereigns(get, months)),
            ("inflation", lambda: rates2.inflation(get, months)),
            ("credit", lambda: rates2.credit(get, months)),
        ):
            try:
                new[key] = fn()
                print(f"fin.{key} : ok")
            except Exception as e:  # noqa: BLE001
                print(f"fin.{key} : échec, valeur précédente gardée ({e!r})")
        data["fin"] = new
    try:
        data["fuels"] = fuels.build(get_bytes, (data.get("elec") or {}).get("monthly"), data.get("fuels"))
        print("fuels : ok")
    except Exception as e:  # noqa: BLE001
        print(f"fuels : échec, valeur précédente gardée ({e!r})")
    try:
        data["bess"] = bess.build(get, get_bytes, PRICE_RAW, data.get("bess"))
        print("bess : ok")
    except Exception as e:  # noqa: BLE001
        print(f"bess : échec, valeur précédente gardée ({e!r})")
    try:
        data["veille"] = veille.update(get, get_bytes, data.get("veille"))
        print("veille : ok")
    except Exception as e:  # noqa: BLE001
        print(f"veille : échec, valeur précédente gardée ({e!r})")
    if not ok:
        raise SystemExit("Aucune source n'a répondu")
    data["updated"] = datetime.now(PARIS).isoformat(timespec="minutes")
    OUT.parent.mkdir(exist_ok=True)
    OUT.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), "utf-8")


if __name__ == "__main__":
    main()
