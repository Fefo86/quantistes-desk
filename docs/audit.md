# Quantistes Desk · risultati e limiti della verifica

La revisione copre la navigazione dei 32 strumenti, gli import e i motori elencati sotto. I controlli sull'intero sorgente rilevano modifiche inattese. I test finanziari coprono casi e proprietà esplicite. Per le strategie con segnali proprietari manca uno storico sincronizzato e verificato. Le prove su dati simulati verificano il comportamento del software.

## Dove i dati mostrano un miglioramento

### SPX intraday · HIST

Il confronto riguarda la P oraria e la P che usa anche il percorso osservato dalla partenza. Ogni previsione usa soltanto sedute precedenti. Per ciascuna delle 220 sedute del 2026 fino al 16 novembre si ricostruiscono sei eventi a cinque orari. Alle 09:45 le previsioni coincidono per costruzione.

Nei 24 confronti successivi, la P con percorso riduce l'errore medio di Brier in 21 casi. Solo tre intervalli escludono lo zero dopo la correzione per i confronti multipli.

| Ora ET | Evento da spot al cutoff | Brier orario | Brier con percorso | Intervallo simultaneo della differenza |
|---|---|---:|---:|---:|
| 14:30 | Chiusura entro ±0,10% | 0,247906 | 0,245308 | −0,004841 … −0,000354 |
| 15:30 | Tocco di −0,25% | 0,092242 | 0,089433 | −0,005280 … −0,000337 |
| 15:30 | Chiusura entro ±0,10% | 0,251474 | 0,248618 | −0,005056 … −0,000658 |

Si calcola la differenza di perdita quadratica sulla stessa data, con percorso meno oraria. L'errore standard HAC usa pesi Bartlett e cinque ritardi. Intervalli approssimati al 95% per la famiglia di 24 confronti, con moltiplicatore normale 3,08 e correzione di Bonferroni. I segni negativi favoriscono la P con percorso. Le soglie esaminate sono quelle della validazione in archivio. I benefici sono piccoli, riguardano il campione esaminato e richiedono conferma su nuove date. Non emerge un miglioramento significativo per la direzione di chiusura. [Tutte le stime](audit-dynamic.json) · [Calcolo](../scripts/audit-dynamic.mjs).

### ES a cinque minuti · VIX

Su 101 giorni di test, l'intervallo centrale al 90% con filtro VIX contiene l'esito nell'89,71% delle 38.880 finestre. Sulle 7.775 finestre disgiunte la copertura scende all'89,44%. Su queste ultime lo score che penalizza ampiezza ed errori oltre gli estremi migliora di 4,70 tick rispetto al modello di base, con intervallo bootstrap per seduta da 2,88 a 6,61 tick. La metrica misura la precisione degli intervalli. I tick dello score non sono profitti. [Metodo e punteggi degli eventi](audit-score.md) · [Risultati completi](audit-es.json).

### Modelli di volatilità e flussi

Nel confronto a parametri fissi su 145 sedute SPX, il CRPS a cinque minuti di campionamento è 29,438 pb con rough Bergomi, 29,462 con Black, 29,475 con Heston e 29,539 con P09. La differenza fra rough e P09 ha intervallo HAC al 95% da −0,360 a +0,157 pb. I risultati non giustificano una sostituzione automatica del riferimento. Il campionamento ogni cinque minuti può perdere tocchi osservati nello storico minuto per minuto. [Protocollo del confronto](lab-benchmark.md).

Il confronto indicativo su esposizione CTA e varianza EWMA resta inconclusivo. Per verificare la P con flussi servono serie con pubblicazioni effettive di dealer, CTA e vol control, osservate allo stesso cutoff. I pesi esistenti sono invariati. Il modello CSV si scarica da PFLOW. Le vecchie estrazioni di report salvate nel browser vanno ricontrollate, specialmente per segno, unità e periodo. [Risultati e limiti](audit-reports.md).

## Copertura dei controlli

| Sezione | Verifiche e correzioni principali |
|---|---|
| Scoreboard | [ES e VIX](audit-score.md), selezione al momento della previsione, costi, target e stop, livello di riferimento e 1.364 celle del grafico |
| Volatilità | [18 sensibilità e quattro superfici](audit-vol.md), digitali a breve scadenza, scadenze sospese, certificazione, parità, code e [calendario](audit-calendar.md) |
| Dealer flow | [Primi tocchi, barriere, livelli nulli, inventario e hedge](audit-dealer.md), 1.000 percorsi sintetici, [costi e test separato della rete](lab-hedges.md) |
| Probabilità fisica | [Q e P, PIT, P09, P dinamica e percorsi ES](audit-probability.md), orari al millisecondo, precisione dei tocchi, distribuzioni e confronti storici |
| Ricerca | [Disponibilità dei dati, rischio ed eventi](audit-score.md), HAR, VaR, Expected Shortfall, [modelli sistematici](audit-reports.md) |
| Report istituzionali | [Segni, date, revisioni, unità e prezzi di esempio](audit-reports.md), controlli sul caricamento locale delle risorse PDF e OCR |
| Scalping | [Scenari su cinque strike](audit-dealer.md), cumulati a 60 minuti, disponibilità e sospensione su dati mancanti |

Gli archivi sorgente restano immutati. La build applica correzioni controllate a 22 programmi e aggiorna in memoria un riepilogo ES. Il controllo di integrità verifica i 111 programmi e i 20 blocchi dati della versione originale, insieme alle trasformazioni dichiarate. I file in `scripts/correct-*.mjs` interrompono la build se i frammenti di partenza non corrispondono. Le simulazioni di barriera corrette possono dare campioni diversi a parità di seme rispetto alle versioni precedenti.

## Riproduzione

Dalla radice del progetto, con le dipendenze installate e Chrome disponibile, eseguire i comandi seguenti. Per Chromium si può indicare il percorso dell'eseguibile nella variabile `CHROME_BIN`.

```sh
npm run verify
npm run build
node scripts/check-export.mjs
node scripts/check-chart-paints.mjs
node scripts/check-local-market.mjs
node scripts/check-local-export.mjs out
W=320,390,1440,3840 npm run test:desk
```

Per rigenerare i confronti dopo un cambio di storico usare `node scripts/audit-dynamic.mjs --write`, `node scripts/audit-es.mjs --write` e `npm run benchmark:lab`. Controllare le differenze prima della build.

Le prove di interfaccia verificano presenza della vista attesa, larghezza della pagina, navigazione e interazioni selezionate. La verifica numerica è limitata ai casi documentati. Restano da verificare su dati nuovi i risultati live, i flussi effettivi degli operatori, i costi reali, il comportamento nei regimi estremi e la stabilità prospettica. Nessun test certifica singolarmente ogni formula o garantisce un rendimento.
