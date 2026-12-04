# MolCraft KI – 3D Organischer Molekül-Konstruktor

Eine interaktive Webanwendung, die organische Moleküle aus IUPAC-Namen, Trivialnamen oder freien Beschreibungen mittels Chemie-KI, VSEPR-3D-Geometrie-Engine und PubChem 3D in Echtzeit als animiertes 3D-Modell konstruiert.

## Features

- **Eingabe & KI-Analyse:** Unterstützt systematische IUPAC-Namen (z. B. `Heptan`, `2,2,4-Trimethylpentan`, `But-2-en`, `Essigsäure`), cyclische/aromatische Systeme (`Benzol`, `Cyclohexan` in Sesselkonformation, `Naphthalin`), bekannte Moleküle über PubChem 3D (`Koffein`, `Aspirin`, `Glucose`) sowie optional natürliche Sprache via **Google Gemini API**.
- **Flüssige 3D-Konstruktionsanimation:** Gestaffelter Aufbau (Schweratome → Bindungen → Wasserstoffatome), sanfte Kamera-Ausrichtung, Auto-Rotation und subtile thermische Bewegung.
- **Darstellungsmodi:** *Kugel-Stab*, *Kalotten* (Van-der-Waals) und *Skelett*.
- **Farbliche Hervorhebung:** Erkennt automatisch vorhandene **Bindungsarten** (Einfach-, Doppel-, Dreifach- & aromatische Bindungen) sowie **funktionelle Gruppen** (`-COOH`, `C=O`, `-OH`, `-NH₂`, `-NO₂`, Halogene, Aromaten, `C=C`, `C≡C`) und hebt diese per Knopfdruck oder einzeln in 3D hervor.
- **Interaktiver Inspector & Export:** Atom-Hover-Tooltip mit Hybridisierung (`sp³`, `sp²`, `sp`), CPK-Elementverteilung, Verlauf und PNG-Screenshot-Export.

## Datenschutz & API-Key

Dieses Repository enthält **keine API-Schlüssel oder sensiblen Daten**.
- Die App funktioniert sofort ohne API-Key über die eingebaute lokale Chemie-KI + PubChem 3D.
- Ein optionaler Google Gemini API-Key kann direkt in der Weboberfläche unter **„KI-Key“** eingegeben werden und wird ausschließlich lokal im `localStorage` deines Browsers gespeichert.

## Lokal starten

Da die Anwendung ES-Module (`<script type="module">`) verwendet, muss sie über einen lokalen HTTP-Server (nicht direkt über `file://`) geöffnet werden:

```bash
# Variante 1: Mit Node.js / npx
npx serve .

# Variante 2: Mit Python
python -m http.server 4173

# Variante 3: VS Code "Live Server" Extension
```

Danach im Browser `http://localhost:4173` (bzw. den angezeigten Port) öffnen.

## Lizenz

MIT License – siehe [LICENSE](./LICENSE).
