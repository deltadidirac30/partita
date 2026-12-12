# Prompt per Codex — modifiche dopo la prima prova

> Da terminale: `cd ~/Documents/app/partita && codex`, poi incolla tutto il testo sotto la riga.

---

L'app funziona e piace com'è come struttura, in particolare il campo disegnato con i giocatori sopra.
Dopo la prima prova servono **quattro modifiche funzionali** e una **rifinitura dello stile**. Leggi
`AGENTS.md`, poi `DESIGN.md` e apri `docs/design/riferimento.html` nel browser (screenshot in
`docs/design/riferimento.png`). Lavora nell'ordine qui sotto, con un commit per punto, e scrivi in
`docs/decisioni.md` ogni scelta che prendi da solo.

## 1. Sorteggio dell'ordine dei portieri (oggi non si trova)
Il generatore esiste in `js/views/keeper.js` ma è nascosto: compare solo all'organizzatore, solo nella
tab "Porta", solo dopo aver salvato le squadre, ed è un modulo "Minuti per turno / Rigenera" che non
sembra un sorteggio. Rendilo evidente:
- Nella tab **Porta** (e come riga nel Riepilogo: "Turni in porta: da sorteggiare / sorteggiati") un
  pulsante principale **Sorteggia ordine** con icona dado, e accanto il selettore segmentato della
  durata del turno (3 / 4 / 5 / 6 / 10 min, default 5).
- Se le squadre non sono ancora fatte, il pulsante c'è lo stesso e spiega in una riga cosa manca, con
  link alla tab Squadre.
- Il sorteggio lo può fare l'organizzatore o un admin; tutti gli altri vedono il risultato.
- Regole: ordine casuale per squadra (Fisher-Yates con `crypto.getRandomValues`), nessuno ripete
  prima che tutti abbiano fatto un turno, l'opzione "portiere fisso" resta.
  Gli **esterni** (punto 4) partecipano alla rotazione come gli altri.
- Dopo il sorteggio: tabella Orario · Chiari · Scuri, turno attuale evidenziato, blocco "In porta
  adesso" con conto alla rovescia (la schermata "In campo" di oggi diventa questo blocco).
- Animazione breve dei nomi che scorrono prima di fermarsi (600 ms, disattivata con reduced motion).
- Notifica ai giocatori: "Turni in porta sorteggiati: tocca a te alle 21:10".

## 2. Maglie: solo Chiari e Scuri
Basta colori delle maglie. Le due squadre si chiamano sempre **Chiari** (A) e **Scuri** (B).
- Nuova migration: togli dal modulo di creazione il selettore dei colori; le colonne
  `shirt_color_a/b` possono restare per compatibilità ma non si usano più (oppure rimuovile con una
  migration pulita aggiornando `private.color_name`, promemoria e statistiche).
- Promemoria: "Domani alle 21:00, Tor di Quinto — maglia **chiara**" (o "scura"); se le squadre non
  sono ancora fatte: "porta una maglia chiara e una scura".
- Campo, turni, risultato, statistiche, condivisione formazione: usa "Chiari" / "Scuri" e i colori
  definiti in `DESIGN.md`.

## 3. Riepilogo per l'organizzazione
Nuova tab **Riepilogo**, la prima della scheda partita (prima di Giocatori). Deve rispondere a colpo
d'occhio a "come siamo messi?":
- **Quanti siamo**: presenti/posti (es. 9/10), di cui esterni, in lista d'attesa, da riconfermare,
  posti ancora liberi.
