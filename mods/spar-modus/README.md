# Spar-Modus

Ein Mod für Claude Code, das dein Kontingent schont: Einfache Fragen beantwortet
Haiku, richtige Arbeit macht das große Modell, das in der Sitzung eingestellt ist.

- Die Statuszeile zeigt nach jeder Antwort, welches Modell sie gegeben hat.
- Im Feld „Spar-Modus“ schaltest du ihn ein und aus und siehst das letzte Modell.
- `/spar` öffnet das Feld, `/spar an` und `/spar aus` schalten direkt um.

Kurze Nachrichten stuft Haiku vorab mit einer kleinen Anfrage ein. Im Zweifel, bei
Anhängen, Befehlen und ab etwa 90.000 Tokens Verlauf antwortet das große Modell.

## Installieren

Im Terminal:

```
claude plugin install spar-modus --marketplace dorian3d-print/L-D-PrintLab-Studio
```

In der Desktop-App: + neben dem Eingabefeld, Plugins, Add marketplace mit
`dorian3d-print/L-D-PrintLab-Studio`, dann Add plugin.

Das geht, sobald das Mod auf dem Branch `main` liegt.

## Testen

```
claude plugin test mods/spar-modus
```
