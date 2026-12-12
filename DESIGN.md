# DESIGN.md — identità visiva di Partita

Direzione scelta: **B · Lavagna e figurine** (riferimento visivo: `docs/design/direzione-b-lavagna.png`,
sorgente HTML in `docs/design/mockup-b.html`). Le alternative A (Tabellone) e C (Riflettori) restano in
`docs/design/` solo come confronto: non mischiarle senza una decisione esplicita.

## L'idea in una frase
Partita è **lo spogliatoio del giovedì sera**: la lavagna dell'allenatore dove si disegnano le squadre,
le figurine dei compagni, il biglietto della partita, le pettorine arancioni. Tutto quello che si vede
deve sembrare fatto apposta per il calcetto tra amici, non un template di app.

## Perché lo stile attuale non va (da non ripetere)
- Verde scuro + verde lime fluo: è la palette "sport" di default di ogni generatore. Vietata.
- Illustrazione clip-art del pallone con raggi e campo in prospettiva nell'hero. Vietata ogni
  illustrazione generica di palloni, coppe, fiamme, fulmini.
- Ogni contenuto chiuso in una card con bordo e angoli uguali, impilate una sotto l'altra: niente
  gerarchia. Le card si usano solo dove c'è un oggetto vero (biglietto, figurina, posti).
- Titoli tutti in maiuscolo condensato e testo tutto in grassetto: se tutto urla, niente si sente.
- Select nativi e checkbox di sistema lasciati grezzi, tabelle lunghe senza ritmo, emoji/simboli usati
  come icone (`★`, `▶`, `✓`).
- Toast che coprono il contenuto a metà schermo, barra di navigazione che sembra appoggiata sopra.

## Palette

Pochi colori, ognuno con un compito. I colori delle **maglie della partita** sono dati, non tema: entrano
solo dove si parla di squadre (kit, figurine, risultato).

| Token | Chiaro (gesso) | Scuro (notte) | Uso |
|---|---|---|---|
| `--paper` | `#EFEBE3` | `#141A19` | sfondo dell'app |
| `--surface` | `#FFFFFF` | `#1C2423` | superfici sollevate (blocco posti, fogli) |
| `--slate` | `#1F2B2A` | `#0E1413` | lavagna: biglietto partita, campo tattico, barra "in porta" |
| `--chalk` | `#ECE8DF` | `#ECE8DF` | testo e linee sopra la lavagna |
| `--ink` | `#1D2422` | `#ECE8DF` | testo principale |
| `--ink-2` | `#5E655F` | `#9FB0AB` | testo secondario, etichette |
| `--line` | `#D8D1C4` | `#2C3836` | divisori sottili |
| `--bib` | `#FF6A13` | `#FF7A2B` | **unico accento**: azione principale, stato attivo, notifica non letta |
| `--bib-ink` | `#1D2422` | `#141A19` | testo sopra l'arancione (mai bianco: contrasto) |
| `--ok` | `#2E7D4F` | `#5BC08A` | pagato, confermato (solo testo/icone piccole) |
| `--warn` | `#B8860B` | `#E0B341` | da riconfermare, lista d'attesa |
| `--bad` | `#C0392B` | `#F07062` | annulla, errori |

Regole: l'arancione occupa al massimo il 10% dello schermo (di solito solo il pulsante principale).
Niente gradienti decorativi. Niente ombre colorate. Una sola ombra, corta e dura, per le figurine
(`0 3px 0 rgb(0 0 0 / .35)`), come cartoncino appoggiato sulla lavagna.

## Tipografia
Font self-hosted in `fonts/` (OFL, file `latin` + `latin-ext`, con licenze), presi da `@fontsource`:

| Ruolo | Font | Note |
|---|---|---|
| Display | **Big Shoulders Display** 800 (e 600) | titoli di schermata, nome del campo, numeri grandi (7/10, punteggio, timer). Maiuscolo. |
| Testo | **Geist** variabile 400–600 | tutto il resto. Mai sopra 600. Sentence case. |
| Dati | **Geist Mono** variabile 500 | orari, date brevi, etichette tecniche (POR, 2-1-1), contatori. `font-variant-numeric: tabular-nums`. |

