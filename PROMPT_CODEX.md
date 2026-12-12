# Prompt per Codex — app "Partita"

> Copia tutto il testo sotto la riga in Codex (da terminale, nella cartella del repo:
> `cd ~/Documents/app/partita && codex`). Codex legge anche `AGENTS.md` da solo.

---

Sei nel repo `partita` (cartella `~/Documents/app/partita`). Devi sviluppare una web app installabile (PWA)
per organizzare partitelle di calcetto tra gruppi di amici. Leggi prima `AGENTS.md` (stack, regole di
sicurezza, convenzioni) e `supabase/migrations/001_schema_iniziale.sql` (schema proposto, non ancora applicato).
Prendi come modello di stile e struttura il repo `deltadidirac30/traccia-libri-sito` (clonalo in una cartella
temporanea con `gh repo clone deltadidirac30/traccia-libri-sito /tmp/traccia-libri` per leggerlo: soprattutto
`supabaseClient.js`, `pwa.js`, `sw.js`, `script_login.js`, `supabase/migrations/006_notifications.sql` e
`supabase/functions/send-push/index.ts`). Riusa quegli schemi, adattandoli.

Interfaccia in italiano, mobile first, tema chiaro e scuro, niente framework né build, librerie in `vendor/`.

## Obiettivo e utenti
Un gruppo di amici (10–30 persone) organizza partite settimanali. Una persona crea la partita, gli altri
confermano dal telefono, l'app gestisce posti, lista d'attesa, avvisi, formazioni e statistiche.

## Funzioni

### 1. Account e gruppi
- Registrazione e accesso con **email e password** (Supabase Auth), come in Traccia Libri: nickname alla
  registrazione, password dimenticata con link via email, pagina profilo (nickname, avatar, ruolo preferito,
  numero di maglia, cambio email/password, logout).
- Il progetto Supabase di Partita è separato da quello di Traccia Libri: gli account non sono condivisi.
- Profilo creato da un trigger su `auth.users` (nickname dai metadata del signup).
- Gruppi di amici: crea gruppo (diventi admin), invita con **codice o link** (`…/?invito=CODICE`, che dopo il
  login chiama `join_group`), lista membri, l'admin può rimuovere membri, promuovere altri admin, rigenerare il
  codice; ognuno può uscire. Una persona può stare in più gruppi; nella home scegli il gruppo attivo.

### 2. Creazione della partita
Campi:
- **Formato**: calcio a 5, 6, 7, 8 o 11 (giocatori per squadra; posti totali = formato × 2).
- **Data e ora** di inizio, **durata** (default 60 min).
- **Campo su mappa**: Leaflet + tile OpenStreetMap (con attribuzione), ricerca indirizzo con Nominatim
  (rispettane la policy: massimo 1 richiesta al secondo, ricerca solo all'invio, niente autocomplete) oppure
  tocco sulla mappa per mettere lo spillo. I campi usati restano salvati nel gruppo (`fields`) e si
  riscelgono da una lista. Nella scheda partita: mappa piccola + pulsante "Apri in Mappe" (link Google Maps /
  Apple Maps con le coordinate).
- **Quota a testa** (euro) e **link di pagamento esterno** facoltativo (Satispay, PayPal.me, Revolut…, solo
  `https://`). L'app non gestisce soldi: mostra il pulsante "Paga la quota" e una spunta "ho pagato" che
  l'organizzatore può verificare.
- **Colori maglia** delle due squadre (selettore colore con qualche preset: bianco, nero, rosso, blu, giallo,
  verde, pettorine arancioni).
- Note libere.
Alla creazione tutti i membri del gruppo ricevono una notifica.

### 3. Conferma del posto (niente "forse")
- Due soli pulsanti: **Ci sono** / **Non ci sono**. Non esiste "forse".
- Contatore grande "7/10 posti" e lista dei confermati con avatar.
- **L'ultimo posto va a uno solo**: la conferma passa dalla RPC `join_match`, che blocca la riga della
  partita (`FOR UPDATE`); se due persone premono insieme, una entra e l'altra finisce in lista d'attesa.
  L'interfaccia deve mostrare il risultato vero restituito dalla RPC, mai dedurlo dal client.
- Aggiornamento in tempo reale della lista con Supabase Realtime (canale sulla partita).
- Iscrizioni chiuse all'orario di inizio.

### 4. Lista d'attesa e posto libero
- Se i posti sono finiti, "Ci sono" mette in **lista d'attesa** con la posizione ("sei 2° in lista").
- Quando un confermato si toglie, **il primo in lista viene promosso in automatico** e riceve una notifica
  "Si è liberato un posto: sei dentro" (già implementato in `leave_match`). Aggiungi una regola: se mancano
  meno di 3 ore all'inizio, invece della promozione automatica si avvisano **tutti** quelli in lista e il
  primo che conferma prende il posto (stessa RPC atomica). Rendi la soglia una costante facile da cambiare.
- "Si libera un posto? Lo sanno tutti": se dopo un ritiro non c'è nessuno in lista d'attesa, avvisa tutti i
  membri del gruppo non iscritti ("Si è liberato un posto per giovedì, 9/10").
- "Siete al completo? Si gioca": quando i confermati arrivano a `capacity`, notifica a tutti gli iscritti
  ("Siete 10/10, si gioca!"), una volta sola per partita (di nuovo solo se si scende e si torna al completo).
- Le notifiche della partita arrivano anche se il gruppo WhatsApp è silenziato: sono push dell'app, con
  impostazioni per tipo nel profilo, ma promemoria e modifiche della partita sono attivi di default.
- L'organizzatore vede chi si è tolto e quando (per i ritiri dell'ultimo minuto nelle statistiche divertenti).

