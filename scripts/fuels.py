"""Gaz, CO2, charbon et rentabilité des centrales thermiques.

Sources :
- Gaz TTF (contrat mensuel le plus proche, NYMEX), charbon API2 Rotterdam, Brent, EUR/USD :
  Yahoo Finance, cours de clôture quotidiens
- Quotas CO2 (EUA) : prix des enchères primaires EEX, publiés chaque jour d'enchère
  (fichier de l'année en cours + archive 2012-2025)
- Prix spot France : déjà téléchargé par update.py (Energy-Charts)

Hypothèses standard, affichées sur le site :
- Centrale gaz à cycle combiné (CCGT) : rendement 50 %, 0,202 tCO2/MWh de gaz
  -> 2 MWh de gaz et 0,404 t de CO2 par MWh d'électricité
- Centrale charbon : rendement 38 %, 0,341 tCO2/MWh de charbon, 6,978 MWh par tonne (6 000 kcal/kg)
"""
import io
import json
import re
import time
import zipfile
from collections import OrderedDict, defaultdict
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

PARIS = ZoneInfo("Europe/Paris")
YAHOO = "https://query1.finance.yahoo.com/v8/finance/chart/{}?range=2y&interval=1d"
BROWSER = {"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36"}
EEX_YEAR = "https://public.eex-group.com/eex/eua-auction-report/emission-spot-primary-market-auction-report-{}-data.xlsx"
EEX_ARCHIVE = ("https://www.eex.com/fileadmin/EEX/Downloads/Markets/Environmentals/EUA_Emission_Spot_Primary_Market_Auction_Report/"
               "Archive_Reports/emission-spot-primary-market-auction-report-2012-2025-data.zip")

GAS_EFF, GAS_EF = 0.50, 0.202
COAL_EFF, COAL_EF, COAL_MWH_T = 0.38, 0.341, 6.978
DAYS_KEPT = 400


def yahoo(get_bytes, symbol):
    """Cours de clôture quotidiens sur 2 ans. Yahoo limite certains serveurs : on essaie plusieurs adresses."""
    urls = [f"https://query2.finance.yahoo.com/v8/finance/chart/{symbol}?range=2y&interval=1d",
            f"https://query1.finance.yahoo.com/v8/finance/chart/{symbol}?range=2y&interval=1d",
            f"https://query2.finance.yahoo.com/v7/finance/spark?symbols={symbol}&range=2y&interval=1d"]
    last_err = None
    for u in urls:
        try:
            j = json.loads(get_bytes(u, BROWSER, tries=1).decode("utf-8"))
            r = j["chart"]["result"][0] if "chart" in j else j["spark"]["result"][0]["response"][0]
            out = {}
            for t, c in zip(r["timestamp"], r["indicators"]["quote"][0]["close"]):
                if c is not None:
                    out[datetime.fromtimestamp(t, PARIS).date().isoformat()] = round(c, 3)
            return out
        except Exception as e:  # noqa: BLE001
            last_err = e
            time.sleep(3)
    raise RuntimeError(f"Yahoo {symbol} : {last_err}")


def xlsx_rows(data):
    """Lit la première feuille d'un .xlsx sans dépendance : [{colonne: valeur}]."""
    z = zipfile.ZipFile(io.BytesIO(data))
    strings = []
    if "xl/sharedStrings.xml" in z.namelist():
        ss = z.read("xl/sharedStrings.xml").decode("utf-8")
        strings = [re.sub(r"<[^>]+>", "", m) for m in re.findall(r"<si>(.*?)</si>", ss, re.S)]
    sheet = z.read("xl/worksheets/sheet1.xml").decode("utf-8")
    rows = []
    for row in re.findall(r"<row[^>]*>(.*?)</row>", sheet, re.S):
        cells = {}
        for col, attrs, val in re.findall(r'<c r="([A-Z]+)\d+"([^>]*?)(?:/>|>(?:<f>[^<]*</f>)?<v>([^<]*)</v></c>)', row):
            if val == "":
                continue
            cells[col] = strings[int(val)] if 't="s"' in attrs else val
        rows.append(cells)
    return rows


def eua_from_xlsx(data):
    """{date: prix moyen des enchères du jour}, en €/tCO2. Les colonnes sont repérées par leur titre."""
    rows = xlsx_rows(data)
    col = {}
    for r in rows[:15]:
        names = {str(v).strip().lower(): k for k, v in r.items()}
        if "date" in names and any(n.startswith("auction price") for n in names):
            col["date"] = names["date"]
            col["price"] = next(k for n, k in names.items() if n.startswith("auction price"))
            col["status"] = names.get("status")
            break
    if not col:
        raise RuntimeError("colonnes EEX introuvables")
    by_day = defaultdict(list)
    for r in rows:
        try:
            serial, price = float(r.get(col["date"], "")), float(r.get(col["price"], ""))
        except ValueError:
            continue
        if col["status"] and "success" not in str(r.get(col["status"], "")).lower():
            continue
        if not 5 < price < 500 or not 40000 < serial < 60000:
            continue
        d = (date(1899, 12, 30) + timedelta(days=int(serial))).isoformat()
        by_day[d].append(price)
    print(f"  EEX : {len(by_day)} jours d'enchères lus")
    return {d: round(sum(v) / len(v), 2) for d, v in by_day.items()}


