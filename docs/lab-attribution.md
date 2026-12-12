# Contributo di dealer, CTA e vol control

La verifica si apre dopo il calcolo della P con flussi. Usa lo stesso [CSV dei flussi](lab-flow.md). Non richiede una nuova fonte. Le previsioni originali e i pesi 65/35 rimangono invariati.

## Confronti storici

A ogni cutoff il motore ricostruisce le sedute precedenti con esiti disponibili prima dell'istante di previsione. Calcola quattro distribuzioni sugli stessi percorsi.

| Variante | Segnali usati nella distanza tra analoghi |
|---|---|
| Completa | Dealer, CTA e vol control |
| Senza dealer | CTA e vol control |
| Senza CTA | Dealer e vol control |
| Senza vol control | Dealer e CTA |

La variante ridotta rimuove soltanto la coordinata corrispondente dalla distanza euclidea standardizzata. Le scale sono stimate solo sulle sedute precedenti disponibili. I pesi di similarità vengono rinormalizzati. Non si azzera il segnale di una singola seduta, perché uno zero sarebbe una stima neutrale effettiva.

Una data entra nel confronto se il modello completo e tutte e tre le varianti hanno supporto sufficiente. Si richiedono 60 sedute precedenti disponibili e almeno 20 analoghi effettivi per variante, prima della combinazione con la base storica. Restano i controlli comuni sui segnali osservati. Durante un replay vengono esclusi dal punteggio anche gli esiti pubblicati al cutoff del replay o dopo. La copertura è il rapporto tra date comuni e date candidate successive alle prime 60 sedute. Se la selezione scarta giornate estreme, i risultati possono essere poco rappresentativi.

Per ciascun segnale il punteggio è la **perdita del modello completo meno quella del modello che esclude il segnale**. Una differenza negativa indica un errore medio inferiore includendolo. Il CRPS valuta l'intera distribuzione dei rendimenti terminali, i due Brier la probabilità di chiudere sopra la soglia e la probabilità di toccarla. Le differenze sul campione comune possono differire da quelle del confronto tra modello completo e base storica.

Il grafico riporta la differenza di CRPS media progressiva in punti base. È consultabile anche da tastiera. Il valore finale coincide con la differenza media nella tabella. Non usare il grafico per selezionare retroattivamente il miglior periodo.

Da 30 date comuni, gli intervalli approssimati sulle differenze medie usano varianza HAC di Newey–West con pesi di Bartlett e ritardo `floor(4 (n/100)^(2/9))`. La correzione di Bonferroni usa il quantile normale `Φ⁻¹(1−0,05/18)` per nove intervalli bilaterali, tre segnali per tre perdite. L'obiettivo è una copertura congiunta nominale del 95% per questa verifica. La correzione riguarda il singolo cutoff e la soglia scelti, lasciando fuori eventuali altre prove dell'utente. Gli intervalli Brier sono inclusi nell'esportazione JSON. Campioni piccoli e cambi di regime possono limitare la precisione degli intervalli.

## Stima al cutoff

Se il CSV termina con una riga di previsione, le differenze di probabilità sono espresse in punti percentuali e quelle di rendimento medio in punti base. La distanza di Wasserstein di ordine uno è l'integrale della differenza assoluta fra le due funzioni di ripartizione dei rendimenti. È sempre non negativa e misura l'ampiezza dello spostamento della distribuzione, comprese le variazioni di forma con media invariata. Un segnale che sposta molto la stima può anche peggiorarne la precisione storica.

Il numero di analoghi effettivi della variante ridotta è il reciproco della somma dei quadrati dei pesi di similarità normalizzati. Una variante con supporto insufficiente al cutoff resta vuota. Le altre stime valide al cutoff rimangono visibili.

I tre contributi possono sovrapporsi, soprattutto per segnali correlati. Non sono additivi. Non rappresentano la quantità effettivamente negoziata e non identificano un impatto causale sul prezzo. Verificare su un periodo separato le eventuali modifiche ai pesi.

## Riproducibilità

Nel JSON esportato, `attribution.readings` contiene gli effetti al cutoff e i confronti delle tre perdite. Le chiavi `without` e `full` sono medie sul campione comune. Le variazioni e i CRPS usano rendimenti decimali prima della conversione per il display. In `attribution.history` ogni riga conserva le tre differenze giornaliere di CRPS. Le esclusioni sono verificate tramite `skippedBase`, `skippedReduced` e `excluded`.

Il comando `node --test tests/attribution.mjs tests/flow.mjs tests/audit-reports.mjs` controlla la formula su distribuzioni a due valori, il confronto appaiato, le esclusioni, le date di disponibilità e l'esportazione. I segnali delle prove sono costruiti per verificare il software. Per misurare il valore informativo reale occorre uno storico verificato di tutti e tre i flussi.
