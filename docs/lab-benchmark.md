# Replay SPX delle 09:45

Il confronto riguarda la distribuzione dei rendimenti e gli attraversamenti di due livelli su 145 sedute SPX comuni. Le tre simulazioni sotto Q usano parametri di scenario. Il test misura come si comportano rispetto a prezzi osservati, senza convertirle in probabilità fisiche. Non sono presenti serie storiche inventate di flussi dealer, CTA o fondi a volatilità controllata.

## Risultati dal 22 aprile al 16 novembre 2026

Il Brier misura l’errore quadratico medio delle probabilità di un evento. Il CRPS misura lo scarto fra l’intera distribuzione terminale e il rendimento osservato, in punti base di rendimento. Valori inferiori indicano errori minori. Ogni colonna usa le medesime sedute.

| Modello | Chiusura > 0 | Chiusura > +0,50% | Touch +0,50% | Touch −0,50% | CRPS in pb |
|---|---:|---:|---:|---:|---:|
| P storica per orario | 0,250144 | 0,112532 | 0,204749 | 0,209836 | 30,221 |
| P09 condizionata alla chain | 0,251927 | 0,109026 | 0,189681 | 0,199471 | 29,539 |
| Black a IV costante | 0,251328 | 0,108384 | 0,187093 | 0,197606 | 29,462 |
| Heston | 0,251165 | 0,108293 | 0,186895 | 0,198075 | 29,475 |
| Rough Bergomi | 0,251330 | 0,107742 | 0,187024 | 0,197266 | 29,438 |

**Sul CRPS il vantaggio osservato dei modelli dinamici rispetto a P09 rimane incerto.** La differenza Heston meno P09 è −0,065 pb con intervallo al 95% da −0,476 a +0,347. Per rough Bergomi la differenza è −0,101 pb con intervallo da −0,360 a +0,157. Rispetto a Black tutti e cinque gli intervalli includono zero per entrambi i modelli. Nessuno dei due migliora lo score direzionale medio rispetto alla distribuzione storica per orario. Questi risultati non consentono di dedurre la redditività di una strategia.

## Campione e regole

- I dati provengono dai file incorporati `qt-physical-data.txt` e `qt-dynamic-p-history.txt`. Dei 224 snapshot di opzioni, 220 hanno un esito. Le prime 75 sedute con esito inizializzano P09. Le altre 145 entrano nel confronto. Per ciascuna data si usano solo sedute strettamente precedenti e lo snapshot disponibile alle 09:45 ET secondo l’archivio. I timestamp originali di ogni tick non sono certificabili da questi riepiloghi.
- Gli esiti comuni sono i rendimenti semplici SPX dell’archivio Sierra Chart tra le 09:45 e il termine della barra delle 15:59 ET. Si verifica che lo spot dello snapshot e quello dell’archivio differiscano meno di 0,001 punti indice. I rendimenti hanno risoluzione di 0,1 pb. La chiusura è l’ultima rilevazione della serie intraday, senza certificazione del settlement ufficiale.
- Gli attraversamenti usano solo le 75 chiusure distanziate di cinque minuti, incluse le 16:00, per tutti i modelli e gli esiti. Contano il raggiungimento o il superamento. Un passaggio intermedio seguito da rientro può rimanere invisibile. La sezione originale P09 usa anche gli estremi delle barre e ha una propria normalizzazione dell’ancora, quindi può mostrare frequenze diverse.
- P per orario utilizza equiprobabilmente da 714 a 858 percorsi storici dei giorni precedenti. P09 usa il kernel originale sulle caratteristiche di volatilità e skew e riscalibra le traiettorie storiche con lo straddle disponibile alle 09:45. Il campione effettivo, calcolato come inverso della somma dei quadrati dei pesi, vale in media 142,66 con minimo 73,48. Lo script verifica il Brier direzionale P09 e il campione effettivo rispetto al riepilogo originale.
- Black, Heston e rough Bergomi partono dalla stessa IV ATM annualizzata e dallo stesso forward. Si usa la mediana della parità put-call sui prezzi medi delle coppie con quotazioni valide entro una deviazione implicita dallo spot, trascurando lo sconto di poche ore. Nessun parametro è ottimizzato sugli esiti. I tre modelli condividono 2.048 percorsi per seduta in coppie antitetiche, 75 passi e seme pari alla data in formato AAAAMMGG. L’orizzonte ACT/365 è 375 minuti.
- Black mantiene costante la varianza. Heston usa κ = 2, θ = IV ATM² e volatilità della varianza 0,45. Rough Bergomi usa H = 0,10, η = 1,4 e curva iniziale di varianza forward piatta. Entrambi usano ρ = −0,65. L’esperimento non misura il risultato di una calibrazione completa della superficie o di parametri scelti nell’interfaccia.
- Per Heston la condizione di Feller fallisce in 109 sedute. Lo schema numerico ammette varianza nulla. In due sedute la media terminale si discosta dal forward oltre tre errori standard simulati. In una seduta il controllo sul prezzo della call ATM supera questa soglia. Si conservano tutte le date e si espongono i controlli in modalità giornaliera.
- Intervalli approssimati mediante differenze giornaliere appaiate, varianza Newey–West con finestra di Bartlett e cinque ritardi, limite normale ±1,96 errori standard. Valori negativi favoriscono il modello indicato. Gli intervalli sono esplorativi, senza correzione per confronti multipli. Le unità del confronto restano le 145 sedute, anche con migliaia di percorsi per seduta. Rimangono il rischio di regime, la discretizzazione e l’incertezza da simulazione.

## Riproduzione

Dalla radice del progetto con Node.js 22 o successivo, senza accesso alla rete.

```sh
node scripts/lab-benchmark.mjs
node scripts/lab-benchmark.mjs --daily > benchmark-daily.json
node scripts/lab-benchmark.mjs --write
```

La prima istruzione mostra i punteggi aggregati. La seconda salva il dettaglio per data, inclusi input, campione, previsioni, esito e diagnostica numerica. La terza rigenera il riepilogo per l’interfaccia in `src/ui/lab/benchmark.json`, arrotondato a sei decimali e privo di timestamp di esecuzione. Dopo aver modificato il motore o gli archivi, rigenerare il riepilogo prima della build e rivedere le tabelle.

Per ogni metrica, `score` è il punteggio medio. I campi `delta`, `lo`, `hi` sono calcolati rispetto a P per orario. Le sezioni `vsP09` e `vsBlack` usano rispettivamente P09 e Black come riferimento.
