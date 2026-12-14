# Terminal Énergie France

Les données publiques de l'énergie et des infrastructures en France, sur un écran, mises à jour deux fois par jour.

**Site : https://therm26.github.io/terminal-energie/**

## Ce qu'on y trouve

- **Marché électricité** : production par filière sur 24 h, mix en direct, prix spot day-ahead (aujourd'hui, demain, 31 jours, 25 mois)
- **Taux** : courbe zone euro 3 mois à 30 ans, taux souverains de 7 pays, inflation et taux réel, coût indicatif de la dette projet, crédit aux entreprises
- **Gaz et CO2** : prix du quota de CO2, coût d'une centrale gaz et charbon, marges (clean spark et dark spreads), Brent
- **Batteries (BESS)** : spreads TB1, TB2 et TB4, revenu théorique d'arbitrage d'une batterie 1 MW / 2 MWh, prix de la réserve primaire FCR en France, comparaison avec les voisins, charge et décharge des batteries et des STEP sur 7 jours, parc installé, revenu indicatif d'un projet
- **Croiser deux séries** : graphique à double axe et corrélation sur 25 mois
- **Textes et appels d'offres** : chaque texte avec ce qu'il change en une phrase, filtres par filière, agenda exportable vers ton calendrier (.ics)
- **Calculateur** : parc solaire ou éolien vendu sous complément de rémunération CRE, en PPA ou au prix de marché ; impôt sur les sociétés avec amortissement et report des pertes, IFER, dette à annuités ou sculptée sur un DSCR cible ; TRI projet et actionnaire après impôt, VAN, LCOE, DSCR, chocs de taux, sensibilités, flux annuels, export Excel et lien de scénario
- **Profils métier** : investisseur, banquier project finance, développeur, acheteur d'énergie
- **Export PDF** de la page en étude datée

## Sources

| Donnée | Source |
|---|---|
| Production, consommation, CO2 | RTE éCO2mix temps réel via [ODRE](https://odre.opendatasoft.com/explore/dataset/eco2mix-national-tr/) |
| Prix spot France | EPEX SPOT via [Energy-Charts](https://www.energy-charts.info/) (Fraunhofer ISE) |
| Taux, change | [BCE Data Portal](https://data.ecb.europa.eu/), [Eurostat](https://ec.europa.eu/eurostat) pour l'inflation |
| Quotas CO2 | Enchères primaires [EEX](https://www.eex.com/en/markets/environmentals/eu-ets1-eu-ets2-auctions) |
| Réserve primaire FCR | Résultats des enchères FCR, prix France, [regelleistung.net](https://www.regelleistung.net/) |
| Parc de batteries et de STEP | [Registre national des installations](https://odre.opendatasoft.com/explore/dataset/registre-national-installation-production-stockage-electricite-agrege/) (ODRE) |
| Gaz TTF, charbon (mensuel), Brent | FMI et EIA via [FRED](https://fred.stlouisfed.org/) |
| Textes, AO, agenda | CRE, Journal officiel, ministère (tenus à la main dans `data/reglementation.json`) |

## Fonctionnement

- `scripts/update.py` interroge les sources (Python standard, aucune dépendance) et écrit `data/latest.json`
- `.github/workflows/update.yml` le lance chaque jour à 7h et 14h15 (heure de Paris en hiver), puis publie le site sur GitHub Pages
- Le site est statique (`index.html`, `style.css`, `app.js`) et lit les deux fichiers JSON

Pour ajouter un texte ou une date d'agenda, modifie `data/reglementation.json` et pousse : le site se republie.

Lancer en local : `python scripts/update.py && python -m http.server`, puis ouvrir http://localhost:8000.

Projet personnel de Théophile Herrmann. Rien ici n'est un conseil en investissement.
