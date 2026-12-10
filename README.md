# Kartentisch

Kartenspiele online zusammen spielen – wie am echten Tisch.
Die Website kennt **keine Spielregeln**: Es gibt nur Karten, Stapel, Hände und (optional) einen freien Tisch.
Die Spieler legen selbst, ziehen selbst und drücken selbst auf „Gewonnen“.

- 2–4 Spieler (pro Deck einstellbar), jeder auf seinem eigenen Gerät
- Raum erstellen → 4-stelligen Code oder Link teilen → Mitspieler geben Code und dann ihren Namen ein
- Namen sind frei wählbar und lassen sich im Spiel ändern (Menü → „Meinen Namen ändern“)
- Jede Karte existiert genau einmal. Fremde Handkarten sind geheim.
- Kein Server, kein Konto, keine Kosten (Verbindung direkt zwischen den Browsern über WebRTC/PeerJS)

## Lokal starten

```bash
py -m http.server 8080
```

Dann <http://localhost:8080> öffnen. (Direkt per Doppelklick auf `index.html` geht es nicht – der Browser braucht einen kleinen Server.)

## Bedienung

| Was | Wie |
|---|---|
| Karte ziehen | Auf den verdeckten Stapel tippen – oder Karte auf die Hand ziehen |
| Karte legen | Karte auf einen Stapel / den Tisch ziehen – oder antippen und Ziel wählen |
| Karte weitergeben | Auf einen Mitspieler ziehen |
| Tischkarte umdrehen | Doppelklick, oder antippen → „Aufdecken“ |
| Mischen, Austeilen, Ablage neu mischen | **⋯** neben dem Stapel |
| Neue Runde | Menü → „Neue Runde“ (sammelt alles ein und mischt) |
| Hand sortieren / umsortieren | „Sortieren“ oder Karte in der Hand verschieben |
| Sieg eintragen | „🏆 Gewonnen“ |
| Fehler rückgängig machen | „↶ Zurück“ oben (oder Strg+Z) – nimmt die letzte Aktion zurück, mehrfach möglich (bis zu 30 Schritte) |

Lädt ein Mitspieler die Seite neu, kommt er automatisch auf seinen alten Platz zurück.
Schließt der Host (Raum-Ersteller) die Seite, kann er den Raum auf der Startseite **fortsetzen**.

## Pasch (Würfelspiel)

Neben den Kartenspielen gibt es ein Würfelspiel mit Spielblock, das die Punkte automatisch ausrechnet
(`decks/wuerfelpasch/`, Logik in `js/dice.js`, Oberfläche in `js/dice-ui.js`). Beim Erstellen wählt man die Variante:

- **Classic** – 5 Würfel, 13 Felder, Bonus +35 ab 63 oben
- **Extreme** – 6 Würfel (einer davon 0–9), 3 Tokens pro Spiel für zusätzliche Würfe, 22 Felder, Bonus +45 ab 73 oben

Würfel antippen = behalten. Nach dem Würfeln zeigt der Block in der eigenen Spalte, was jedes Feld bringen würde –
antippen trägt ein. „↶ Zurück“ nimmt Einträge (und „Neues Spiel“) zurück. Leertaste = würfeln.
Ist ein Spieler offline, kann der Host für ihn weiterspielen.

## Kreuz & Quer (Ankreuz-Würfelspiel)

Würfelspiel mit digitalem Ankreuzzettel (`decks/kreuzundquer/`, Logik in `js/cross.js`, Oberfläche in `js/cross-ui.js`).
Varianten unterscheiden sich nur im Zettel (`VARIANTS` in `js/cross.js` – jede Reihe = Farbe + Zahlenfolge), die Regeln bleiben gleich.

- Wer dran ist, würfelt (2 weiße + 4 farbige Würfel) und beendet danach den Zug.
- Jeder kreuzt auf dem eigenen Zettel an (Feld antippen). Passende Felder zum Wurf leuchten auf.
  Nur von links nach rechts; das letzte Feld erst ab 5 Kreuzen – dann ist die Reihe für alle geschlossen.
- Punkte pro Reihe, Fehlwürfe (−5) und Endsumme werden automatisch ausgerechnet.
- „Fehlwurf (−5)“ streicht ein Fehlwurf-Kästchen. Hat der Würfelnde nichts angekreuzt, fragt „Zug beenden“ nach.
- Ist eine Reihe geschlossen, erscheint unter ihrem Würfel „✕ raus“ (und „↺ zurück“ zum Rückgängigmachen).
- „↶ Zurück“ nimmt den eigenen letzten Schritt zurück.
- Ende bei zwei geschlossenen Reihen oder 4 Fehlwürfen eines Spielers.

## Klecks! (Farbblock-Würfelspiel)