### 5. Modifiche di orario o campo
- L'organizzatore (o un admin) può cambiare data/ora o campo. Il trigger aumenta `revision`, mette tutti i
  confermati in `needs_reconfirm` e crea le notifiche "La partita è cambiata: ora è giovedì alle 21:00 al
  Campo X, riconfermi?" con vecchio e nuovo valore.
- Chi deve riconfermare vede un banner con **Confermo** / **Non posso più**. Il posto resta suo fino a una
  scadenza (default: 12 ore dopo la modifica, oppure 2 ore prima dell'inizio se arriva prima); scaduta,
  il posto passa alla lista d'attesa. Implementa la scadenza con pg_cron (job ogni 5 minuti).
- Annullamento della partita con notifica a tutti gli iscritti.

### 6. Promemoria
- Promemoria automatico **il giorno prima** (sera) e **2 ore prima**: "Domani alle 21:00, Campo X —
  maglia BIANCA", con colore della maglia della squadra del giocatore se le squadre sono già fatte,
  altrimenti entrambi i colori. Include il link alla scheda e, se non ha pagato, il link di pagamento.
- Job pg_cron che crea le notifiche `reminder` (una sola volta per partita e tipo di promemoria).
- Ognuno può spegnere i promemoria nel profilo.

### 7. Notifiche push (PWA)
- Campanella in app con le notifiche (tabella `notifications`) + **Web Push** su telefono e desktop.
- Copia il sistema di Traccia Libri: tabella `push_subscriptions`, RPC `save_push_subscription`, tabella privata
  `push_config` con chiavi VAPID generate al primo avvio dalla Edge Function `send-push`, trigger su
  `notifications` che chiama la funzione con `pg_net` e un segreto condiviso. Soggetto VAPID: l'URL
  `https://` del sito.
- Testi delle notifiche brevi e in italiano, con `tag` per non accumulare doppioni e clic che apre la
  scheda della partita.
- Nel profilo: "Attiva le notifiche su questo dispositivo", con spiegazione per iPhone (funzionano solo
  dall'app aggiunta alla Home, iOS 16.4+) e per permesso negato.

### 8. Formazione e campo disegnato
- Divisione in squadre A e B: manuale (trascina i giocatori) oppure **automatica bilanciata** (casuale ma
  equilibrata per ruolo preferito e, quando ci sono dati, per rendimento medio).
- **Modulo** per squadra, con preset in base al formato (es. a 5: 1-2-1, 2-1-1, 2-2; a 7: 3-2-1, 2-3-1;
  a 11: 4-4-2, 4-3-3, 3-5-2). Il portiere è sempre incluso.
- **Campo disegnato** in SVG (verticale su telefono): miniature dei giocatori (avatar o iniziali su
  cerchio del colore della maglia), nome sotto, ruolo (POR, DIF, CEN, ATT). Le posizioni vengono dal
  modulo e si possono spostare trascinando; si salvano in `match_players.pitch_x/pitch_y/pitch_role`
  tramite una RPC `set_lineup` (solo organizzatore/admin).
- Pulsante "Condividi formazione": genera un'immagine PNG del campo (canvas) da mandare nel gruppo WhatsApp
  (Web Share API, con download come fallback).
- Notifica "Squadre pronte: giochi con i BIANCHI".

### 9. Turni in porta casuali
- Nel calcetto spesso si gira in porta. Generatore che crea, per ogni squadra, l'**ordine casuale dei
  portieri** con cambio ogni `gk_rotation_min` minuti (default **5**): tabella con orari (21:00–21:05
  Marco, 21:05–21:10 Luca…). Chi ha ruolo preferito "portiere" può essere escluso dalla rotazione e fare
  il portiere fisso (opzione).
- Rotazione equa: nessuno fa un secondo turno finché tutti non ne hanno fatto uno; mescolamento
  Fisher-Yates con `crypto.getRandomValues`. Pulsante "Rigenera".
- Durante la partita: schermata "In campo" con timer, portiere attuale e prossimo, vibrazione/suono al
  cambio (Wake Lock per tenere acceso lo schermo).

### 10. Risultato e statistiche
- A fine partita: punteggio, **gol** con marcatore e **assist** (e autogol), inseriti dai partecipanti.
- Statistiche per gruppo e per stagione:
  - squadra: storico risultati, serie di vittorie;
  - giocatore: presenze, **vittorie/pareggi/sconfitte** e percentuale, **gol, assist**, media gol a
    partita, presenze in porta;
  - classifiche (marcatori, assist, % vittorie con minimo di presenze).
- **Statistiche divertenti** (con badge): "Re dei ritiri dell'ultimo minuto", "Fedelissimo" (presenze di
  fila), "Talismano" (% vittorie più alta), "Coppia d'oro" (assist-gol più frequente), "Bomber della
  serata", "Muro" (meno gol subiti quando è in porta), "Ritardatario della quota" (pagamenti non segnati),
  "Uomo ovunque" (più km, se ci sono i dati dell'orologio). Inventane altri, leggeri e mai offensivi.
- Calcoli in viste SQL o RPC, non scaricando tutto nel browser.

### 11. Orologio: Garmin (facoltativo)
Fattibilità verificata a dicembre 2026:
- Il **Garmin Connect Developer Program** (Activity API, per app di terzi) ha le nuove richieste di accesso
  **sospese** e comunque richiede un'azienda approvata: non è una strada per questa app.
- Garmin offre un **accesso personale** (token personale dalle impostazioni di Garmin Connect, solo
  lettura dei propri dati, attività in JSON e FIT). Funziona per una persona, ma ogni amico dovrebbe
  incollare il proprio token e l'app dovrebbe custodirlo lato server: rimandalo a una fase successiva e
  solo se il token si può limitare e revocare.
- Strava API: le app nuove partono con capacità di **1 atleta** finché Strava non le approva; utile solo
  per uso personale.

Quindi implementa come **soluzione principale il caricamento di file FIT o GPX** (esportati dall'app Garmin
Connect, da Strava, da Coros, Polar, Apple Salute tramite app terze):
- parsing **nel browser** (FIT: libreria `fit-file-parser` o `@garmin/fitsdk` copiata in `vendor/`; GPX: DOMParser);
- ritaglia la traccia sull'orario della partita, calcola **km percorsi, durata, velocità massima, numero di
  scatti** (tratti sopra 18 km/h per almeno 3 s), FC media se presente;
- **heatmap** sul campo disegnato: l'utente allinea il rettangolo del campo sulla mappa (o si usano le
  coordinate del campo + orientamento), i punti GPS vengono proiettati in coordinate 0..1 del campo,
  sottocampionati, e salvati in `match_activities.heat_points`. **Non salvare mai la traccia GPS grezza**
  (privacy: rivela dove si abita); il file resta sul telefono;
- heatmap disegnata su canvas sopra il campo, per giocatore e combinata per squadra;
- i km entrano nelle statistiche (totale, media, "Uomo ovunque").
Lascia nel codice un punto di estensione (`js/integrations/garmin.js` con un'interfaccia vuota documentata)
per l'eventuale accesso personale Garmin in futuro.

### 12. PWA installabile (iPhone e Android)
- `manifest.webmanifest` completo (già abbozzato): nome, icone 192/512 + maskable, `display: standalone`,
  colori. Disegna un'icona semplice (pallone o campo stilizzato) e genera i PNG.
- `sw.js`: precache del guscio dell'app, rete-poi-cache per i dati, pagina offline, gestione `push` e
  `notificationclick`, aggiornamento con avviso "Nuova versione disponibile — Aggiorna".
- **Android (Chrome)**: con manifest valido, HTTPS e service worker con handler `fetch`, Chrome mostra il
  prompt di installazione. Intercetta `beforeinstallprompt` e mostra un pulsante "Installa l'app" nel
  profilo e un banner discreto la prima volta (come `pwa.js` di Traccia Libri). Le push funzionano anche
  senza installarla.
- **iPhone (Safari)**: nessun prompt automatico. Mostra una guida "Condividi → Aggiungi alla schermata Home"
  quando l'app non è in standalone. Push solo dall'app installata.
- Meta tag `apple-mobile-web-app-*`, `theme-color`, `viewport-fit=cover` e safe area.

## Design
- Sportivo ma pulito: sfondo verde scuro/antracite in tema scuro, accento verde campo o giallo
  pettorina, numeri grandi (contatore posti, punteggio). Font self-hosted (OFL) in `fonts/`.
- Navigazione a schede in basso: **Partite** (prossima in evidenza + elenco), **Gruppo**, **Statistiche**,
  **Profilo**. Scheda partita con sezioni: Iscritti, Squadre, Porta, Risultato, Corsa (heatmap).
- Accessibile: contrasto AA, pulsanti grandi (44 px), `prefers-reduced-motion`.

## Supabase
- Progetto dedicato a Partita (ref e URL in `README.md` e `.env.local`; non usare il progetto di Traccia Libri).
- Rivedi e applica `001_schema_iniziale.sql`, poi aggiungi migration numerate per: trigger profilo,
  `set_lineup`, `generate_goalkeeper_turns`, notifiche e push, job pg_cron (promemoria, scadenza
  riconferme), viste statistiche, eventuali correzioni.
- Edge Function `send-push` copiata e adattata da Traccia Libri (`SITE_URL` di Partita).
- Dopo ogni migration esegui gli advisor di sicurezza e performance e correggi gli avvisi.
- Mantieni aggiornato `tests/schema.smoke.mjs` (PGlite) con i casi delle RPC: ultimo posto conteso,
  promozione dalla lista d'attesa, riconferma dopo modifica, permessi negati a chi non è nel gruppo.

## Milestone (un commit, o più, per ognuna)
1. Guscio PWA, design system, login/registrazione/profilo, gruppi e inviti.
2. Partite: creazione con mappa, conferma, lista d'attesa, realtime.
3. Modifiche con riconferma, annullamento, notifiche in app.
4. Web Push + promemoria (pg_cron) + guida installazione iPhone/Android.
5. Squadre, modulo, campo disegnato, condivisione immagine.
6. Turni in porta e schermata "In campo".
7. Risultati, gol/assist, statistiche e badge.
8. Caricamento FIT/GPX, km e heatmap.
9. Rifinitura: offline, accessibilità, test end-to-end con Playwright su 375 px, README aggiornato.

Alla fine di ogni milestone: prova in locale (`python3 -m http.server 8000`), aggiorna `README.md`,
aumenta `VERSION` in `sw.js`, fai commit e push su `main`. Se una scelta cambia il comportamento per gli
utenti e non è decisa qui, scegli l'opzione più semplice, scrivila in `docs/decisioni.md` e vai avanti.
