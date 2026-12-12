# Partita

Web app per organizzare le partitelle di calcetto con gli amici: gruppi, conferma del posto, lista d'attesa,
formazioni, turni in porta, risultati e statistiche. Si installa sul telefono come app (PWA), su iPhone e Android.

Lo sviluppo segue le tappe elencate in fondo. Le scelte di prodotto sono in [docs/decisioni.md](docs/decisioni.md).

## Stack

| Livello | Tecnologia |
|---|---|
| Frontend | HTML, CSS, JavaScript vanilla (nessuna build) |
| Backend | Supabase: Postgres + Row Level Security, Auth email e password, Edge Functions |
| Notifiche | Web Push (VAPID) tramite Edge Function `send-push`, come in Traccia Libri |
| Hosting | GitHub Pages |

## Configurazione

Progetto Supabase: **Partita**, ref `zfgckamulyptirxlriqf`, regione eu-west-1, URL `https://zfgckamulyptirxlriqf.supabase.co` (separato da Traccia Libri).


1. Copia `.env.example` in `.env.local` e riempi URL e publishable key del progetto Supabase
   (`.env.local` non va mai su git).
2. Gli stessi due valori vanno in `js/config.js`: sono pubblici per natura, i dati li protegge RLS.
3. Applica lo schema: `supabase link --project-ref <ref>` e poi `supabase db push`
   (tutte le migration in ordine).
4. In Supabase → Authentication → URL Configuration aggiungi l'indirizzo GitHub Pages a *Site URL* e *Redirect URLs*.
5. GitHub → Settings → Pages → *Deploy from a branch* → `main` / root.

## Avvio in locale

```sh
python3 -m http.server 8000
```

Apri `http://localhost:8000/`.

## Installare l'app sul telefono

- **iPhone**: apri il sito in Safari → Condividi → *Aggiungi alla schermata Home*. Le notifiche push funzionano solo dall'app installata (iOS 16.4 o successivo).
- **Android**: apri il sito in Chrome → compare il banner *Installa app*, oppure menu ⋮ → *Aggiungi a schermata Home* / *Installa app*. Le notifiche funzionano anche dal browser, ma dall'app installata è più comodo.

## Struttura

| Percorso | Contenuto |
|---|---|
| `index.html`, `manifest.webmanifest`, `sw.js` | guscio PWA |
| `js/config.js` | URL e publishable key di Supabase |
| `supabase/migrations/` | schema del database, migration numerate |
| `tests/` | smoke test dello schema con PGlite |
| `AGENTS.md` | regole per gli agenti che lavorano sul repo |
| `PROMPT_CODEX.md` | brief completo delle funzioni per Codex |

## Funzioni disponibili

- 1. Accesso, registrazione, recupero, profilo, gruppi e inviti in js/views/account.js. Profili creati dal database.
- 2. Creazione con Leaflet, campi salvati, lista in tempo reale, pagamenti esterni e ritiri (withdrawals).
- 3. Modifica e annullamento, riconferma, storico dei ritiri e notifiche in app. Configurazione Auth in supabase/config.toml.
- 4. Preferenze in preferences e notifiche Web Push. Il job pg_cron controlla ogni cinque minuti le scadenze e i promemoria. La sera parte dalle 18 italiane.

## Configurazione push

Dopo le migration, esegui `supabase functions deploy send-push --use-api`. La configurazione in supabase/config.toml permette la richiesta pubblica della chiave VAPID. Il POST richiede il segreto del database. Se cambi progetto, aggiorna gli URL in js/config.js, nella CSP, nel webhook SQL e nella funzione.
- 5. Campo SVG, moduli, bilanciamento, trascinamento e PNG in js/views/lineup.js. set_lineup salva entrambe le squadre insieme.
- 6. Turni in porta e timer in js/views/keeper.js. La schermata usa l’orario della partita e chiede il blocco dello spegnimento, se supportato.
- 7. Punteggio e marcatori in js/views/score.js. La RPC statistics aggrega presenze, esiti, medie, classifiche, serie e premi per stagione.
- 8. File FIT/GPX letti da js/activity.js. La scheda Corsa permette di regolare centro, dimensioni e orientamento del campo, vedere la heatmap e cancellare i propri dati. Nessuna integrazione Garmin attiva.
