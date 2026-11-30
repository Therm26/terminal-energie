"""Veille automatique du Journal officiel sur l'énergie.

Source : open data de la DILA (https://echanges.dila.gouv.fr/OPENDATA/JORF/), archives
quotidiennes des textes publiés au Journal officiel, sans clé.

À chaque passage, le script lit les archives nouvelles depuis la dernière lue, garde les
textes nouvellement publiés dont le titre ou les mots-clés touchent à l'énergie, et leur
attribue des thèmes. Les actes individuels (nominations, etc.) sont écartés.
"""
import io
import re
import tarfile
import time
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

PARIS = ZoneInfo("Europe/Paris")
BASE = "https://echanges.dila.gouv.fr/OPENDATA/JORF/"
UA = {"User-Agent": "terminal-energie (github.com/Therm26/terminal-energie)"}
KEEP = 400
BACKFILL_DAYS = 30

ENERGY = re.compile(
    r"électricit|énergie|énergétique|gaz naturel|\bgaz\b|éolien|photovolta|solaire|hydrogène|biométhane|biogaz|"
    r"hydroélectri|nucléaire|raccordement|stockage d'électricité|chaleur renouvelable|réseaux? de chaleur|"
    r"biocarburant|carburant|accise sur l'électricité|commission de régulation de l'énergie|effacement|"
    r"autoconsommation|programmation pluriannuelle|certificats d'économies d'énergie|garanties d'origine|"
    r"capacité de production|installations classées.*(éolien|énergie)", re.I)
EXCLUDE = re.compile(
    r"portant nomination|nomination |cessation de fonctions|admission à la retraite|tableau d'avancement|"
    r"attribution de la médaille|portant délégation de signature|délégation de signature|inscription au tableau|"
    r"jury|concours|conférant l'honorariat|liste d'aptitude|liste des emplois|brevet de technicien|contingent d'emplois|"
    r"militaires|habilitation d'agents|élèves|diplôme|certificat d'aptitude professionnelle", re.I)
TAGS = [
    ("Éolien", r"éolien"),
    ("Solaire", r"photovolta|solaire|du soleil"),
    ("Gaz", r"\bgaz\b(?! à effet de serre)|gaz naturel|biométhane|biogaz|gazier"),
    ("Carbone", r"effet de serre|quotas d'émission|échange de quotas|émissions de carbone|captage"),
    ("Hydrogène", r"hydrogène"),
    ("Nucléaire", r"nucléaire|radioacti|réacteur"),
    ("Hydraulique", r"hydroélectri|hydraulique|concession de force"),
    ("Réseaux", r"réseau|raccordement|transport d'électricité|distribution d'électricité|interconnexion"),
    ("Stockage et capacité", r"stockage|effacement|capacité|flexibilit"),
    ("Tarifs et fiscalité", r"tarif|accise|taxe|contribution|prix|cspe|charges de service public"),
    ("Efficacité énergétique", r"économies d'énergie|performance énergétique|rénovation énergétique|efficacité énergétique|diagnostic de performance"),
    ("Chaleur", r"chaleur|géothermi|biomasse"),
    ("Carburants", r"carburant|biocarburant|bornes de recharge|véhicules électriques|mobilité"),
    ("Stratégie", r"programmation pluriannuelle|stratégie nationale|planification|loi de programmation"),
]


def field(xml, tag):
    m = re.search(rf"<{tag}>(.*?)</{tag}>", xml, re.S)
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", "", m.group(1))).strip() if m else ""


def list_files(get):
    html = get(BASE)
    return sorted(set(re.findall(r"JORF_\d{8}-\d{6}\.tar\.gz", html)))


def parse_archive(data, file_day):
    """Textes énergie publiés autour de la date de l'archive."""
    out = []
    since = (file_day - timedelta(days=4)).isoformat()
    with tarfile.open(fileobj=io.BytesIO(data), mode="r:gz") as tar:
        for m in tar:
            if not (m.isfile() and "/texte/version/" in m.name and m.name.endswith(".xml") and "JORFTEXT" in m.name):
                continue
            xml = tar.extractfile(m).read().decode("utf-8", "replace")
            publi = field(xml, "DATE_PUBLI")
            if not publi or publi < since:
                continue
            titre = field(xml, "TITREFULL") or field(xml, "TITRE")
            mcs = " ".join(re.findall(r"<MC>(.*?)</MC>", xml))
            ministere = field(xml, "MINISTERE")
            blob = f"{titre} {mcs.lower()}"
            if EXCLUDE.search(titre) or not ENERGY.search(blob):
                continue
            tid = field(xml, "ID")
            tags = [t for t, rx in TAGS if re.search(rx, blob, re.I)] or ["Énergie"]
            out.append({"id": tid, "date": publi, "nature": field(xml, "NATURE").capitalize().replace("_", " "),
                        "titre": titre, "ministere": ministere, "nor": field(xml, "NOR"), "tags": tags,
                        "url": f"https://www.legifrance.gouv.fr/jorf/id/{tid}"})
    return out


def update(get, get_bytes, old):
    old = old or {}
    if old.get("v") != 3:  # règles de tri modifiées : on relit tout
        old = {}
    files = list_files(get)
    last = old.get("last_file")
    if last:
        todo = [f for f in files if f > last]
    else:
        cutoff = (datetime.now(PARIS).date() - timedelta(days=BACKFILL_DAYS)).strftime("%Y%m%d")
        todo = [f for f in files if f[5:13] >= cutoff]
    print(f"  JO : {len(todo)} archive(s) à lire")
    known = {t["id"]: t for t in old.get("textes", [])}
    for f in todo:
        day = date(int(f[5:9]), int(f[9:11]), int(f[11:13]))
        try:
            for t in parse_archive(get_bytes(BASE + f, UA), day):
                known.setdefault(t["id"], t)
            last = f
        except Exception as e:  # noqa: BLE001
            print(f"  JO {f} : échec ({e!r})")
            break
        time.sleep(1)
    textes = sorted(known.values(), key=lambda t: (t["date"], t["id"]), reverse=True)[:KEEP]
    print(f"  JO : {len(textes)} textes énergie en mémoire")
    return {"v": 3, "last_file": last, "textes": textes}
