# Quantistes Institutional Desk

Applicazione Next.js e React con export statico. Il gateway PHP autentica sul sottodominio anche le richieste dirette a script, dataset, risorse OCR e file della build. WordPress gestisce le credenziali e le sue estensioni di login. Il sottodominio preconfigurato è `desk.quantistes.pro`.

Apri **INSTALLAZIONE.html** per la procedura Hostinger, la configurazione del dominio e le verifiche dopo il caricamento.

## Sviluppo e build

Servono Node.js 22 o successivo, npm e Python 3.10 o successivo per creare gli ZIP. L’hosting esegue PHP 8.1 o successivo e richiede cURL, OpenSSL, zlib, sessioni PHP e riscrittura URL Apache/LiteSpeed. Il server Hostinger riceve la build completa.

```sh
npm ci
npm run build
npm run verify
node scripts/check-export.mjs
python3 scripts/package-hostinger.py --output release
```

La build genera `out/` per il confezionamento e `dist/` per l’anteprima privata. Usa `release/Quantistes-Hostinger.zip` per la pubblicazione su Hostinger. Le cartelle statiche intermedie presuppongono un controllo degli accessi esterno. Per ispezionare modifiche in sviluppo puoi servire `dist/` soltanto sul loopback, ad esempio con `python3 -m http.server 4173 --bind 127.0.0.1 --directory dist`.

## Modificare un blocco

| Parte | Dove si modifica |
| --- | --- |
| Navigazione, intestazione, struttura React | `src/ui/Navigation.jsx`, `src/ui/Masthead.jsx`, `src/pages/index.jsx` |
| Nomi delle sette sezioni | `src/ui/sections.js` |
| Materiali, colori, spaziature e font | `src/styles/tokens.css`, `chrome.css`, `workspace.css`, `mobile.css`, `terminal.css` |
| Riga comandi, grafici e connettori | `src/ui/CommandLine.jsx`, `scripts/theme-chart-source.mjs`, `src/styles/terminal-charts.css`, `scripts/local-market.mjs` |
| Scoreboard, playbook e attribuzione | `desk/scoreboard/` |
| Mark CVI, greche, term structure e tail risk | `desk/volatility/` |
| Dealer flow e coperture | `desk/dealer/` |
| Percorsi, distribuzioni e replay | `desk/probability/` |
| Ricerca, modelli e audit | `desk/research/` |
| Report, estrazione PDF/OCR e serie | `desk/reports/` |
| Ladder, scalp e strike | `desk/scalping/` |
| Catalogo dinamico dei tool, portali delle viste | `desk/terminal/`, in particolare `quantistes-v25-flat-runtime.js` |
| Viste HTML, CSS originali e payload | `desk/views/`, `desk/styles/`, `desk/data/` |
| Accesso, pagina di login e configurazione del desk | `hosting/desk/` |
| Autorizzazione su WordPress | `wordpress/quantistes-desk-access/` |

Il router originale espone 32 strumenti e conserva le scelte di vista. React gestisce la cornice, i comandi principali e la navigazione responsive. Grafici e controlli analitici usano direttamente i motori e gli eventi della piattaforma. I blocchi condividono lo stesso documento. Gli script conservano identificatori e ordine. Le trasformazioni sono controllate in fase di build. Il lettore PDF riceve le risorse originali alla prima apertura di un documento. I dati degli import continuano a usare il browser e le modalità di archiviazione previste dal sorgente.

I feed SineMath/ThetaData, il bridge ES/VIX e OptionsDepth sono disattivati prima di ogni richiesta e polling. Il terminale usa i dati incorporati e gli import locali. Il gateway mantiene lo scambio di autenticazione con WordPress.

## Parità

`desk/document.json` descrive l’ordine originario e le impronte SHA-256. `npm run verify` ricostruisce l’impronta dell’intero HTML. `node scripts/check-export.mjs` verifica gli SHA-256 dei 111 programmi e dei 20 blocchi dati canonici e confronta l’export con le trasformazioni dichiarate in `scripts/runtime-source.mjs` per correzioni numeriche, grafici e connettori, compresi gli asset PDF/OCR su richiesta. Esegue i casi numerici di riferimento per ES, CVI/SPXW e ladder.

Per importare deliberatamente una nuova edizione, parti da un checkout separato ed esegui `python3 scripts/import-html.py /percorso/nuova-edizione.html`. Verifica le differenze in `desk/` e i riferimenti di parità prima di aggiornare la build. Gli stili si modificano in `src/styles/`. Le regole di presentazione per i renderer legacy sono in `scripts/theme-chart-source.mjs`. Gli identificatori e le isole dati interni all’Atlas restano verificabili.

Le licenze dei caratteri, delle librerie e i notice presenti nel documento originale sono inclusi in `licenses/` e `desk/data/`.

## Analisi integrate

