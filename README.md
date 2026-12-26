# Spendings

Wieviel gebe ich aus pro Monat. iPhone-Web-App: Apple-Pay-Zahlung → Kurzbefehl → App → Notion.

```
Wallet-Transaktion ─► Kurzbefehl öffnet  …/?amount=…&merchant=…
                       │
                       ▼
               App (GitHub Pages) ──X-App-Key──► Cloudflare Worker ──► Notion (Zahlungen, Händler-Regeln)
```

- `index.html`: App (Übersicht 1W/2W/1M, Monat, Einstellungen). Version 2.6.0, Datenschema v3.
  Vergleich: laufende Kalenderperiode (Woche ab Montag, 2-Wochen-Block ab Montag, Monat ab dem 1.) gegen den Durchschnitt abgeschlossener Perioden.
- `worker/worker.js`: API (`/tx`, `/rules`), Händler-Erkennung via `worker/match.js`.
- `worker/bundle.js`: dieselbe API als eine Datei zum Einfügen im Cloudflare-Dashboard (generiert).

## Einrichtung

1. **GitHub Pages**: Settings → Pages → Branch `main`, Ordner `/`.
2. **Notion**: Integration auf notion.so/profile/integrations anlegen (Typ intern), Token kopieren.
   Seite *Ausgaben* öffnen → ••• → Verbindungen → Integration hinzufügen.
3. **Cloudflare Worker** (`worker/`):
   ```
   npx wrangler deploy
   npx wrangler secret put NOTION_TOKEN   # Notion-Token
   npx wrangler secret put APP_KEY        # frei gewähltes langes Passwort
   ```
   Ohne CLI: Dashboard → Workers → Create → Inhalt von `worker/bundle.js` einfügen,
   Variablen `TX_DS`, `RULES_DS` (aus `wrangler.toml`) und Secrets `NOTION_TOKEN`, `APP_KEY` setzen.
4. **App**: in Safari öffnen → Einstellungen → Worker-Adresse + App-Schlüssel → Speichern.
5. **Kurzbefehl**: Anleitung in der App unter Einstellungen.

## Update auf 2.4.0

Notion-Datenbank *Zahlungen* braucht die Checkbox-Spalte `Gewollt`, erst danach den Worker neu deployen (`cd worker && npx wrangler deploy`).

Secrets nie committen.
