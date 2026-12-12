# Copertura dinamica SPXW

## Perimetro e dati

Il laboratorio riceve posizioni **con segno** e confronta due politiche di copertura sugli stessi percorsi simulati. Il portafoglio descrive una sola scadenza SPXW europea cash-settled. Tutte le righe condividono lo spot, il forward, l'orario iniziale e il tempo alla scadenza configurati nel simulatore. Verificare che coincidano con quelli delle posizioni. Con dati d'esempio anche il risultato è dimostrativo. Per simulare un dealer occorrono posizioni stimate dalla sua prospettiva. Open interest, volumi e file di greche aggregate da soli non identificano il relativo portafoglio.

Il CSV contiene quattro colonne. Si possono usare virgola, tabulazione o punto e virgola. Per la virgola decimale scegliere gli ultimi due separatori. Il modello seguente rappresenta uno straddle corto da un contratto per gamba.

```csv
strike,side,qty,iv
6000,C,-1,0.20
6000,P,-1,0.20
```

| Campo | Valore |
|---|---|
| strike | Strike SPX positivo in punti indice |
| side | C o CALL per call, P o PUT per put |
| qty | Contratti interi, positivi se acquistati e negativi se venduti |
| iv | Volatilità implicita annualizzata in formato decimale, ad esempio 0.18 per il 18% |

La simulazione gira nel browser, senza trasferire il portafoglio a un server né inviare ordini. Ogni esecuzione riaddestra la rete. Il seed riproduce le estrazioni e la sequenza di addestramento sullo stesso motore di calcolo. Le modifiche ai parametri richiedono un nuovo calcolo.

## Prezzo e greche

Si usa il prezzo Black-Scholes con tasso continuo pari a `log(F/S₀)/T`, dividendi nulli e durata ACT/365. Trattare il carry netto come tasso di finanziamento è una semplificazione, particolarmente sensibile sul lungo periodo. L'IV di ogni gamba viene moltiplicata per il rapporto tra volatilità istantanea simulata e volatilità istantanea iniziale, con un minimo tecnico di 0,000001. Questa approssimazione mantiene la forma relativa dello smile per strike. Durante lo scenario non avviene una nuova calibrazione alle quotazioni future.

Si ricalcolano per ogni gamba, percorso e intervallo temporale il valore, il delta, il gamma, la vanna e il charm, aggregati con il segno e la quantità del portafoglio. I valori iniziali e quelli del percorso di esempio restano disponibili anche per singola gamba. Il valore delle opzioni è espresso in punti per contratto, sommati per quantità. Le sensibilità misurano il delta in equivalenti SPX, il gamma per punto SPX, la vanna per punto percentuale di IV e il charm per giorno di calendario trascorso. La domanda di copertura si ottiene dal delta ricalcolato integralmente. A scadenza il pagamento è il valore intrinseco e tutte le esposizioni vengono azzerate.

Una unità di copertura rappresenta 100 USD per punto di movimento dell'indice. È un'esposizione sintetica frazionabile. Per tradurla in futures reali servono rapporto fra indici, base, scadenze, tagli minimi, margini e costi effettivi. Una domanda positiva indica un acquisto. Il primo intervallo include l'apertura della posizione, l'ultimo la liquidazione obbligatoria. La serie media aggrega i percorsi di test e può nascondere flussi rilevanti di segno opposto. L'esempio singolo è il primo percorso del test, scelto in anticipo.

## Politiche, costi e rischio

La prima politica punta al delta netto nullo. La seconda usa una rete neurale con due strati nascosti di 8 e 4 unità tanh, uscita tanh e 97 parametri. Le sei variabili disponibili al momento della decisione includono rendimento logaritmico normalizzato, shock di volatilità, radice del tempo residuo relativo, delta, gamma scalato e copertura precedente. L'uscita corregge la copertura delta fino a un quarto dei contratti lordi in entrambe le direzioni. Entrambe le politiche rispettano identici limiti di esposizione e di variazione per passo. I limiti predefiniti sono rispettivamente una e due volte i contratti lordi. L'obbligo di chiusura a scadenza prevale sul limite di variazione.