Scala (px): 12 · 14 · 16 (testo) · 20 · 28 · 34 (titolo schermata) · 46 (nome del campo) · 64 (posti) ·
96 (punteggio). Interlinea display 0.9, testo 1.45. Le etichette in Geist Mono maiuscolo 11–12 px con
`letter-spacing: .04em`. Rimuovi Barlow e Manrope.

## Spazi, forme, griglia
- Griglia di 4 px. Margini laterali 16 px, 20 px per i titoli.
- Raggi: 20 px blocchi grandi (biglietto, lavagna), 14 px pulsanti, 8 px figurine, 999 px chip/tab.
- Bordi 1.5 px color `--ink` per i pulsanti secondari e le chip: niente bordi grigi chiari ovunque.
- Pulsanti alti 52 px, area di tocco minima 44 px.

## Componenti chiave

### Biglietto della partita (`.ticket`)
Blocco `--slate` con testo `--chalk`: riga Geist Mono (GIO 18 DIC · CALCIO A 5), nome del campo in
display 46 px su due righe al massimo, i due kit (quadratini 22 px a forma di maglietta stilizzata) con
"vs" e nomi dei colori. In basso una **linea tratteggiata** come la matrice di un biglietto e tre colonne:
INIZIO / QUOTA / DURATA in display 26 px. Un arco di cerchio di centrocampo tratteggiato e trasparente
come unica decorazione. È il pezzo che rende riconoscibile la partita: usalo nella home (prossima
partita) e in testa alla scheda.

### Posti (`.spots`)
Superficie bianca: `7/10` in display 64 px (il `/10` in `--line` scurito), a destra in mono "3 posti
liberi · 2 in lista d'attesa". Sotto, **10 pallini** (uno per posto): pieni `--slate` con le iniziali dei
confermati, vuoti tratteggiati. Poi i pulsanti **CI SONO** (arancione, 2/3) e **NO** (contorno, 1/3), in
display 22 px maiuscolo. Stato confermato: il pulsante diventa "CI SEI · TOGLIMI" e il tuo pallino ha un
anello arancione. Lista d'attesa: banda `--warn` sottile "Sei 2° in lista".

