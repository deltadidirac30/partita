# Partita

Web app per organizzare le partitelle di calcetto con gli amici: gruppi, conferma del posto, lista d'attesa,
formazioni, turni in porta, risultati e statistiche. Si installa sul telefono come app (PWA), su iPhone e Android.

**Stato**: scaffold iniziale. Lo sviluppo è affidato a Codex seguendo `AGENTS.md` e `PROMPT_CODEX.md`.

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
   (oppure incolla `supabase/migrations/001_schema_iniziale.sql` nel SQL Editor).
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
| `index.html`, `manifest.webmanifest`, `sw.js` | guscio PWA (da completare) |
| `js/config.js` | URL e publishable key di Supabase |
| `supabase/migrations/` | schema del database, migration numerate |
| `tests/` | smoke test dello schema con PGlite |
| `AGENTS.md` | regole per gli agenti che lavorano sul repo |
| `PROMPT_CODEX.md` | brief completo delle funzioni per Codex |
