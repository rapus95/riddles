# Schweizer Rätsel — Kombinatorik-Workbench

Lokale, offline-fähige PWA zum **eigenständigen** Lösen von Schweizer Rätseln — ohne Auto-Solver oder Auto-Kombinatorik, aber mit strukturellen Werkzeugen für Wortlängen-Kombinatorik, Wortkreuze und Live-Konflikterkennung.

- **Repository:** https://github.com/rapus95/riddles
- **GitHub Pages:** https://rapus95.github.io/riddles/

## Arbeitsablauf in 4 Schritten

1. **Setup**
   - Gittergröße (`Zeilen × Spalten`) anpassen, Kanten zwischen zwei Zellen per Klick als Begrenzungsstrich toggeln, Zellmitte anklicken + Buchstabe tippen (`A–Z`, `Backspace`, Pfeiltasten) für rote Fixbuchstaben.
   - Wortlisten für **Horizontal (H)** und **Vertikal (V)** einfügen (trennt automatisch an `-`, `–`, `—`, `,`, `;` und Zeilenumbrüchen).
   - Live-Checksummen (`Gitterfelder` vs. `ΣH` vs. `ΣV`), Längen-Histogramme und **Buchstaben-Multiset-Bilanz** gegen Tippfehler.
   - Eingebaute Vorlagen: *Zeitungs-Rätsel #168 (12×14)*, *Mini-Demo (4×4)*, *Leeres Rätsel*.

2. **Bubbles**
   - **Kombinatorik-Bubbles:** Längengruppen (`4er · 13`, `5er · 18`, …) per Drag & Drop zusammenziehen (Primary+Primary, Primary+Composed, Composed+Composed). Richtungs-Mismatch (`H`↔`V`) leuchtet **rot**. Jede Bubble zeigt automatisch **`max N×`** inkl. Engpass-Länge.
   - **Kombinatorik-Matrix:** Alle Bubbles als Zeilen, Wortlängen als Spalten, Stepper + Direkteingabe pro Bubble, Summen-/Soll-/Rest-Zeilen sowie parallele **Optionen (A, B, …)** mit Invarianten-Vergleich.

3. **Kreuze**
   - Eigener Schritt für Wortkreuze & Anker-Cluster mit **Zeichen- und Längen-Toggles** (nicht passende Wörter abgedunkelt, getoggelte Zeichen hervorgehoben) und **`Vertikal stapeln`-Toggle**.
   - Drag Wort→Wort, Wort→Cluster oder Cluster→Cluster öffnet den **2D-Ausrichtungs-Dialog**.

4. **Placement**
   - Globaler **Claim-Modus (`Fact` / `Vermutung` / `Backtrack`)** und **`Branch` / `Restore`-Snapshot** in der Kopfzeile.
   - **Zeichenstelle-Buttons (`Auto`, `1`, `2`, `3`, …)** pro Richtung: Konflikte gegen Fact/Setup abgedunkelt, gegen Vermutung leicht rot.
   - Tap auf ein bereits platziertes Wort entfernt es direkt; **`⛓ Cluster koppeln`** verankert sich schneidende H+V-Wörter in ihrer aktuellen Konfiguration.
   - Drag & Drop im Gitter und aus dem Wörter-Tray greift exakt am berührten Buchstaben.
   - **Siegcheck:** Prüft fortlaufend, ob alle H- und V-Wörter konfliktfrei und vollständig eingetragen sind.

## Tastaturkürzel

- `Strg+Z` / `Strg+Y` (`Strg+Umschalt+Z`): Undo / Redo
- `Esc`: Link-Modus / Kreuzungspunkt-Picker schließen
- In Phase 1 (bei selektierter Zelle): `A–Z`, `Ä/Ö/Ü/ß`, `Backspace`/`Delete`, Pfeiltasten

## Entwicklung

```bash
npm ci
npm run dev
npm run typecheck
npm test
npm run build
```

Alle Daten bleiben lokal im Browser (`localStorage`) und lassen sich jederzeit als JSON exportieren und importieren.
