"""Gaz, CO2, pétrole et rentabilité des centrales thermiques.

Sources publiques, accessibles sans clé :
- Quotas CO2 (EUA) : prix des enchères primaires EEX, chaque jour d'enchère
  (fichier de l'année en cours + archive 2012-2025)
- Gaz naturel Europe (TTF, moyenne mensuelle, $/MMBtu) et charbon (Australie, $/t) :
  FMI, via FRED (séries PNGASEUUSDM et PCOALAUUSDM)
- Brent ($/baril, quotidien) : EIA, via FRED (DCOILBRENTEU)
- EUR/USD : taux de référence BCE

Le prix quotidien du TTF n'existe pas en source gratuite et automatisable :
le site affiche la moyenne mensuelle du FMI, avec son décalage de publication.

Hypothèses standard :
- Centrale gaz à cycle combiné : rendement 50 %, 0,202 tCO2/MWh de gaz
  -> 2 MWh de gaz et 0,404 tCO2 par MWh d'électricité
- Centrale charbon : rendement 38 %, 0,341 tCO2/MWh de charbon, 6,978 MWh par tonne (6 000 kcal/kg)
"""
import csv
import io
import re
import time
import urllib.parse
import zipfile
from collections import defaultdict
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

PARIS = ZoneInfo("Europe/Paris")
FRED = "https://fred.stlouisfed.org/graph/fredgraph.csv?id={}"
ECB = "https://data-api.ecb.europa.eu/service/data/"
EEX_YEAR = "https://public.eex-group.com/eex/eua-auction-report/emission-spot-primary-market-auction-report-{}-data.xlsx"
EEX_ARCHIVE = ("https://www.eex.com/fileadmin/EEX/Downloads/Markets/Environmentals/EUA_Emission_Spot_Primary_Market_Auction_Report/"
               "Archive_Reports/emission-spot-primary-market-auction-report-2012-2025-data.zip")
UA = {"User-Agent": "terminal-energie (github.com/Therm26/terminal-energie)"}

GAS_EFF, GAS_EF = 0.50, 0.202
COAL_EFF, COAL_EF, COAL_MWH_T = 0.38, 0.341, 6.978
MWH_PER_MMBTU = 0.293071
DAYS_KEPT = 400


def fred(get_bytes, series, start):
    txt = get_bytes(FRED.format(series), UA).decode("utf-8")
    out = {}
    for row in csv.reader(io.StringIO(txt)):
        if len(row) == 2 and row[0][:4].isdigit() and row[0] >= start and row[1] not in ("", "."):
            out[row[0]] = float(row[1])
    return out


def ecb_fx(get_bytes, freq, start):
    url = ECB + f"EXR/{freq}.USD.EUR.SP00.A?" + urllib.parse.urlencode({"format": "csvdata", "startPeriod": start})
    return {r["TIME_PERIOD"]: float(r["OBS_VALUE"]) for r in csv.DictReader(io.StringIO(get_bytes(url, UA).decode("utf-8"))) if r["OBS_VALUE"]}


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
            if val != "":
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
            col = {"date": names["date"], "status": names.get("status"),
                   "price": next(k for n, k in names.items() if n.startswith("auction price"))}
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
        if 5 < price < 500 and 40000 < serial < 60000:
            by_day[(date(1899, 12, 30) + timedelta(days=int(serial))).isoformat()].append(price)
    print(f"  EEX : {len(by_day)} jours d'enchères lus")
    return {d: round(sum(v) / len(v), 2) for d, v in by_day.items()}


def eua(get_bytes, cache, start):
    today = datetime.now(PARIS).date()
    prices = {d: v for d, v in (cache or {}).items() if d >= start}
    if not prices or min(prices) > (date.fromisoformat(start) + timedelta(days=20)).isoformat():
        z = zipfile.ZipFile(io.BytesIO(get_bytes(EEX_ARCHIVE, UA)))
        for name in z.namelist():
            m = re.search(r"report-(\d{4})-data\.xlsx$", name)
            if m and int(m.group(1)) >= int(start[:4]):
                prices.update({d: v for d, v in eua_from_xlsx(z.read(name)).items() if d >= start})
        time.sleep(2)
    for y in sorted({today.year, (today - timedelta(days=10)).year}):
        try:
            prices.update(eua_from_xlsx(get_bytes(EEX_YEAR.format(y), UA)))
        except Exception as e:  # noqa: BLE001
            print(f"  EEX {y} : {e}")
    return {d: prices[d] for d in sorted(prices) if d >= start}


