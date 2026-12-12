# Partita

[Apri Partita](https://deltadidirac30.github.io/partita/) per organizzare il calcetto con gli amici. Crea un account, conferma l’email e scegli **Crea gruppo** oppure inserisci il codice ricevuto. Dal gruppo puoi copiare il link di invito. Ogni gruppo ha i propri campi, le proprie partite e le classifiche.

## Sul telefono

- Su iPhone apri Safari, tocca **Condividi** e scegli **Aggiungi alla schermata Home**. Le push richiedono l’app avviata dalla Home e iOS 16.4 o successivo.
- Su Android usa **Installa l’app** nel profilo o il menu di Chrome. Le notifiche funzionano anche dal browser.
- Scegli gli avvisi nel profilo. Se hai negato il permesso, riattivalo nelle impostazioni del sito o dell’app.
- Senza rete puoi rileggere il calendario già aperto nella scheda corrente. Riconnettiti per confermare un posto. Quando appare l’avviso di aggiornamento, tocca **Aggiorna**.

## Chi può modificare la partita

Chi crea il gruppo ne è il **titolare**. Per nominare un admin vai in **Gruppo → Gestisci** accanto al membro scelto e tocca **Nomina admin**. Dallo stesso menu puoi revocarlo. Solo il titolare può assegnare e revocare il ruolo. Se lascia il gruppo, la titolarità passa all’admin presente da più tempo o, in mancanza di altri admin, al membro più anziano del gruppo.

Ogni membro può creare una partita. Solo chi l’ha creata e gli admin del gruppo possono modificarla, annullarla, gestire gli esterni e le quote, salvare le squadre, sorteggiare i turni e inserire il risultato. Il database controlla i permessi a ogni modifica. Tutti possono consultare il riepilogo e gestire la propria presenza, la propria quota e la propria corsa.

## Organizzare una partita

- **Riepilogo** mostra posti, esterni, attesa, riconferme, incassi e stato della partita. Tocca una persona per segnare o verificare la quota. Il sollecito arriva solo agli iscritti con account che devono ancora pagare e che accettano questi avvisi. La spunta del campo registra la prenotazione effettuata dall’organizzatore.
- **Aggiungi esterno** permette di scegliere un nome già usato nel gruppo o di inserirne uno nuovo con una nota. Chi invita incassa la quota e gestisce le riconferme da **Giocatori**. Gli esterni partecipano a squadre, turni, gol e assist, hanno una classifica separata e non ricevono notifiche. Un admin può trasferire lo storico da **Gruppo → Collega un esterno**. Il collegamento è definitivo e richiede di risolvere eventuali doppie iscrizioni attive.
- **Copia per WhatsApp** prepara il testo con orario, campo, posti, quote e link. L’icona in alto apre la condivisione di sistema quando disponibile.
- **Squadre** divide i giocatori in Chiari e Scuri. Salva la formazione prima di usare **Porta → Sorteggia ordine**. Tocca **Ogni 5 min** per scegliere 3, 4, 5, 6 o 10 minuti. La schermata mostra il turno corrente e il conto alla rovescia. Un nuovo salvataggio delle squadre azzera i turni.

## Funzioni

1. Accesso, registrazione, recupero, profilo, gruppi e inviti in `js/views/account.js`. Il database crea il profilo e assegna il ruolo di admin a chi apre il gruppo.
2. Partite con Leaflet, campi salvati, lista in tempo reale, quota e ritiri. Riepilogo e gestione degli esterni in `js/views/overview.js` e `js/views/guests.js`. I pagamenti avvengono sul sito esterno scelto dall’organizzatore. La spunta registra la dichiarazione del giocatore.
3. Modifica e annullamento, riconferma, storico dei ritiri e campanella. Il posto è assegnato dalle RPC con blocco della partita.
4. Promemoria e notifiche Web Push. Due job pg_cron controllano ogni cinque minuti le scadenze e i promemoria.
5. Campo SVG, moduli, bilanciamento, trascinamento e PNG in `js/views/lineup.js`. La RPC `set_lineup` salva insieme le due squadre.
6. Turni in porta e timer in `js/views/keeper.js`. Lo schermo resta attivo se il dispositivo lo consente.
7. Risultato e marcatori in `js/views/score.js`. La RPC `statistics` aggrega presenze, esiti, medie, classifiche, serie e premi per stagione.
8. FIT e GPX letti sul dispositivo da `js/activity.js`. Regola centro, dimensioni e orientamento del campo prima di salvare la corsa. Il gruppo vede il riepilogo, compresa la frequenza cardiaca media se presente, e la mappa di calore. Puoi eliminare la tua attività. Nessun collegamento diretto a Garmin.
9. Interfaccia chiara e scura con Geist e Lucide locali, aree sicure, calendario offline e barra di navigazione fissa. Le [decisioni di prodotto](docs/decisioni.md) spiegano le regole e i limiti.

## Avvio locale

HTML, CSS e JavaScript a moduli ES. Le librerie e le licenze sono in [vendor](vendor/README.md) e in `fonts/`. Nessuna build. Dalla radice del progetto esegui il comando seguente.

```sh
python3 -m http.server 8000 --bind localhost
```

Apri [localhost](http://localhost:8000/). La configurazione predefinita usa il database online di Partita. Per fare prove con dati fittizi usa un gruppo di test. Non esporre il server di sviluppo sulla rete.

## Pubblicazione e configurazione

Il progetto Supabase Partita è in eu-west-1. Il suo identificatore è `zfgckamulyptirxlriqf` e l’URL è `https://zfgckamulyptirxlriqf.supabase.co`.

1. In `js/config.js` vanno solo URL pubblico, publishable key e indirizzo di pubblicazione. Per gli strumenti locali puoi usare `.env.local`, ignorato da Git. Nessun segreto va nel browser.
2. Con la CLI autenticata esegui `supabase link --project-ref zfgckamulyptirxlriqf` e `supabase db push`. Applica una migration per volta e controlla ogni volta con `supabase db advisors --linked --type all`. Conserva intatte quelle già applicate.
3. Configura Auth per l’email con conferma e i reindirizzamenti indicati in `supabase/config.toml`. Verifica il confronto prima di applicare `supabase config push`.
4. Esegui `supabase functions deploy send-push --use-api`. La richiesta GET con parametro `vapid` crea le chiavi al primo avvio. Il POST richiede il segreto del webhook generato dal database. Il trigger invia solo l’identificatore della notifica con pg_net.
5. In GitHub Pages seleziona il ramo `main` e la radice. Aumenta `VERSION` in `sw.js` a ogni rilascio e tieni aggiornato l’elenco dei file da conservare offline. Se cambi progetto, adegua anche la CSP, il webhook con una nuova migration e il dominio nella funzione push.

## Database

Le migration numerate in `supabase/migrations/` abilitano RLS su ogni tabella. Le funzioni con privilegi elevati risiedono nello schema privato. PostgREST espone funzioni di accesso con i permessi del chiamante.

| Area | Tabelle |
|---|---|
| Gruppi | profiles, groups, group_members, guests |
| Partite | fields, matches, match_players, withdrawals |
| Gioco | match_lineups, goalkeeper_turns, match_events, match_activities |
| Avvisi | preferences, notifications, push_subscriptions, push_config |
| Limite di ricerca condiviso | private.search_limit |

Le migration 011–015 introducono il sorteggio, i promemoria Chiari e Scuri, la prenotazione del campo, gli esterni e la gestione degli admin. Ogni iscrizione ha un identificatore stabile `match_players.id` e fa riferimento a un account oppure a un esterno. Turni, marcatori e assist fanno riferimento all’iscrizione. Le vecchie colonne per i colori restano solo per compatibilità.

## Test locali

Con Node.js recente installa le dipendenze dei test. Lascia attivo il server per Playwright.

```sh
npm install --no-save @electric-sql/pglite@0.6.3 playwright@1.66.0 @supabase/supabase-js
npx playwright install chromium webkit
node tests/schema.smoke.mjs
node tests/activity.mjs
node tests/mobile.mjs
node tests/visual.mjs
```

Lo smoke test esegue tutte le migration in memoria saltando soltanto i blocchi riservati all’infrastruttura Supabase. Il test FIT genera una traccia sintetica e controlla ritaglio, scatti e coordinate. Il test mobile usa 375 px in chiaro e scuro e prova anche il ricaricamento senza rete. Il test visivo produce 20 screenshot a 375 × 812 px con densità 2 in `tests/shots/v2/`, con dati sintetici e orario fisso. Confrontali con `docs/design/riferimento.png`.

`tests/e2e.mjs` esporta `test([owner, friend], finish)` per prove di integrazione. Richiede due account temporanei confermati senza gruppi, ciascuno con email, password e client Supabase autenticato nella proprietà db. La callback di test `finish(id)` può spostare nel passato la sola partita creata e restituire l’ora iniziale ISO per provare risultato e GPX. Il chiamante gestisce la pulizia delle fixture. Con `WEBKIT=1` usa WebKit. Le tessere della mappa sono simulate per non inviare richieste ai servizi cartografici durante i test.

Per ripetere l’intero test sul progetto collegato usa `tests/live.mjs` con `@supabase/supabase-js` installato in Node e la CLI autenticata. Fornisci `PARTITA_TEST_KEY` solo all’ambiente del processo, tramite il gestore dei segreti. Il comando `node tests/live.mjs` crea due utenti temporanei per la prova nel browser. Con `node tests/live.mjs --concorrenza` ne crea undici per la contesa dell’ultimo posto. Con `node tests/live.mjs --tempi` misura in Chromium il tempo fino alla comparsa dei controlli e le richieste al database durante la navigazione. Puoi scegliere il sito con `APP_URL`. Tutte le prove rimuovono gruppi e account temporanei alla fine. Evita di interromperle durante la pulizia.
