# DESIGN.md — stile di Partita

Riferimento visivo: `docs/design/riferimento.png` (sorgente in `docs/design/riferimento.html`: senza i font Geist nel repo si vede con un font di
ripiego, quindi fa fede il PNG). Mostra Riepilogo, Squadre e Turni in porta.

## L'idea
**Semplice ma curata.** L'app resta essenziale: poche schermate, poche cose per schermata. Quello che
la rende "non cheap" non sono decorazioni nuove ma i dettagli: un font buono usato in due pesi, tanta
aria, gerarchia chiara, numeri allineati, colori sobri, controlli fatti bene.

Niente temi ("lavagna", "figurine", "stadio"): l'unico elemento grafico forte è il **campo disegnato
con i giocatori sopra**, che si tiene e si migliora.

## Cosa togliere (è quello che la fa sembrare cheap)
- Verde lime fluo e sfondo verde scuro ovunque. Il verde resta solo nel campo e come accento sobrio.
- Illustrazione del pallone e il riquadro "hero" con raggi. Il titolo della partita è testo.
- Barlow condensato in maiuscolo per i titoli: urla. Titoli in sentence case, peso 600–650.
- Tutto in grassetto. Il testo normale è 400–500.
- Card con bordo spesso una sotto l'altra per ogni cosa. Si raggruppano le cose correlate in pochi
  blocchi bianchi con righe divisorie sottili.
- Select e checkbox di sistema grezzi, simboli come icone (`★ ▶ ✓ ↗ ←`), tabelle senza ritmo.
- Nomi dei giocatori sul campo in bianco con contorno scuro e troncati a 10 lettere.
- Toast al centro dello schermo e barra in basso che si sovrappone al contenuto.

## Colori

| Token | Chiaro | Scuro | Uso |
|---|---|---|---|
| `--bg` | `#F6F6F4` | `#0F1110` | sfondo |
| `--surface` | `#FFFFFF` | `#181B19` | blocchi |
| `--line` | `#E8E8E4` | `#262A27` | bordi dei blocchi e divisori |
| `--fill` | `#EBEBE7` | `#22261F` | chip, avatar senza foto, sfondi neutri |
| `--ink` | `#141614` | `#F2F3F0` | testo principale, pulsante principale (pieno) |
| `--ink-2` | `#6B6E69` | `#9A9E98` | testo secondario |
| `--accent` | `#1D6B47` | `#5BBE8C` | tab attiva, turno corrente, barre di avanzamento, link |
| `--accent-soft` | `#E4F1EA` | `#18301F` | sfondo di stati positivi (pagato, turno attuale) |
| `--warn` | `#A4522A` | `#E39A6D` | da pagare, da riconfermare |
| `--warn-soft` | `#F7EBE4` | `#3A2418` | sfondo delle pill "da pagare" |
| `--bad` | `#B3261E` | `#F2867D` | annulla, errori |
| `--pitch` | `#2F7A52` | `#235E3F` | solo il campo |

Il pulsante principale è **nero pieno** (`--ink`), non colorato. L'accento verde si usa poco.

### Squadre: Chiari e Scuri
Le maglie non hanno più colori: le squadre si chiamano sempre **Chiari** e **Scuri**.
- Chiari: pallino `#F6F6F2` con testo `--ink` (in elenco, bordo 1 px `#C9CBC6`).
- Scuri: pallino `#161816` con testo bianco e anello bianco al 50% sul campo.
Usali ovunque compaia una squadra (campo, turni in porta, risultato, promemoria, statistiche).

## Tipografia
Self-hosted in `fonts/` (OFL, da `@fontsource`, subset latin + latin-ext, con licenze):
- **Geist** variabile: tutto il testo. Pesi 400, 500, 600 (650 solo per il titolo della partita).
- **Geist Mono** variabile 500: orari, moduli (2-1-1), ruoli (POR, DIF), conto alla rovescia.
  Sempre `font-variant-numeric: tabular-nums`.

Scala: 12 (note) · 13 (etichette) · 15 (testo) · 17 (titolo barra) · 22 · 30 (titolo partita,
`letter-spacing: -0.03em`) · 28 (numeri dei riepiloghi) · 34 (timer). Interlinea 1.45 per il testo,
1.1 per i titoli. Elimina Barlow e Manrope.

## Forme e spazi
- Margini laterali 16–20 px, griglia di 4 px.
- Blocchi: sfondo `--surface`, bordo 1 px `--line`, raggio 16, **nessuna ombra**. Dentro, righe
  separate da divisori 1 px; padding 14–16 px.
