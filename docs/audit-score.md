# Verifica di ES, decisioni e ricerca

## Verdetto sul campione

L’archivio distribuito contiene 60.028 finestre ES a cinque minuti, su 156 date dal 13 marzo al 16 novembre 2026. Si possono ricostruire 60.652 incrementi distinti di un minuto. Le 239.488 ripetizioni dovute alle sovrapposizioni risultano coerenti. Gli estremi di ciascuna finestra contengono le cinque chiusure osservate.

La scheda originaria dichiara 38.882 finestre di test. Le sei partizioni cronologiche applicate all’archivio disponibile ne identificano **38.880** su 101 sedute. Il secondo blocco contiene 6.928 righe anziché 6.929 e il quinto 6.927 anziché 6.928. Il 12 agosto e il 21 ottobre sono le sole date parziali in quei blocchi. In assenza della precedente estrazione grezza non si possono identificare con certezza le due righe a cui si riferiva il vecchio totale.

La build sostituisce solo il riepilogo di calibrazione con il replay verificato, mantenendo le serie giornaliere e i file originali. Nel secondo passaggio si valuta anche una sola origine ogni cinque minuti a partire dalle 09:30 ET. Restano 7.775 finestre di test prive di sovrapposizione temporale interna. Entrambi i test usano gli stessi modelli stimati su tutte le finestre dei soli giorni precedenti al blocco.

| Intervallo nominale | Copertura VIX pubblicata in origine | Copertura VIX ricalcolata | Copertura VIX su finestre disgiunte | Copertura di base ricalcolata |
|---|---:|---:|---:|---:|
| 90% | 89,7099% | 89,7145% | 89,4405% | 92,3200% |
| 80% | 79,5381% | 79,5422% | 78,9068% | 83,5802% |
| 50% | 50,5915% | 50,5967% | 49,5820% | 56,1034% |

Al 90%, condizionare sul VIX riduce la larghezza media da 65,81 a 56,51 tick. Lo score intervallare, che penalizza le osservazioni esterne oltre alla larghezza, migliora da 92,50 a 87,32 tick. La differenza a favore del modello VIX è 5,18 tick con intervallo bootstrap al 95% da 3,23 a 7,32 tick. Sulla griglia disgiunta la differenza è 4,70 tick, da 2,88 a 6,61. Questi punteggi non rappresentano un profitto di trading.

| Evento entro cinque minuti | Brier di base | Brier VIX |
|---|---:|---:|
| Salita di 8 tick | 0,243387 | 0,236952 |
| Discesa di 8 tick | 0,242811 | 0,236462 |
| Salita di 16 tick | 0,214670 | 0,204774 |
| Discesa di 16 tick | 0,217733 | 0,207612 |
| Salita di 32 tick | 0,080852 | 0,076941 |
| Discesa di 32 tick | 0,085968 | 0,082113 |

Il Brier è la media del quadrato della differenza fra probabilità ed esito binario. Valori minori sono migliori. I sei eventi usano gli estremi registrati. Il calcolo direzionale dello Scoreboard osserva invece le chiusure a un minuto e attribuisce il risultato al prezzo osservato, anche quando supera una barriera.

### Protocollo

- Prime 55 date per la stima iniziale. Si aggiungono 18 giorni alla volta e l’ultimo blocco ne usa 11. Le date non vengono ripetute nel test. I terzili VIX e tutti i quantili sono interpolati linearmente sulle righe del training. Un valore esattamente sulla soglia entra nel gruppo superiore. L’ultima soglia alta, ricalcolata sullo storico distribuito, vale 18,29 anziché 18,2967.
- L’intervallo centrale usa i quantili di coda simmetrici. Per un intervallo al 90% ogni tick esterno aggiunge 20 tick di penalità alla larghezza. La stima base usa tutte le righe precedenti al blocco. La stima condizionata usa il terzile corrispondente al VIX di origine.
- Il bootstrap ricampiona con reinserimento giornate intere per 4.000 repliche con seme fisso. Conserva la dipendenza intragiornaliera. La dipendenza fra giornate e l’incertezza della ristima dei modelli possono ampliare gli intervalli. Anche le finestre disgiunte possono essere correlate.
- L’archivio aggregato non permette di certificare la latenza effettiva del VIX, le revisioni dei dati, il roll del future o il prezzo di esecuzione. Il confronto non costituisce una validazione economica degli ordini né dei flussi istituzionali. Nella serie sono presenti interruzioni, tra cui la seconda parte di maggio. Le finestre non attraversano tali salti.

