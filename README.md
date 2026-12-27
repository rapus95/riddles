# Schweizer Rätsel — Kombinatorik-Workbench

Lokale, offline-fähige PWA zum **eigenständigen** Lösen von Schweizer Rätseln — ohne Auto-Solver oder Auto-Kombinatorik, aber mit strukturellen Werkzeugen für Wortlängen-Kombinatorik, Wortkreuze und Live-Konflikterkennung.

- **Repository:** https://github.com/rapus95/riddles
- **GitHub Pages:** https://rapus95.github.io/riddles/

## Arbeitsablauf in 3 Schritten

1. **Grid Setup**
   - Gittergröße (`Zeilen × Spalten`) anpassen, Kanten zwischen zwei Zellen per Klick als Begrenzungsstrich toggeln, Zellmitte anklicken + Buchstabe tippen (`A–Z`, `Backspace`, Pfeiltasten) für rote Fixbuchstaben.
   - Wortlisten für **Waagerecht (H)** und **Senkrecht (V)** einfügen (trennt automatisch an `-`, `–`, `—`, `,`, `;` und Zeilenumbrüchen).
   - Live-Checksummen (`Gitterfelder` vs. `ΣH` vs. `ΣV`), Längen-Histogramme und **Buchstaben-Multiset-Bilanz** gegen Tippfehler.
   - Eingebaute Vorlagen: *Zeitungs-Rätsel #168 (12×14)*, *Mini-Demo (4×4)*, *Leeres Rätsel*.

2. **Constraints**
   - **Kombinatorik-Bubbles:** Längengruppen (`4er · 13`, `5er · 18`, …) per Drag & Drop auf eine neue oder bestehende Bubble ziehen (oder 1-Tap auf aktive Bubble). Slots per Drag oder `‹`/`›` umsortieren, `↻ Rotieren`, `⧉ Duplizieren`, `🗑 Löschen`. Innerhalb jeder Bubble stehen die Wörter je eindeutiger Länge in **separierten Spalten nebeneinander**.
   - **Wortkreuze & Anker-Cluster:** Wörter per Drag & Drop (oder Tap über `⛓`) mit einem gegengerichteten Wort verankern. Bei 1 gemeinsamen Buchstaben sofort verankert, bei mehreren über kompakte 2D-Vorschau auswählbar. Jede Komponente erscheint als echtes 2D-Mini-Kreuzwortgitter.
   - Gemeinsamer **Pattern-Filter** (`?`/`.` Wildcards, `^` Anfang, `$` Ende), Längen- und Status-Filter.

3. **Placement**
   - Bubbles auf Zeilen (`Z1..`) oder Spalten (`S1..`) ziehen — Live-Vorschau zeigt sofort grün (passt) oder **rot** (Konflikt mit Begrenzungslinie, Überlauf oder bereits platziertem Wort).
   - Tap auf eine Zelle öffnet die **Subauswahl** für den aktiven Slot (H und V). Gültige Optionen stehen oben; konflikthafte Optionen (inkl. indirekter Konflikte über verankerte Kreuz-Wörter) bleiben **mitgelistet und rot hinterlegt**.
   - Hover zeigt das Wort samt aller verankerten Kreuze als Live-Ghost im Gitter; 1 Tap platziert den gesamten Cluster. Bereits platzierte Wörter lassen sich im Gitter direkt samt Cluster verschieben.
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