Würfelspiel mit eigenem Farbblatt (`decks/klecks/`, Logik in `js/klecks.js`, Oberfläche in `js/klecks-ui.js`).
Varianten unterscheiden sich nur im Blatt (`VARIANTS` in `js/klecks.js`: 7 Zeilen à 15 Farbbuchstaben g/y/b/p/o + Sternfelder).

- Würfelnder würfelt 3 Farb- + 3 Zahlenwürfel. Jeder wählt 1 Farbe + 1 Zahl, markiert die Felder und tippt „Eintragen“ – oder „Passen“.
- Die Website prüft die Regeln: Startspalte H, zusammenhängend, gleiche Farbe, genaue Anzahl, an eigenes Kreuz grenzend,
  Würfelnder wählt zuerst (ab dem 4. Wurf), Joker kosten ein „!“.
- Volle Spalten / Farben werden automatisch gewertet (zuerst = oberer Wert bzw. 5, später = unterer bzw. 3; gleicher Wurf zählt als zuerst).
- Ende nach dem Wurf, in dem jemand zwei Farben komplett hat. Allein: 2 + 2 Würfel, 30 Würfe.
- „↶ Zurück“ nimmt den eigenen letzten Eintrag zurück.

## Phasenlauf (Brettspiel mit Karten)

Brett mit 32 Aktionsfeldern, Phasenring und 96 Zahlenkarten (`decks/phasenlauf/`, Logik in `js/phasen.js`, Oberfläche in `js/phasen-ui.js`).

- Zug: würfeln → Würfel wählen (Pasch: einfach oder doppelt) → Stein läuft, besetzte Felder werden übersprungen → Aktion des Feldes →
  Phase auslegen / anlegen (freiwillig) → eine Karte abwerfen.
- 8 Aktionen: +1/+2/+3 Karten, Joker (nur die anderen sehen die Vorderseite), +1 & Extra-Zug, Ablage durchsuchen,
  Tauschen (1–4 ab, eine mehr nehmen), Alle +1, Fragen (nach einer Zahl), Freie Wahl (Startfeld).
- Die Website prüft Phasen und Anlegen (inkl. Joker-Regeln) und rückt die Phasenanzeiger am Durchgangsende vor (+2 / +1).
  Wer die Phase nicht geschafft hat, wählt 5 Karten zum Behalten. Wer zuerst den Lorbeerkranz erreicht, gewinnt.
- „↶ Zurück“ nimmt die eigenen Schritte zurück – bis zum nächsten Würfeln.
- Brett-Reihenfolge: `BOARD` in `js/phasen.js`.

## Wuff! (Lauf-Kartenspiel mit Figuren)

6er-Brett mit 96 Feldern (16 pro Farbe), vermessen nach einem Foto des Originalbretts (`js/dog-board.js`),
Logik in `js/dog.js`, Oberfläche in `js/dog-ui.js`, 110 Karten.

- Karten (Bilder in `decks/wuff/cards/<Typ>.jpg`, Rückseite `back.jpg` = Logo): je 7× 2, 3, 5, 6, 8, 9, 10, 12, 4±, 1–7,
  Tausch und Kopie (=), je 10× 1/11 und 13 (beide auch Start), 6× Magnet. Kopie gilt als die zuletzt ausgespielte Karte,
  Magnet zieht eine Figur vorwärts bis direkt hinter die nächste Figur. Originale liegen in `quellbilder/karten/wuff/`.

- Karte wählen → Figuren, die damit ziehen können, leuchten → Figur anfassen und auf ein leuchtendes Feld ziehen
  (oder Figur antippen, Feld antippen). Schlagen, Verbrennen (7) und Tauschen passieren automatisch.
- Woanders hingezogen = freier Zug wie am echten Tisch (ohne Regelprüfung, ohne Karte). Danach die Karte über
  „Frei verschieben / Karte ohne Zug ablegen“ abwerfen.
- 4 oder 6 Spieler: Teams (gegenüber), 4 Figuren im Zwinger, Kartentausch mit dem Partner.
  2, 3 oder 5: jeder für sich, 4 Figuren (eine sofort auf dem Start, 3 im Zwinger), Karte nach links.
- Brettmitte: Ziehstapel (mit Anzahl), Ablage, Runde + Kartenzahl; der Geber ist markiert. Austeilen und Ausspielen sind animiert.
- Runden mit 6, 5, 4, 3, 2 Karten. Wer nicht ziehen kann, scheidet für die Runde aus.
- „↶ Zurück“ nimmt den eigenen letzten Schritt zurück (bis der Nächste spielt).

## Tiefstapler (verdeckte Karten, niedrige Summe)