def build(get_bytes, elec_monthly, old):
    old = old or {}
    today = datetime.now(PARIS).date()
    months = [r["m"] for r in elec_monthly or []]
    start_m = (months[0] if months else (today - timedelta(days=760)).isoformat()[:7]) + "-01"
    start_d = min(start_m, (today - timedelta(days=DAYS_KEPT + 10)).isoformat())

    src = {}
    jobs = {
        "eua": lambda: eua(get_bytes, (old.get("daily") or {}).get("eua_cache"), start_d),
        "brent": lambda: fred(get_bytes, "DCOILBRENTEU", start_d),
        "fx_d": lambda: ecb_fx(get_bytes, "D", start_d),
        "gas_m": lambda: fred(get_bytes, "PNGASEUUSDM", start_m),
        "coal_m": lambda: fred(get_bytes, "PCOALAUUSDM", start_m),
        "fx_m": lambda: ecb_fx(get_bytes, "M", start_m[:7]),
    }
    for k, fn in jobs.items():
        try:
            src[k] = fn()
            print(f"  {k} : {len(src[k])} points")
        except Exception as e:  # noqa: BLE001
            print(f"  {k} : échec ({e!r})")
            src[k] = {}
        time.sleep(1)

    # --- quotidien : CO2, Brent, change
    keep_from = (today - timedelta(days=DAYS_KEPT)).isoformat()
    dates = sorted(d for d in set(src["eua"]) | set(src["brent"]) if keep_from <= d <= today.isoformat())
    daily = {"dates": dates, "eua_cache": src["eua"]}
    last = {}
    for k in ("eua", "brent", "fx_d"):
        daily[k] = []
        for d in dates:
            if d in src[k]:
                last[k] = src[k][d]
            daily[k].append(last.get(k))
    daily["brent_eur"] = [round(b / f, 2) if b and f else None for b, f in zip(daily["brent"], daily["fx_d"])]
    daily["co2_gas"] = [round(e * GAS_EF / GAS_EFF, 2) if e else None for e in daily["eua"]]
    daily["fresh"] = {"eua": max(src["eua"]) if src["eua"] else None, "brent": max(src["brent"]) if src["brent"] else None}
    if not dates:
        daily = old.get("daily") or daily

    # --- mensuel : gaz, charbon, coûts marginaux, spreads
    eua_m = defaultdict(list)
    for d, v in src["eua"].items():
        eua_m[d[:7]].append(v)
    monthly = {k: [] for k in ("ttf", "coal", "eua", "gas_mc", "coal_mc", "base", "peak", "css", "css_peak", "cds")}
    monthly["months"] = months
    for r in elec_monthly or []:
        m = r["m"]
        fx, g, c = src["fx_m"].get(m), src["gas_m"].get(m + "-01"), src["coal_m"].get(m + "-01")
        e = round(sum(eua_m[m]) / len(eua_m[m]), 2) if eua_m.get(m) else None
        ttf = round(g / MWH_PER_MMBTU / fx, 2) if g and fx else None
        coal = round(c / fx / COAL_MWH_T, 2) if c and fx else None
        gmc = round(ttf / GAS_EFF + e * GAS_EF / GAS_EFF, 2) if ttf and e else None
        cmc = round(coal / COAL_EFF + e * COAL_EF / COAL_EFF, 2) if coal and e else None
        for k, v in (("ttf", ttf), ("coal", coal), ("eua", e), ("gas_mc", gmc), ("coal_mc", cmc), ("base", r.get("base")), ("peak", r.get("peak"))):
            monthly[k].append(v)
        monthly["css"].append(round(r["base"] - gmc, 2) if gmc and r.get("base") is not None else None)
        monthly["css_peak"].append(round(r["peak"] - gmc, 2) if gmc and r.get("peak") is not None else None)
        monthly["cds"].append(round(r["base"] - cmc, 2) if cmc and r.get("base") is not None else None)
    if not any(monthly["ttf"]) and old.get("monthly"):
        monthly = old["monthly"]
    return {"daily": daily, "monthly": monthly,
            "hyp": {"gas_eff": GAS_EFF, "gas_ef": GAS_EF, "coal_eff": COAL_EFF, "coal_ef": COAL_EF, "coal_mwh_t": COAL_MWH_T}}