[Guida a distribuzioni, flussi, premi e grafici](docs/desk-flow.md) · **Ctrl K** apre comandi, preferiti e recenti. Con **#** cerchi un titolo nella vista corrente.

Digita il comando con **Ctrl K** e premi Invio. L'indirizzo della vista si può salvare fra i preferiti. Tutti i moduli usano il browser locale. Le impostazioni della simulazione e i file del portafoglio e dei flussi restano disponibili durante la navigazione fra le viste fino al ricaricamento della pagina. Un nuovo CSV SPXW o il ricalcolo dei livelli invalida la simulazione precedente.

| Comando | Vista | Funzioni |
| --- | --- | --- |
| DIST | Probabilità fisica → Distribuzioni Q/P | Rendimenti, corridoi, tocco, scarti Q/P/flussi, premi e rischio per contratto |
| SKEW | Volatilità → Skew e fit | Smile Heston, rough Bergomi, stima di H e controlli MC, Lewis e FFT |
| HEDGE | Dealer flow → Hedge engine | Portafoglio CSV, delta e rete, costi e impatto |
| PFLOW | Dealer flow → Flow paths | P storica e condizionata, contributo di dealer, CTA e vol control |
| HIST | Probabilità fisica → Replay storico | Replay appaiato Q/P09, benchmark SPX, P intraday e RV5 |
| DYN | Probabilità fisica → P dinamica | Regime RV5 e confronto con la P per percorso |
| LAD | Dealer flow → Signed ladder | Copertura per strike con shock di spot, IV e orizzonte |
| TERM | Volatilità → Term structure | Varianza implicita per intervallo fra fixing |
| VIX | Volatilità → Regimi VIX | Serie VIX/VVIX e verifica ES a cinque minuti con finestre disgiunte o complete |

Consulta [la verifica del desk](docs/audit.md) per le modifiche, i risultati e i limiti. I comandi e i percorsi sono in `src/ui/tools.js`. Il componente `src/ui/lab/Studies.jsx` inserisce ogni analisi nella vista di destinazione.

1. **Distribuzioni** usa il risultato CVI calcolato nel Data Hub oppure il replay SPXW delle 09:45 ET. Se non è stato importato un CSV, la data iniziale è il 19 novembre 2026. Con una chain caricata, completa il calcolo nel Data Hub o scegli esplicitamente lo storico. Puoi cambiare seduta, impostare la soglia in percentuale e confrontare Q, P allineata, Heston e rough Bergomi. Il primo tocco richiede un percorso. La curva Q terminale da sola lascia quel campo vuoto. Se lo spot nel CSV è fuori finestra, puoi scegliere esplicitamente di fare uno scenario dal riferimento impostato. P e flussi restano sospesi in quel caso.
2. **Deep Hedging** usa le simulazioni di Distribuzioni Q/P. Sostituisci lo straddle di esempio con il portafoglio SPXW firmato per la stessa seduta e scadenza. La rete viene addestrata e valutata nel simulatore. Impatto permanente, costi e limiti sono modificabili. L'impatto di mercato è uno stress ipotetico distinto dalla stima della P.
3. **P con flussi** permette di scaricare date e spot già compilati. Occorrono segnali contemporanei dei dealer, dei CTA e dei fondi a volatilità obiettivo, con gli orari di osservazione e pubblicazione. Il file richiede 60 sedute con esito disponibile e supporto statistico sufficiente. Una riga finale senza esito genera la previsione. Il confronto con la P storica equiponderata usa le stesse sedute. Almeno 30 prove aggiuntive consentono di stimare gli intervalli al 95%. I dati demo ad orari disallineati sono esclusi.

I moduli in `desk/lab/` sono indipendenti dall'HTML canonico. Le viste sono in `src/ui/lab/`, gli stili in `src/styles/lab*.css`. I test dei modelli sono inclusi in `npm run verify`. Dopo la build, esegui `npm run test:lab` con Chrome oppure specifica il percorso di Chromium nella variabile CHROME_BIN. Con `npm run benchmark:lab` rigeneri il confronto storico prima di ricompilare. L'intestazione HTTP X-Quantistes-Release della pagina di accesso contiene le prime 16 cifre esadecimali dello SHA-256 del manifest della build.

### Documentazione dei modelli

- [Snapshot e allineamento temporale](docs/lab-bridge.md)
- [Heston, rough Bergomi, Fourier, Hurst](docs/lab-vol.md)
- [Posizioni, costi e test della rete](docs/lab-hedges.md)
- [CSV dei flussi, formula e verifica cronologica](docs/lab-flow.md)
- [Confronto storico delle distribuzioni su SPX](docs/lab-benchmark.md)
- [Verifica storica Q e P09](docs/replay-qp.md)
- [Confronti su RV5](docs/audit-rv-signal.md)
- [Stress dealer per strike](docs/dealer-stress.md)
- [Varianza implicita per scadenza](docs/term-monitor.md)
- [Contributo dei singoli segnali](docs/lab-attribution.md)
