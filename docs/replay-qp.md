# Q dalle opzioni e P09 storica sulla chiusura SPX

Dal 22 aprile al 16 novembre 2026 il desk può confrontare le due distribuzioni sulle stesse **125 sedute**. Altre 20 hanno un esito storico ma nessuna Q ammessa dai controlli. Tutti gli intervalli al 95% della differenza media includono lo zero. Il campione non permette di attribuire un vantaggio stabile a una delle due stime.

## Risultati appaiati

Valori più bassi sono migliori. Δ è l’errore di P09 meno quello di Q. Un valore positivo favorisce Q.

| Misura | Q CVI | P09 | Δ | Intervallo al 95% | Sedute migliori per P09 |
|---|---:|---:|---:|---:|---:|
| CRPS in punti base | 29,340161 | 29,452557 | +0,112395 | −0,140353 … +0,365144 | 56 |
| Brier del rialzo | 0,250462 | 0,250853 | +0,000391 | −0,003409 … +0,004192 | 62 |
| Brier sopra +0,50% | 0,101943 | 0,102602 | +0,000659 | −0,001286 … +0,002604 | 59 |
| Brier a −0,50% o sotto | 0,130033 | 0,129699 | −0,000334 | −0,002413 … +0,001745 | 79 |

Nella scheda storico, il grafico mostra la somma cumulata delle differenze giornaliere o la loro media mobile sulle ultime 20 sedute ammesse. Il selettore cambia metrica. Il CSV riporta anche le sedute escluse, con i valori di Q lasciati vuoti e la motivazione. I rendimenti e le probabilità nel CSV sono frazioni decimali. Il CRPS è espresso in punti base di rendimento.

## Metodo e limiti

1. Si caricano gli archivi incorporati `qt-physical-data` e `qt-dynamic-p-history` e si usano i motori consegnati dal desk tramite `deliveredSource`. Si selezionano 220 date con esito. Le prime 75 inizializzano P09, lasciandone 145 per la valutazione progressiva.
2. Alle 09:45 ET il replay ricostruisce Q dai bid e ask SPXW della stessa giornata, attraverso il mark CVI con tasso zero. L’orario comune è quello dell’archivio. I tempi originali delle singole quotazioni e la latenza del feed non sono verificabili. Solo le Q certificate con audit riuscito sono ammesse. L’esclusione di dati difficili può rendere meno rappresentativi i risultati.
3. Il motore P09 pesa i percorsi disponibili fino alla seduta precedente in base a volatilità e skew e li riporta alla scala dello straddle contemporaneo. Il numero di osservazioni cresce da 75 a 219. Le date escluse dalla valutazione per indisponibilità di Q restano valide per il futuro storico di P quando il loro esito è noto.
4. Si usa il rendimento semplice rispetto allo spot delle 09:45. Il prezzo terminale è quello dell’ultima barra SPX delle 15:59 ET ricostruita dall’archivio a un minuto. È una proxy della chiusura, soggetta ad arrotondamento. La prova di sensibilità con l’esito normalizzato dell’archivio opzioni restituisce Δ CRPS +0,109247 pb con intervallo −0,143462 … +0,361955.
5. Il CRPS di P09 è calcolato sulla distribuzione empirica pesata tramite la distanza assoluta media dall’esito meno metà della distanza media fra due estrazioni indipendenti. Per Q si integra il quadrato dell’errore della funzione di ripartizione con la regola di Simpson in coordinate logaritmiche, 1.024 sottointervalli per lato e troncamento ai quantili 0,00000001 e 0,99999999. La differenza massima rispetto a 512 sottointervalli per lato è 0,000068 pb. Questo controllo misura la sensibilità alla griglia.
6. Il Brier è la media degli scarti quadratici fra probabilità ed esito binario. Il JSON conserva le probabilità di superare strettamente le soglie 0, +0,005 e −0,005 nei vettori `pp` e `qq`. Per l’ultimo evento il CSV espone il complemento, ossia la probabilità di chiudere a −0,50% o sotto. Complementare sia l’evento che la sua probabilità lascia invariato il Brier.
7. Si calcolano intervalli approssimati sulle differenze giornaliere ordinate per data con varianza Newey–West, pesi di Bartlett, cinque ritardi e moltiplicatore 1,96. I confronti sono esplorativi, senza correzione simultanea. L’analisi riguarda soltanto la distribuzione terminale. Non stabilisce la qualità dei percorsi intermedi, dei flussi condizionati o di una strategia di trading.

### Controlli che hanno escluso 20 sedute

| Motivo principale | Sedute |
|---|---:|
| Bid incompatibile con la convessità | 12 |
| Controlli di rilascio incompleti | 3 |
| Spread verticale incompatibile con la coda | 3 |
| Budget numerico esaurito, fattibilità indeterminata | 2 |

## Riproduzione

Dalla radice del progetto con Node.js 22 o superiore.

```sh
node scripts/replay-qp.mjs --write
node tests/replay-qp.mjs
```

Il primo comando ricostruisce le 145 sessioni in quattro processi di calcolo locali e rigenera `docs/replay-qp.json`. Senza `--write` invia il risultato all’uscita standard. Il test rapido controlla le impronte dei dati, la cronologia e gli esiti delle 145 righe, ricalcola punteggi e intervalli, verifica il CRPS su distribuzioni note e riesegue il motore CVI su una data ammessa e una esclusa. Le modifiche ai motori richiedono un nuovo replay completo prima della pubblicazione.