- Pulsanti: alti 46 px, raggio 12. Principale nero pieno, secondario bianco con bordo `--line`.
- Chip: raggio 999, sfondo `--fill`, 13 px.
- Icone: Lucide in SVG inline, tratto 1.6, 20–22 px. Mai emoji o simboli tipografici.

## Componenti

### Intestazione della partita
Data e orario in `--ink-2` 14 px ("Giovedì 18 dicembre · 21:00–22:00"), nome del campo in 30 px 650,
poi una riga di chip: formato, quota, "Chiari vs Scuri". In alto: indietro (quadrato 34 px) e condividi.

### Sezioni della partita
Tab testuali sottolineate (non pulsanti): **Riepilogo · Giocatori · Squadre · Porta · Risultato ·
Corsa**. Attiva: testo `--ink` e linea 2 px `--accent`. Scorrono in orizzontale se non ci stanno.

### Numeri del riepilogo (KPI)
Tre colonne separate da divisori verticali: numero 28 px 600 con il totale in grigio (`9/10`), sotto
l'etichetta 12 px. Una barra sottile 6 px a due toni sotto (pagato / presente).

### Righe persona
Avatar 30 px (iniziali su `--fill`; **esterni** con bordo tratteggiato e sfondo bianco), nome 15 px 500,
sottotitolo 12 px `--ink-2` ("esterno · invitato da Marco"), a destra una pill di stato (pagato verde,
importo da pagare arancio) o un'azione.

### Campo con i giocatori (si tiene, si migliora)
- Campo `--pitch` con bande orizzontali appena visibili (bianco al 3.5%) e linee bianche al 55%,
  tratto 1.4 px. Angoli 18 px. Stesse proporzioni di oggi.
- Giocatore = pallino 40 px con le iniziali (Chiari/Scuri come sopra), ombra leggera.
- **Etichetta sotto il pallino**: piccolo cartellino bianco al 94%, raggio 7, padding 3×7: **cognome o
  nickname** in Geist 12 px 600 (fino a 14 caratteri, poi ellissi, mai tagliato a metà), sotto il
  **ruolo** in Geist Mono 9.5 px `--ink-2` (POR, DIF, CEN, ATT; per gli esterni "DIF · EST."). Niente
  testo con contorno.
- Se due etichette si sovrappongono, sposta leggermente la seconda (controllo delle collisioni nel layout
  del modulo), non rimpicciolire il testo.
- Trascinamento: il pallino si alza (scale 1.08) e l'etichetta resta leggibile; rilascio con piccolo
  rimbalzo. Sopra il campo la legenda Chiari / Scuri e i moduli in mono a destra.
- L'immagine "Condividi formazione" usa lo stesso disegno.

### Turni in porta
Blocco "In porta adesso" con i due nomi (pallino chiaro/scuro) e il conto alla rovescia 34 px mono.
Sotto, pulsante **Sorteggia ordine** (nero, con icona dado) e selettore della durata del turno
("Ogni 5 min"). Poi la tabella: Orario (mono) · Chiari · Scuri, turno attuale con sfondo `--accent-soft`
e orario in `--accent`, turni passati al 50% di opacità.

### Moduli
Campi 46 px su `--surface`, bordo `--line`, focus con anello 2 px `--accent`. Select corti sostituiti da
**controlli segmentati** (formato 5/6/7/8/11, modulo, minuti per turno, squadra Chiari/Scuri), checkbox
sostituiti da interruttori.

### Navigazione e messaggi
- Barra in basso fissa, sfondo `--bg` al 95% con blur, divisore in alto, icona + etichetta 11 px,
  `env(safe-area-inset-bottom)`; il contenuto ha padding sotto pari all'altezza della barra.
- Toast in basso sopra la barra, sfondo `--ink`, testo `--bg`, 3 s.
- Stati vuoti: una riga di titolo e una di testo, con il pulsante utile. Niente illustrazioni.

## Movimento
Poco e veloce: cambio di tab 150 ms (dissolvenza), pressione pulsanti scale .98, comparsa di righe nuove
200 ms. Al sorteggio dei portieri i nomi della tabella "scorrono" per 600 ms prima di fermarsi (un solo
effetto, rispetta `prefers-reduced-motion`).

## Verifica
Screenshot a 375 px, chiaro e scuro, confrontati con `docs/design/riferimento.png`. Contrasto AA.
Nessun residuo di `#c6fc49`, Barlow, Manrope, illustrazioni, emoji-icone.