### Figurina giocatore (`.card-player`)
Cartoncino `--chalk` 62×~96 px, raggio 8, ombra dura. Parte alta (44 px) del **colore della maglia** della
sua squadra, con numero in alto a sinistra e iniziali grandi in display (o avatar se c'è). Sotto: cognome
in display 13 px maiuscolo, ruolo in Geist Mono 8 px. Se il colore maglia è chiaro il testo è `--ink`,
se scuro `--chalk` (calcola il contrasto, non indovinare). Varianti: piccola (pallino 32 px con iniziali,
per liste) e grande (profilo e premi, con statistiche sul retro: tocca per girarla).

### Lavagna tattica (`.board`)
Campo verticale `--slate` con linee `--chalk` al 55% di opacità, tratto 1.6 px con estremità arrotondate,
come gesso. Le figurine stanno sopra; trascinandole si alzano leggermente (scale 1.06, ombra più lunga) e
lasciano una scia tratteggiata arancione dal punto di partenza, che sparisce al rilascio. Il modulo
(2-1-1) in mono in alto a destra. Nel calcio a 11 le figurine passano alla variante media (48 px).

### Barra "In porta ora" (`.keeper-bar`)
Banda `--slate` con bordo tratteggiato sotto la lavagna: "IN PORTA ORA · FERRI → poi CONTI" in mono e il
conto alla rovescia `03:42` in display. Nella schermata "In campo" diventa a tutto schermo con il timer a
96 px; negli ultimi 10 secondi il bordo pulsa in arancione.

### Turni in porta
Non una tabella grigia: una **sequenza verticale** con orario in mono a sinistra, mini figurina e nome,
il turno attuale evidenziato con barra arancione a sinistra, quelli passati al 40% di opacità.

### Navigazione e intestazioni
- Barra in basso su `--paper` con divisore `--line`, 4 voci testuali (Partite, Gruppo, Numeri, Profilo)
  con icone lineari 1.5 px (set Lucide, in SVG inline: niente emoji). Voce attiva: testo `--ink` e
  trattino arancione 22×3 px sopra. Rispetta `env(safe-area-inset-bottom)`.
- Titolo di schermata in display 34 px a sinistra; campanella a destra in un quadrato 40 px con bordo,
  pallino arancione se ci sono notifiche non lette.
- Sezioni della partita (Iscritti, Squadre, Porta, Risultato, Corsa) come **chip** scorrevoli
  orizzontalmente, attiva piena `--ink`.

### Moduli
Campi alti 48 px, sfondo `--surface`, bordo 1.5 px `--line` che diventa `--ink` al focus, etichetta sopra
in Geist 14 px 500. Sostituisci i select nativi corti con **controlli segmentati** (formato 5/6/7/8/11,
modulo 2-1-1, squadra A/B, minuti per turno 3/4/5/6) e i checkbox con interruttori. Colore maglia:
riga di 7 kit predefiniti (bianco, nero, rosso, blu, giallo, verde, pettorina) + "altro".

### Risultato e statistiche ("Numeri")
- Punteggio in display 96 px con i due kit ai lati, marcatori sotto in lista con minuto in mono.
- Classifiche come **tabellini**: posizione in mono, mini figurina, nome, valore allineato a destra in
  display; il primo con sfondo `--surface`. Nessuna card per riga.
- Premi divertenti come **figurine speciali** (bordo arancione, nome del premio in mono in alto, foto o
  iniziali, valore grande): una griglia 2 colonne che sembra un album.
- Grafici solo SVG, linee 2 px `--ink`, un unico colore d'accento.

### Notifiche in app e toast
Toast in basso sopra la barra di navigazione (mai al centro), sfondo `--slate`, testo `--chalk`, 3 s,
con azione facoltativa ("Annulla"). Lista notifiche come righe con pallino arancione per le non lette.

### Stati vuoti
Una frase in display e un disegno a gesso minimale fatto con le linee del campo (porta vuota, lavagna
pulita), mai illustrazioni stock. Esempi: "NESSUNA PARTITA IN PROGRAMMA" + "Crea la prossima: bastano
30 secondi."

## Micro-interazioni
- Conferma del posto: il pallino vuoto si riempie con le tue iniziali (scale 0.6→1, 220 ms, easing
  `cubic-bezier(.2,.8,.2,1)`), vibrazione breve (`navigator.vibrate(12)`) dove supportata.
- Posti al completo: il contatore `10/10` fa un unico "timbro" (scale 1.15→1) e compare la scritta
  SI GIOCA in arancione.
- Cambio di scheda: dissolvenza + spostamento 8 px, 180 ms. View Transitions API dove disponibile.
- Pressione dei pulsanti: scale .97, nessuna animazione di colore lunga.
- Tutto disattivato con `prefers-reduced-motion: reduce`.

## Icona e logo
Marchio: quadrato `--slate` con raggio 6, linea di metà campo e cerchio di centrocampo, cerchio centrale
arancione (vedi mockup). Wordmark "PARTITA" in Big Shoulders 800. Rigenera `icons/` (192, 512, maskable
con margine di sicurezza del 20%, apple-touch-icon 180) e `theme-color` = `--paper` / `--slate`.

## Tono dei testi
Breve, da amici, al presente: "Ci sono", "Sei dentro", "Si è liberato un posto", "Siete 10/10: si gioca".
Niente punti esclamativi in serie, niente emoji nei testi dell'interfaccia.

## Riferimenti (per lo spirito, non da copiare)
- Lavagne tattiche degli allenatori e i taccuini di formazione.
- Album di figurine dei calciatori (struttura della figurina: colore della squadra, numero, nome).
- Biglietti e matrici dei vecchi stadi.
- App sportive curate: Apple Sports (gerarchia dei numeri), FotMob (formazioni leggibili), Strava
  (densità delle statistiche).
Non usare loghi, nomi o grafiche di marchi reali.

## Controllo finale (prima di dire "fatto")
- Screenshot a 375 px chiaro e scuro di: login, home, scheda partita (iscritti, squadre, porta, risultato),
  statistiche, profilo. Confrontali con `docs/design/direzione-b-lavagna.png`.
- Contrasto AA su tutto il testo, anche sopra i colori delle maglie.
- Nessun residuo di lime, Barlow, Manrope, pallone clip-art, emoji-icone.
