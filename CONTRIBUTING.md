# Mitmachen / Contributing

Danke für dein Interesse! Fehlerberichte, Ideen und Pull Requests sind willkommen. / Bug reports, ideas and pull requests are welcome.

## Issues
Nutze die Vorlagen. Bei falschen Datenpunkten bitte Release, Rahmenwerk, Bogen und Zelle angeben (oder den Link zur Seite).
Prüfe im Zweifel zuerst, ob die Abweichung schon in der EBA-Datenbank selbst steckt.

## Entwicklung
```bash
sudo apt-get install mdbtools
pip install -r requirements.txt
python pipeline/ci_build.py          # lädt die DPM-Datenbank, schreibt web/public/data
cd web && npm install && npm run dev
```
Vor einem Pull Request:
```bash
python -m unittest discover -s tests
cd web && npm run build              # inkl. Typecheck
```
Die CI prüft beides bei jedem Pull Request.

## Leitlinien
* Kleine, fokussierte Pull Requests; ein Thema pro PR.
* Neue Pipeline-Logik bekommt einen Test in `tests/`.
* Texte der Oberfläche gibt es auf Deutsch **und** Englisch (`web/src/i18n.ts`).
* Architektur und Schema-Hintergründe: [docs/ARCHITEKTUR.md](docs/ARCHITEKTUR.md).
* Neue EBA-Releases oder Rahmenwerke: siehe README, Abschnitt „Neues Release oder weitere Bögen“.

Mit deinem Beitrag stimmst du zu, dass er unter der [MIT-Lizenz](LICENSE) steht. Es gilt der [Verhaltenskodex](CODE_OF_CONDUCT.md).