def eua(get_bytes, cache):
    today = datetime.now(PARIS).date()
    start = (today - timedelta(days=DAYS_KEPT + 10)).isoformat()
    prices = {d: v for d, v in (cache or {}).items() if d >= start}
    # Archive figée : seulement si le cache ne couvre pas le début de la période
    if not prices or min(prices) > (today - timedelta(days=DAYS_KEPT - 20)).isoformat():
        z = zipfile.ZipFile(io.BytesIO(get_bytes(EEX_ARCHIVE, BROWSER)))
        for name in z.namelist():
            m = re.search(r"report-(\d{4})-data\.xlsx$", name)
            if m and int(m.group(1)) >= today.year - 2:
                prices.update({d: v for d, v in eua_from_xlsx(z.read(name)).items() if d >= start})
        time.sleep(2)
    for y in sorted({today.year, (today - timedelta(days=10)).year}):
        try:
            prices.update(eua_from_xlsx(get_bytes(EEX_YEAR.format(y), BROWSER)))
        except Exception as e:  # noqa: BLE001
            print(f"  EEX {y} : {e}")
    return {d: prices[d] for d in sorted(prices) if d >= start}


def power_days(price_raw):
    """Prix base et pointe journaliers France, à partir des prix spot bruts."""
    base, peak = defaultdict(list), defaultdict(list)
    for s, p in zip(price_raw["unix_seconds"], price_raw["price"]):
        if p is None:
            continue
        t = datetime.fromtimestamp(s, PARIS)
        k = t.date().isoformat()
        base[k].append(p)
        if t.weekday() < 5 and 8 <= t.hour < 20:
            peak[k].append(p)
    avg = lambda a: round(sum(a) / len(a), 2)
    return {k: avg(v) for k, v in base.items() if len(v) >= 20}, {k: avg(v) for k, v in peak.items() if len(v) >= 10}


def build(get_bytes, price_raw, old):
    old = old or {}
    raw = {}
    for key, sym in (("ttf", "TTF=F"), ("api2", "MTF=F"), ("brent", "BZ=F"), ("eurusd", "EURUSD=X")):
        try:
            raw[key] = yahoo(get_bytes, sym)
        except Exception as e:  # noqa: BLE001
            print(f"  Yahoo {sym} : échec ({e!r})")
            raw[key] = dict(zip(old.get("dates", []), old.get(key, [])))
        time.sleep(1)
    try:
        raw["eua"] = eua(get_bytes, old.get("eua_cache"))
    except Exception as e:  # noqa: BLE001
        print(f"  EUA : échec ({e!r})")
        raw["eua"] = old.get("eua_cache", {})
    base, peak = power_days(price_raw) if price_raw else ({}, {})

    today = datetime.now(PARIS).date().isoformat()
    dates = sorted(d for d in set(raw["ttf"]) | set(raw["eua"]) if d <= today)[-DAYS_KEPT:]
    if not dates:
        raise RuntimeError("aucune date")
    last = {}
    series = {k: [] for k in ("ttf", "eua", "api2", "brent", "eurusd")}
    for d in dates:  # report de la dernière valeur connue (week-ends, jours sans enchère)
        for k in series:
            if d in raw[k]:
                last[k] = raw[k][d]
            series[k].append(last.get(k))
    out = {"dates": dates, **series, "eua_cache": raw["eua"],
           "base": [base.get(d) for d in dates], "peak": [peak.get(d) for d in dates],
           "fresh": {k: max(raw[k]) if raw[k] else None for k in ("ttf", "eua", "api2", "brent")}}
    gas_mc, coal_mc, css, cds, css_peak = [], [], [], [], []
    for i in range(len(dates)):
        ttf, co2, api2, fx = out["ttf"][i], out["eua"][i], out["api2"][i], out["eurusd"][i]
        g = round(ttf / GAS_EFF + co2 * GAS_EF / GAS_EFF, 2) if ttf is not None and co2 is not None else None
        c = round(api2 / fx / COAL_MWH_T / COAL_EFF + co2 * COAL_EF / COAL_EFF, 2) if None not in (api2, fx, co2) else None
        b, p = out["base"][i], out["peak"][i]
        gas_mc.append(g)
        coal_mc.append(c)
        css.append(round(b - g, 2) if b is not None and g is not None else None)
        css_peak.append(round(p - g, 2) if p is not None and g is not None else None)
        cds.append(round(b - c, 2) if b is not None and c is not None else None)
    out.update({"gas_mc": gas_mc, "coal_mc": coal_mc, "css": css, "css_peak": css_peak, "cds": cds,
                "hyp": {"gas_eff": GAS_EFF, "gas_ef": GAS_EF, "coal_eff": COAL_EFF, "coal_ef": COAL_EF, "coal_mwh_t": COAL_MWH_T}})
    return out