Il P&L include il payoff finale scontato meno il valore iniziale, il guadagno sulle esposizioni durante i rispettivi intervalli e i costi per ogni variazione della copertura, incluse apertura e chiusura. In unità monetarie attualizzate la componente di trading è la somma di `100 × posizione_t × (S_scontato(t+1) − S_scontato(t))`. Costi e slippage sono calcolati sul nozionale assoluto di ogni variazione. Il costo in punti base per eseguito è `costBps + impactBps × |quantità negoziata| / 1000`. La direzione riportata per lo slippage è quella della transazione, mentre il costo è sempre dedotto dal P&L.

La rete parte dalla regola delta. L'addestramento usa retropropagazione nel tempo e Adam, con lotti fino a otto coppie antitetiche. L'obiettivo medio è `P&L² + 0,05 × costi` dopo aver normalizzato entrambi i termini monetari per `100 × contratti lordi × spot × max(volatilità iniziale × √T, 0,0001)`. Il P&L comprende già i costi. La penalizzazione aggiuntiva scoraggia il turnover. L'obiettivo riguarda l'errore di copertura, senza ottimizzazione diretta dell'Expected Shortfall.

Il campione viene diviso mantenendo insieme i due membri di ogni coppia antitetica. Circa il 60% serve per addestrare la rete e il 15% per scegliere l'epoca con perdita minima. Per contenere memoria e latenza l'addestramento usa fino a 768 percorsi e 49.152 intervalli totali, la selezione fino a 192 percorsi e 12.288 intervalli. Tutte le coppie rimanenti sono riservate al test finale. A parità di numero di percorsi, modificare soltanto gli esiti di test non può alterare i pesi della rete.

Il P&L medio, la deviazione standard, l'RMSE rispetto a zero, i costi, il VaR e l'Expected Shortfall sono in USD attualizzati. Il turnover è il totale medio delle quantità assolute scambiate. VaR ed ES usano le perdite, pari all'opposto del P&L. L'ES al 95% media il 5% dei risultati peggiori, con peso frazionario sull'ultima osservazione. Con meno di 400 percorsi di test la coda comprende meno di 20 percorsi, inoltre le coppie antitetiche generano dipendenza. Il test copre nuovi percorsi del medesimo simulatore sotto Q. La trasferibilità a esiti reali sotto P richiede un'ulteriore verifica storica con prezzi e costi di esecuzione osservati.

Il confronto appaiato riporta le differenze rete meno delta per RMSE, costo medio e P&L medio. Per almeno 30 coppie si calcola un intervallo indicativo al 95% con errore standard jackknife, escludendo una coppia antitetica per volta su entrambe le politiche. L'approssimazione normale descrive soltanto la variabilità Monte Carlo, condizionata ai pesi appresi, al modello e ai suoi parametri. L'intervallo non considera il rischio di modello, la variabilità fra addestramenti né la selezione fra molteplici esperimenti.

## Scenario di impatto permanente

Il parametro opzionale `moveBps` modifica solo lo scenario separato di impatto. A ogni istante intermedio si calcola la transazione richiesta dalla copertura delta sullo spot già alterato. Per 1.000 unità SPX negoziate si applicano dal passo seguente `moveBps` punti base di spostamento logaritmico, con il segno del trade. Gli effetti si accumulano e le volatilità simulate restano invariate. Sono escluse l'apertura iniziale e la liquidazione finale. Un coefficiente nullo restituisce i percorsi originali. Il calcolo si interrompe oltre 100 punti base per 1.000 unità o se lo spostamento logaritmico cumulato supera 0,10 in valore assoluto.

La distribuzione modificata è uno stress test di sensibilità a un coefficiente ipotizzato. I risultati base di costo e rischio delle due strategie restano separati. La calibrazione empirica dell'impatto richiederebbe flussi con segno e orario, profondità e liquidità, controllo dei movimenti comuni e validazione cronologica indipendente.

## Verifiche

Da radice del repository eseguire `node tests/hedges.mjs`. Il test copre parità call-put con carry, prezzi e greche a differenze finite, commissioni, limiti, causalità dello stress, isolamento dei dati di test, riproducibilità e integrazione con Heston e rough Bergomi.