- **Pagamenti**: chi ha pagato / chi no (con importo), totale incassato su totale previsto
  (quota × presenti), link di pagamento. L'organizzatore può segnare "pagato" per chiunque, esterni
  compresi (oggi ognuno segna solo sé stesso e l'organizzatore verifica: tieni la verifica).
- **Stato organizzativo** come piccola checklist: campo prenotato (nuova spunta sulla partita, la
  gestisce l'organizzatore), squadre fatte, portieri sorteggiati, risultato inserito.
- Pulsanti: **Aggiungi esterno**, **Copia per WhatsApp** (testo pronto: "Giovedì 18/12 ore 21:00 —
  Tor di Quinto campo 3 — siamo 9/10, manca 1 — quota 8 € (pagato 6/9): <link>"; Web Share API con
  copia negli appunti come alternativa), **Sollecita chi non ha pagato** (notifica solo a loro).
- Visibile a tutti; le azioni solo a organizzatore e admin.
- Nella home, sotto la prossima partita, una riga compatta: "9/10 · 6 pagati · campo prenotato".

## 4. Giocatori esterni
Spesso non si arriva a 10 e si chiamano esterni che non hanno l'app.
- Modello dati (nuova migration): una tabella `guests` per gruppo (nome, nota facoltativa, chi l'ha
  aggiunto), riusabile nelle partite successive ("Gianni del calcetto del martedì"). Le iscrizioni
  devono poter riferirsi a un utente **oppure** a un esterno: passa `match_players` a una chiave
  propria (`id uuid`) con `user_id` o `guest_id` (vincolo: esattamente uno dei due), e aggiorna
  RPC, viste, trigger, RLS e statistiche che oggi usano `(match_id, user_id)`. Stessa cosa per
  `goalkeeper_turns` e `match_events` (marcatore/assist possono essere esterni).
- Chi può aggiungerli: organizzatore e admin; facoltativo anche "Porto un amico" per chi è confermato
  (scegli tu, motivalo in `docs/decisioni.md`).
- Un esterno **occupa un posto** come gli altri: passa dalla stessa RPC atomica (`join_match` o una
  `add_guest_to_match` con lo stesso blocco `FOR UPDATE`), quindi niente sforamenti della capienza;
  se i posti sono finiti va in lista d'attesa.
- Gli esterni non ricevono notifiche; nel riepilogo compare "invitato da …" e chi deve incassare la
  sua quota.
- Statistiche: gol/assist degli esterni contano per il risultato; nelle classifiche individuali
  compaiono in una sezione "Esterni" separata (o esclusi, a scelta nelle impostazioni del gruppo).
- Se un esterno poi si registra, l'admin può **collegarlo** al nuovo account e le sue presenze e
  statistiche passano all'utente.
- Aggiorna `tests/schema.smoke.mjs`: esterno che prende l'ultimo posto, esterno in lista d'attesa,
  rotazione portieri con esterni, permessi.

## 5. Stile: semplice ma non cheap
Segui `DESIGN.md`. In sintesi: sfondo chiaro neutro (e tema scuro), Geist + Geist Mono al posto di
Barlow/Manrope, titoli in sentence case, niente lime né illustrazione del pallone né hero, pochi
blocchi bianchi con divisori sottili invece di tante card, pulsante principale nero pieno, tab
testuali sottolineate, controlli segmentati e interruttori al posto di select e checkbox, icone
Lucide in SVG, toast in basso, barra di navigazione fissa che non copre il contenuto.
**Tieni il campo disegnato** e migliora i giocatori come in `DESIGN.md`: pallino con iniziali e,
sotto, un cartellino bianco con cognome/nickname leggibile e ruolo in mono; niente testo bianco con
contorno, niente troncamenti a 10 lettere.
Non cambiare logica, RPC o flussi per motivi di stile.

## Verifica (obbligatoria)
- `supabase db push` delle nuove migration, poi advisor di sicurezza e performance senza avvisi nuovi.
- Smoke test dello schema e test e2e esistenti che passano (aggiorna i selettori se servono).
- Screenshot Playwright 375×812, `deviceScaleFactor: 2`, chiaro e scuro, di: home, Riepilogo, Giocatori
  (con un esterno), Squadre, Porta (prima e dopo il sorteggio), Risultato, Statistiche, Profilo, login.
  Salvali in `tests/shots/v2/`, guardali e confrontali con `docs/design/riferimento.png`.
- Aggiorna `README.md` e aumenta `VERSION` in `sw.js`. Commit e push su `main`.