## Controlli temporali e numerici

**Scoreboard.** Il replay precedente applicava lo stesso filtro sul VIX scelto per l’analisi a tutte le origini storiche. Quel calcolo resta disponibile nel JSON come `fixed_vix_descriptive`. Il campo `rolling` e la riga cronologica dello Scoreboard ricostruiscono la banda attorno al VIX di ciascuna data di test. Per ogni data si richiedono almeno 25 sedute strettamente precedenti, alla stessa ora e nello stesso orizzonte. Si usano soltanto i prezzi incorporati per evitare di includere revisioni importate in seguito. Le stime per il giorno selezionato e il segnale di produzione mantengono le regole originali.

Nel caso del 16 novembre 2026, 09:45 ET, orizzonte 30 minuti, VIX ipotizzato 20 ± 2, target 16 tick, stop 12 e costo 1, il filtro descrittivo registra 19 origini. Il replay con VIX aggiornato a ogni seduta registra 93 origini e nessuna preferenza direzionale. Il test indipendente riesegue il motore originale con la data e il VIX di ognuna delle origini e verifica i conteggi e il risultato netto. La banda, l’orario, i costi e le barriere restano fissati dall’utente. Scelte ottimizzate a posteriori richiedono un’ulteriore verifica indipendente.

**HAR-RV.** L’interfaccia filtra già le barre tramite la data di disponibilità. Il metodo esposto `har(days,until)`, chiamato direttamente con una serie completa e un taglio storico, poteva però mostrare anche risultati successivi. La correzione esclude le origini future, le etichette ancora ignote e rifiuta origini duplicate o fuori ordine. Nel test sintetico di 95 righe con 70 note al taglio si ottengono 18 previsioni valutabili anziché 43. Una pubblicazione ritardata riduce il totale a 16. Il test verifica anche la formula QLIKE.

**Altre verifiche deterministiche.** Le prove usano casi analitici e dati sintetici dichiarati. Coprono CRPS e pinball entro e fuori supporto, inversione della CDF, VaR ed Expected Shortfall per call lunghe e corte con massa discreta del payoff, esclusione delle rettifiche future, ordine ambiguo di due barriere nella stessa barra, duplicati discordanti e rilasci PIT ritardati. Per i modelli sistematici includono calendario, CTA, leva, reset e varianza mobile. Per la fusione verificano su un regime VX controllato che il campione minimo limiti il cambio di segnale e che duplicati e sedute posteriori restino esclusi. La validità statistica della fusione con report di terzi dipende dalla disponibilità di edizioni storiche datate.

## Riproduzione

Dalla radice del progetto, con Node.js 22 o successivo e senza rete.

```sh
node scripts/audit-es.mjs
node tests/audit-score.mjs
```

Il primo comando emette il riepilogo completo. Il secondo verifica la corrispondenza con `docs/audit-es.json`, applica le correzioni alla copia in memoria e ripete i test. Dopo una modifica esplicita dell’archivio, `node scripts/audit-es.mjs --write` rigenera il riepilogo. La build controlla l’impronta dell’archivio con SHA-256 e interrompe la proiezione se la versione non corrisponde. I riferimenti dei test e le tabelle vanno riesaminati per ogni nuova edizione.
