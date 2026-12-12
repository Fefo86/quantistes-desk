# Distribuzioni, flussi e premi SPXW

## Routine di lettura

Premi **Ctrl K** o **⌘ K**, digita il comando e premi Invio. La stella salva lo strumento. Con **Indice ↓** o con **#** puoi saltare a un grafico o a una tabella della vista. Preferiti e strumenti recenti conservano solo gli identificativi in questo browser. I collegamenti qui sotto richiedono l’accesso al desk.

1. In [DIST](https://desk.quantistes.pro/#/path/distributions) scegli una seduta in archivio oppure importa la chain SPXW dal Data Hub, controlla il riferimento e calcola i livelli. Verifica ora di New York, scadenza, spot e provenienza. Il riferimento manuale permette scenari anche se manca uno spot contemporaneo. In quel caso il confronto con P è sospeso.
2. Inserisci il livello come distanza percentuale dallo spot e premi **Simula**. Il primo grafico alterna distribuzione dei rendimenti, probabilità di chiudere oltre ogni soglia e differenze rispetto a Q. La barra sopra il grafico valuta il livello scelto direttamente. Un valore di +3 pp significa tre punti percentuali di probabilità in più.
3. Nel secondo grafico scegli prezzi, rendimenti o primo tocco. La fascia centrale dal 5° al 95° percentile è calcolata in ogni istante separatamente. La probabilità di restare nella fascia per tutta la seduta può essere inferiore al 90%. Una distribuzione terminale Q da sola non determina il primo tocco. Per i percorsi a un minuto sono disponibili fino a 375 intervalli. Le simulazioni hanno il passo scelto nel modulo.
4. Con **#payoff** raggiungi i contratti. Sono ammessi solo bid e ask positivi, ordinati, con data e orario compatibili. Scegli call o put, strike, verso e costi totali in dollari. I costi vuoti valgono zero. Seleziona un contratto vicino allo spot per avere più osservazioni su entrambi i lati dello strike.
5. In [HIST](https://desk.quantistes.pro/#/path/history) confronta Q e P09 sulle stesse sedute. Cambia la metrica o passa alla media mobile a 20 sedute. Il CSV comprende anche le esclusioni.

## Cosa misura ogni confronto

| Stima | Interpretazione e limiti |
| --- | --- |
| Q | Distribuzione implicita in un mark CVI che ha superato i controlli del desk. Serve per il pricing. Può incorporare premi per il rischio. |
| P del desk | Distribuzione empirica condizionata ai dati disponibili al momento della previsione. Dipende da storico, regime e numerosità effettiva. |
| P con flussi | Ripesa lo storico sincronizzato di dealer, CTA e vol control. Il confronto con la base del CSV isola l’effetto della ponderazione a parità di sedute. |
| P − Q | Divergenza fra stime. Anche uno scarto ampio può essere assorbito dal premio, dallo spread e dai costi. |

### Premi, costi e rischio

Il desk sconta il payoff di ogni scenario alla data di osservazione. Sottrae l’ask per l’acquisto, oppure sottrae il payoff dal bid per la vendita. Moltiplica per 100 USD a punto e sottrae i costi per contratto. La probabilità di utile somma i pesi degli scenari con risultato strettamente positivo. Pareggio e perdita massima teorica derivano dai termini del contratto, con SPX maggiore o uguale a zero. La perdita potenziale di una call venduta scoperta è illimitata.

Con meno di 10 osservazioni effettive oltre lo strike nella direzione del payoff, la vista sospende risultato medio e probabilità di utile. È una precauzione di lettura. Il JSON conserva le statistiche empiriche e il flag `thinTail`. Le stime escludono margini, coperture e slippage ulteriore. Le quote in archivio hanno un orario comune, un tasso assunto nullo e nessuna garanzia di esecuzione.

## Collegare i flussi

In [PFLOW](https://desk.quantistes.pro/#/dealer/flow-paths) scarica il modello con gli spot SPX, completa le misure e gli orari di osservazione e pubblicazione. Occorrono almeno 60 sedute complete e 20 analoghi effettivi. La previsione richiede una riga finale senza esito. Puoi usare il file per validare anche solo lo storico. Il desk non ricostruisce i flussi mancanti dai prezzi.

Per sovrapporre i risultati in DIST servono la stessa seduta, lo stesso istante, lo stesso spot entro 0,01 punti, lo stesso livello relativo e il fixing SPXW delle 16:00 ET della seduta. Alle 09:45 puoi aprire la relativa seduta di archivio da PFLOW. Con altre ore usa il Data Hub. Una distanza di Wasserstein elevata indica che la distribuzione cambia sensibilmente. Per capire se migliora, controlla gli errori successivi quando si esclude a turno ciascun segnale.

- [Formato del CSV e stima di P](lab-flow.md)
- [Contributi individuali e intervalli simultanei](lab-attribution.md)
- [TERM · concentrazione della varianza fra scadenze](term-monitor.md)
- [LAD · stress del ribilanciamento per strike](dealer-stress.md)

## Leggere i grafici

Nei grafici delle analisi integrate, **Focus** amplia la vista. Seleziona una serie dalla legenda per isolarla o riattivarla. Usa le frecce per esplorare i campioni, Invio per fissare il punto, + e − per lo zoom fino a 16× dove i campioni lo consentono, 0 per ripristinare la scala. Nei grafici nativi compatibili, **MIRA** attiva il mirino. Gli strumenti dipendono dal tipo di grafico. Le letture numeriche usano gli assi o le serie disponibili.

## Evidenza disponibile

- Il [confronto Q e P09](replay-qp.md) copre 125 sedute ammesse su 145. Il CRPS medio è 29,340 pb per Q e 29,453 per P09. L’intervallo al 95% della differenza comprende zero. Il test riguarda la chiusura approssimata dall’ultima barra SPX delle 15:59 ET.
- In [DYN](https://desk.quantistes.pro/#/path/dynamic-p), RV5 classifica la volatilità realizzata con barre SPX a un minuto dalle 09:45 alle 14:30 o alle 15:30 ET e una chain 0DTE coerente. Nello [studio esplorativo su 220 sedute](audit-rv-signal.md), soltanto il tocco di −0,25% dalle 14:30 mostra un miglioramento significativo rispetto al modello orario dopo 12 confronti. Nessun vantaggio conclusivo sul modello per percorso. I pesi operativi rimangono invariati.
- La verifica dei flussi reali dipende dagli archivi forniti. Le prove con dati simulati verificano il funzionamento, senza misurare profitti o capacità predittiva reale.
