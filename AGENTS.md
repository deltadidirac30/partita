# AGENTS.md — istruzioni per Codex (e altri agenti)

Partita è una web app (PWA) per organizzare partitelle di calcetto tra gruppi di amici.
Il brief completo delle funzioni è in `PROMPT_CODEX.md`: leggilo prima di iniziare.

## Lingua
- Interfaccia, commenti nel codice, messaggi di commit e README: **italiano**, frasi semplici.
- Nomi di variabili, tabelle e funzioni: inglese (come nello schema SQL).

## Stack (coerente con le altre app di deltadidirac30)
Modello di riferimento: il repo `deltadidirac30/traccia-libri-sito` (stessa auth Supabase, stessa PWA, stesse push).
- **Frontend**: HTML, CSS e JavaScript vanilla, moduli ES (`<script type="module">`), **nessun framework e nessuna build**.
  Ogni schermata è una pagina `.html` o una vista in `js/views/` (come `turno`). Percorsi sempre relativi:
  il sito gira sotto `/partita/` su GitHub Pages.
- **Librerie**: copiate in `vendor/` (supabase-js UMD, Leaflet per la mappa, eventuale parser FIT), con
  `vendor/README.md` che indica pacchetto, versione e licenza. Niente script da CDN: la
  Content-Security-Policy delle pagine permette solo `'self'` + il dominio Supabase (+ i tile della mappa).
- **Backend**: Supabase (Postgres + RLS + Auth email/password + Edge Functions in Deno + pg_cron).
- **Hosting**: GitHub Pages dal ramo `main`, cartella root.

## Regole di sicurezza
- Mai committare segreti. `.env.local` è ignorato da git. La **publishable key** (`sb_publishable_…`) e l'URL
  del progetto sono pubblici e vanno in `js/config.js`; la **service_role** non deve mai comparire nel repo
  né nel codice del browser.
- RLS su ogni tabella nuova. Le operazioni con regole di concorrenza (posti, lista d'attesa, riconferma)
  passano da RPC `SECURITY DEFINER` con `SET search_path = public` e `REVOKE ... FROM PUBLIC, anon`.
- Testo degli utenti sempre sanificato prima di finire nell'HTML (`sanitize()` come in traccia-libri-sito),
  oppure inserito con `textContent`.
- Dopo ogni migration: `get_advisors` (security e performance) dal MCP Supabase o dalla dashboard.

## Database
- Le migration stanno in `supabase/migrations/NNN_descrizione.sql`, numerate. Una volta applicata una
  migration non si riscrive: se ne aggiunge una nuova.
- `001_schema_iniziale.sql` è una **proposta non ancora applicata**: rivedila, correggila se serve, poi applicala.
- Smoke test locale senza toccare Supabase:
  `npm i --no-save @electric-sql/pglite && node tests/schema.smoke.mjs supabase/migrations/001_schema_iniziale.sql`
  Aggiorna il test quando cambi le RPC.
- Progetto Supabase: vedi `README.md` (ref e URL). CLI: `supabase link --project-ref <ref>` poi `supabase db push`.

## Come lavorare
1. Procedi per milestone (elencate in `PROMPT_CODEX.md`), un commit per passo logico.
2. Prova nel browser con `python3 -m http.server 8000` e apri `http://localhost:8000/`
   (su localhost service worker e notifiche funzionano anche senza HTTPS).
3. Controlla mobile first (iPhone e Android, 375 px) e tema scuro.
4. A ogni rilascio aumenta `VERSION` in `sw.js`.
5. Aggiorna `README.md` quando aggiungi pagine, tabelle o passi di configurazione.