52 Karten (0–13, die 0 und 13 je 2×, alle anderen 4×), 7/8 = PEEK, 9/10 = SPY, 11/12 = SWAP
(`decks/tiefstapler/`, Logik in `js/cabo.js`, Oberfläche in `js/cabo-ui.js`). Bewusst ohne Regel-Engine – wie am echten Tisch:

- Jeder hat 4 verdeckte Karten. Antippen → anschauen (nur du siehst sie, die anderen sehen 👀), tauschen, aufdecken, ablegen.
- Nachziehstapel antippen = ziehen (nur du siehst die Karte). Ablage antippen = oberste nehmen bzw. gezogene ablegen.
- Ziehen per Finger/Maus: gezogene Karte auf eigene Karte = tauschen, Karte auf Karte = tauschen (SWAP), Karte auf Ablage = ablegen.
- „Mehrere gleiche tauschen“, Strafkarte, „Stopp!“, „Alle aufdecken & zählen“ (Summen + Punkte: Rufer 0 wenn niedrigste, sonst +10; genau 100 → 50).
- „↶ Zurück“ nimmt die letzte Aktion zurück.

## Nö! (Ablege-Kartenspiel, ohne Regel-Engine)

104 Karten (`decks/noe/deck.json`, Logik in `js/nope.js`, Oberfläche in `js/nope-ui.js`). Die Website prüft keine Regeln –
sie verwaltet nur Ziehstapel, Ablage, Hände, Mischen, Austeilen, wer dran ist und „↶ Zurück“.

- Karten stehen in der deck.json unter `cards`: `kind` (`num`, `joker`, `eye` = Durchblick, `reset` = Neustart, `pick` = Auswahl),
  `colors` (`r`, `y`, `g`, `b` – eine oder zwei), `number`, `count` und optional `image` (Bild im Deck-Ordner).
  Ohne `image` wird ein einfaches Platzhalter-Design gezeichnet.
- Handkarten antippen = auswählen (mehrere möglich, die Nummer zeigt die Reihenfolge – die letzte liegt oben),
  dann auf die Ablage tippen oder ziehen. In der Hand per Ziehen umsortieren oder „Sortieren“.
- Durchblick-Karten (Auge) liegen auf der Ablage nach unten versetzt; die Karte darunter leuchtet und steht unter der Ablage („gilt: …“).
- **⋯** am Ziehstapel: mischen, Ablage untermischen, oberste Ablagekarte zurück auf die Hand.

## Tiefflieger (Auslage-Kartenspiel, −2 bis 12)

150 Karten (−2 ×5, −1 ×10, 0 ×15, 1–12 je ×10), `decks/tiefflieger/`, Logik in `js/skyjo.js`, Oberfläche in `js/skyjo-ui.js`.
Fürs Querformat gebaut (Mac, iPad): links die Gegner (Auslage um 180° gedreht, zum Gegner hin), Mitte Ziehstapel/Ablage, rechts groß die eigenen 3 × 4 Karten.
Die Kartengröße wird aus dem freien Platz berechnet – kein Scrollen. Hochkant: untereinander.

- Die Website führt den Zug: Ziehstapel oder Ablage antippen → eigene Karte antippen = tauschen, oder (nur gezogene Karte) Ablage antippen = abwerfen und eine verdeckte Karte aufdecken. Ziehen per Finger/Maus geht auch.
- Spalten mit 3 gleichen offenen Karten werden entfernt; Rundenende, Verdoppeln (Beender nicht allein am wenigsten, Punkte > 0), Punkteliste und Spielende ab 100 Punkten laufen automatisch.
- Gemalte Karten: in der deck.json `"images": { "-2": "cards/m2.jpg", …, "12": "cards/12.jpg" }` und `"back": "cards/back.jpg"` eintragen. Ohne Bilder wird ein Platzhalter gezeichnet.

## Schlaufuchs (Würfelspiel mit fünf Farbbereichen)

`decks/schlaufuchs/`, Logik in `js/clever.js`, Oberfläche in `js/clever-ui.js`. 1–4 Spieler, 6 Würfel (weiß, gelb, blau,
grün, orange, lila). 6 Runden (1–2 Spieler), 5 (3 Spieler), 4 (4 Spieler).

- Aktiv: bis zu 3 Würfe, jeweils einen Würfel nehmen (kommt aufs Würfelfeld), alle kleineren kommen aufs Silbertablett.
  Danach nehmen die anderen gleichzeitig je einen Würfel vom Tablett; alle tippen „Fertig“, dann ist der Nächste dran.
- Jeder genommene Würfel wird sofort eingetragen: die passenden Felder auf dem eigenen Block leuchten. Die Website prüft
  alle Bereichsregeln (Gelb/Blau beliebig, Grün ≥, Orange ×2/×3, Lila aufsteigend), vergibt Boni samt Ketten, Füchse,
  Neu-würfeln (↻) und Extra-Würfel (+1) und rechnet die Punkte.
