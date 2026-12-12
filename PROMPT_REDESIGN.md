# Prompt per Codex — rifare la UI di Partita

> Da terminale: `cd ~/Documents/app/partita && codex`, poi incolla tutto il testo sotto la riga.

---

L'app funziona ma l'aspetto è da "app generata con l'AI": verde scuro e lime fluo, pallone clip-art,
tutto chiuso in card uguali, select e checkbox di sistema, nessuna gerarchia. Devi **rifare
completamente l'interfaccia** senza toccare la logica, il database o i flussi.

Leggi prima, in quest'ordine:
1. `DESIGN.md` — è la specifica: palette, tipografia, componenti, micro-interazioni, cose vietate.
   Seguila alla lettera; dove non dice niente, scegli la soluzione più sobria.
2. `docs/design/direzione-b-lavagna.png` e `docs/design/mockup-b.html` — il riferimento visivo
   (scheda partita e formazione). Aprilo nel browser e usalo come metro di paragone.
3. `AGENTS.md` — regole del repo (niente build, niente CDN, CSP, italiano).

## Cosa fare
1. **Fondamenta**
   - Sostituisci `fonts/` con Big Shoulders Display (600, 800), Geist e Geist Mono variabili, subset
     latin + latin-ext, con file di licenza OFL. Prendili da `@fontsource` (`npm pack` e copia dei
     `.woff2`), poi elimina Barlow e Manrope.
   - Riscrivi `style.css` da zero partendo dai token di `DESIGN.md` come custom properties, tema chiaro
     (gesso) e scuro (notte) con `prefers-color-scheme` e la scelta manuale nel profilo
     (`data-theme` su `<html>`, salvata in localStorage, applicata prima del primo disegno).
   - Organizza il CSS in sezioni: token, base, layout, componenti, viste, utilità. Niente valori di
     colore fuori dai token.
   - Un piccolo modulo `js/ui/` con helper riusabili: `icon(name)` (Lucide in SVG inline, tratto 1.5),
     `kit(color)`, `playerCard(player, {size, team})`, `segmented(options)`, `toggle()`, `toast()`,
     `contrastText(hex)`.
2. **Componenti** (vedi `DESIGN.md`): biglietto della partita, blocco posti con 10 pallini, figurina
   giocatore (3 taglie), lavagna tattica con trascinamento e scia, barra "In porta ora", sequenza
   turni in porta, chip delle sezioni, controlli segmentati, interruttori, selettore kit, tabellini
   delle classifiche, figurine premio, toast in basso, stati vuoti a gesso.
3. **Schermate** da rifare una per una, con commit separati:
   login/registrazione → home Partite (prossima partita come biglietto + elenco) → crea/modifica
   partita → scheda partita (Iscritti, Squadre, Porta, Risultato, Corsa) → schermata "In campo" →
   Gruppo (membri, invito con codice grande in mono e pulsante condividi) → Numeri (classifiche, premi,
   storico) → Profilo (avatar, ruolo, numero di maglia, tema, notifiche, installa app) → notifiche.
   - Login: niente hero con pallone. Sfondo `--slate` in alto con le linee del campo a gesso e il
     wordmark, modulo su `--paper` sotto.
   - Mappa Leaflet: tile in scala di grigi (filtro CSS `grayscale(1) contrast(.9)` sul livello tile),
     segnaposto custom arancione, angoli 20 px.
   - Immagine "Condividi formazione": ridisegnala con lo stesso stile della lavagna (canvas 1080×1350).
4. **Icone e PWA**: nuovo marchio come da `DESIGN.md`, rigenera tutte le icone (anche maskable e
   apple-touch-icon), aggiorna `theme-color` e `background_color` nel manifest, aumenta `VERSION` in `sw.js`.
5. **Pulizia**: elimina `icons/stadio.svg`, ogni pallone/illustrazione, emoji o simboli usati come icone,
   ogni residuo di `#c6fc49` e dei vecchi font. Correggi la barra di navigazione (fissa in basso con
   safe area, il contenuto non ci finisce sotto) e i toast (in basso, sopra la barra).

## Vincoli
- Nessun cambiamento a `supabase/`, alle RPC, ai nomi dei campi o al comportamento: se un test e2e si
  rompe per un selettore, aggiorna il selettore, non la logica.
- Accessibilità: contrasto AA (controlla anche il testo sopra i colori delle maglie), focus visibile
  (anello 2 px `--bib` con offset 2), etichette sui controlli, `prefers-reduced-motion`.
- Prestazioni: niente librerie di animazione nuove; CSS + Web Animations API.

## Verifica (obbligatoria)
- Avvia `python3 -m http.server 8000` e, con Playwright (già in `node_modules`), fai screenshot a
  375×812 con `deviceScaleFactor: 2`, tema chiaro e scuro, di tutte le schermate elencate; salvali in
  `tests/shots/redesign/`.
- Guardali e confrontali con `docs/design/direzione-b-lavagna.png`. Se una schermata sembra ancora una
  pila di card uguali, rifalla.
- Esegui i test esistenti (`tests/e2e.mjs`, `tests/mobile.mjs`) e falli passare.
- Aggiorna `README.md` (sezione Design con rimando a `DESIGN.md`) e `docs/decisioni.md` per ogni scelta
  che hai dovuto prendere da solo.
- Commit e push su `main` a ogni schermata completata.