- Solo: nach dem aktiven Zug ein Passiv-Wurf, die 3 niedrigsten Würfel liegen auf dem Tablett.
- Host kann für Spieler, die offline sind, würfeln bzw. sie überspringen. „↶ Zurück“ geht bis zum letzten Wurf zurück.

## Doppelblick (Reaktionsspiel mit runden Karten)

`decks/doppelblick/`, Logik in `js/dobble.js`, Oberfläche in `js/dobble-ui.js`. Eine Karte liegt in der Mitte, der Rest wird
gleichmäßig verteilt; jeder sieht nur seine eigene oberste Karte (Mitspieler nur als Name + Kartenanzahl).
Nach einem 3-2-1-Countdown spielen alle gleichzeitig. Wer zuerst trifft, legt seine Karte auf die Mitte – kommt ein Treffer
für eine Mittelkarte an, die schon überdeckt ist, heißt es „zu spät“. Wer zuerst alle Karten los ist, gewinnt.

- Ohne Karten in der deck.json gibt es Platzhalter: 55 Karten à 8 Emoji, je zwei Karten haben genau ein gemeinsames Symbol.
  Das doppelte Symbol antippen; falsch = 1 Sekunde Pause.
- Eingescannte Karten: quadratische Bilder des runden Kartenscans (Kreis mittig, Rand egal – er wird rund abgeschnitten) in
  `decks/doppelblick/cards/` legen und eintragen: `"cards": [{ "image": "cards/01.jpg" }, …]`. Dann zählt das Antippen der
  eigenen Karte bzw. „Gefunden!“ (wie am Tisch, ohne Prüfung). Optional pro Karte `"symbols": ["Apfel", …]` – dann prüft die
  Website wieder selbst. Die Karten werden bei jedem Austeilen zufällig gedreht.

## Neues Spiel (Deck) hinzufügen

1. Ordner anlegen: `decks/<name>/` (z. B. `decks/phase10/`)
2. Kartenbilder hineinlegen (SVG, PNG oder JPG; alle im gleichen Seitenverhältnis) plus ein Bild für die Rückseite.
3. `decks/<name>/deck.json` anlegen:

```json
{
  "name": "Mein Spiel",
  "description": "Ein Satz, worum es geht.",
  "minPlayers": 2,
  "maxPlayers": 4,
  "aspect": 0.667,
  "back": "back.png",
  "table": true,
  "piles": [
    { "id": "ziehen", "name": "Nachziehstapel", "faceUp": false },
    { "id": "ablage", "name": "Ablagestapel", "faceUp": true }
  ],
  "startPile": "ziehen",
  "deal": 7,
  "shouts": ["Fertig!", { "text": "Stopp", "color": "#ff6b6b" }],
  "rules": ["Regel 1 …", "Regel 2 …"],
  "cards": [
    { "name": "Rot 1", "image": "karten/rot-1.png", "count": 2 },
    { "name": "Joker", "image": "karten/joker.png", "count": 4 }
  ]
}
```

| Feld | Bedeutung |
|---|---|
| `aspect` | Breite ÷ Höhe der Kartenbilder (z. B. 0.667 für 2:3) |
| `table` | `true` = freie Tischfläche zum Auslegen (z. B. Rommé), `false` = nur Stapel (z. B. Uno) |
| `piles` | Die Stapel in der Mitte. `faceUp: true` = offen (man sieht die oberste Karte) |
| `startPile` | Hier liegen am Anfang/bei „Neue Runde“ alle Karten gemischt |
| `deal` | Vorschlag beim Austeilen |
| `shouts` | Ruf-Knöpfe, die bei allen groß eingeblendet werden |
| `count` | Wie oft es diese Karte im Deck gibt |
| `cover` | (optional) Vorschaubild, sonst die Rückseite |
| `tile` | (optional) Eigenes quadratisches Bild für die Kachel in der Spielauswahl, z. B. `"tile": "kachel.png"` (Datei in den Deck-Ordner legen). Ohne Bild steht dort der Spielname. |
| `link` | (optional) Spiel liegt auf einer fremden Website: die Kachel öffnet nur diesen Link in einem neuen Tab (z. B. `decks/codenames/`). Dann braucht die deck.json nur `name`, `link`, `minPlayers`, `maxPlayers`. |

4. Den Ordnernamen in `decks/index.json` eintragen: `["uno", "phase10"]`
5. Website neu veröffentlichen – fertig.

Das Uno-Deck wird von `tools/make_uno.py` erzeugt (`py tools/make_uno.py`).
