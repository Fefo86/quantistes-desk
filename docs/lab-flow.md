# P condizionata ai flussi su SPX

Il laboratorio confronta due distribuzioni empiriche sulle stesse sedute SPX. La prima attribuisce lo stesso peso a ciascun percorso disponibile. La seconda aumenta il peso dei percorsi con segnali di flusso simili a quelli conosciuti al momento della previsione. Il confronto isola il contributo dei tre segnali rispetto alla frequenza storica per orario. La P dinamica originale del desk e la distribuzione Q rimangono invariate.

Il calcolo avviene localmente e richiede un archivio storico dei segnali. Il file dei prezzi incorporato contiene le barre SPX. L'esempio dealer del desk contiene giornate diverse riallineate per una dimostrazione e viene escluso. Per misurare la capacità predittiva servono stime contemporanee documentate dei tre flussi e prezzi successivi della stessa seduta.

## Preparare il CSV

Usare una riga per seduta regolare, in ordine crescente, con cutoff comune fra le 09:45 e le 15:59 di New York. Escludere festività, chiusure anticipate e giornate con barre mancanti. Il controllo automatico respinge i fine settimana. Il calendario delle chiusure eccezionali resta a carico della fonte. Gli orari sono ISO 8601 con offset o Z, per esempio `2026-07-01T10:30:00-04:00` oppure `2026-01-05T10:30:00-05:00`. Il programma considera il cambio dell'ora di New York.

| Campo | Valore atteso |
|---|---|
| `cutoff` | Minuto esatto della previsione. Ad esempio le 10:30 ET. |
| `observed_at` | Ora di osservazione dello snapshot congiunto. Massimo cinque minuti prima del cutoff. |
| `available_at` | Istante in cui tutti i segnali sono diventati disponibili. Deve cadere fra osservazione e cutoff. |
| `spot` | SPX al cutoff, prima delle barre da prevedere. |
| `dealer` | Flusso netto di copertura atteso dei dealer sull'orizzonte residuo. |
| `cta` | Flusso netto atteso dei CTA sullo stesso orizzonte. |
| `vol_control` | Flusso netto atteso dei fondi a volatilità obiettivo. |
| `released_at` | Prima disponibilità del percorso completo, dalle 16:00 ET in poi. |
| `path` | Barre successive al cutoff fino alla chiusura o valore `archive` per riutilizzare i prezzi incorporati. |

I tre flussi hanno segno positivo per acquisti, negativo per vendite. Ogni colonna può avere una propria unità, mantenuta costante nel tempo. Ad esempio si possono usare contratti ES equivalenti o milioni di dollari equivalenti di esposizione SPX. Uno zero rappresenta una stima neutrale effettiva. Un valore mancante interrompe il calcolo. Una gamma netta da sola richiede prima una trasformazione in domanda di copertura coerente con lo scenario adottato. Usare stime disponibili nel momento storico della previsione, evitando realizzazioni future o revisioni successive. L'applicazione controlla la sequenza degli orari dichiarati. La provenienza e la metodologia di ogni segnale richiedono una verifica separata.

- La prima riga del CSV va ottenuta dal modello. Sono ammessi virgola, punto e virgola e tabulazione. Usare il punto decimale se il separatore è la virgola.
- Il modello basato sull'archivio compila date, spot e `archive`. Per ciascuna riga completare gli orari, i tre segnali e la disponibilità degli esiti. Rimuovere le righe prive di osservazioni documentate. Lo spot di archivio viene controllato con tolleranza di 0,05 punti.
- Per percorsi esterni, usare prezzi SPX in punti. Da un cutoff alle 15:57 ET una sequenza al minuto di esempio è `5998:6003:6001|6000:6005:6004|5999:6004:6000`. Ogni barra è minimo, massimo e chiusura. In alternativa `6001|6004|6000` fornisce solo le chiusure. In questo caso il tocco può essere sottostimato. Tutte le sedute devono condividere numero, frequenza e formato di barre. L'archivio utilizza barre al minuto.
- Per generare una previsione, aggiungere una sola riga finale con segnali e spot, lasciando vuoti sia `released_at` sia `path`. Una previsione riferita a più di cinque minuti fa viene contrassegnata come storica. Un CSV con tutti gli esiti consente il solo test storico.
- Il limite è 2.500 sedute e 20 milioni di caratteri. Si richiedono almeno 60 sedute complete. Per un intervallo di confidenza sono necessarie almeno 30 previsioni valutabili aggiuntive.

## Calcolo e controlli

Per ogni seduta si usano solo righe precedenti la cui disponibilità dell'esito precede strettamente il cutoff. Standardizziamo separatamente le tre variabili tramite la deviazione standard campionaria sullo storico disponibile, ricalcolata ogni volta. Per una distanza euclidea standardizzata al quadrato `d²` il peso locale è proporzionale a `exp(-d²/2)`. Con `N` precedenti e pesi locali già normalizzati `k_i`, il peso finale è `0,65/N + 0,35 k_i`. La quota storica riduce la variabilità della previsione. Questi parametri costituiscono ipotesi di ricerca fissate a priori.

Si sospende la stima con colonna costante, segnale distante oltre quattro deviazioni standard dalla media storica o meno di 20 analoghi effettivi. La numerosità effettiva è il reciproco della somma dei quadrati dei pesi normalizzati e viene controllata prima della combinazione con la quota storica. Entrambi i modelli sono poi valutati sulle sole date per cui la stima era possibile. La quota esclusa è importante, in particolare nelle sedute estreme.

La barriera è una distanza relativa allo spot iniziale. Il segno indica la direzione del tocco. Per esempio `-0.0025` indica una discesa dello 0,25%. La chiusura indica sempre il superamento stretto della soglia verso l'alto. L'uguaglianza vale come tocco. La distribuzione dei rendimenti e i percorsi adottano rendimenti semplici rispetto allo spot del giorno, con uno zero iniziale.

## Lettura dei risultati

- Il punteggio di Brier misura l'errore quadratico delle probabilità per chiusura e tocco.
- Il CRPS misura l'errore sull'intera distribuzione dei rendimenti terminali, espresso in rendimenti decimali.
- La differenza fra punteggio condizionato e punteggio di base è favorevole ai flussi quando è negativa. L'intervallo approssimato al 95% della differenza media appaiata usa Newey–West con pesi di Bartlett e ritardo `floor(4 (n/100)^(2/9))`. Viene mostrato da 30 sedute valutabili. Se comprende lo zero, i dati restano compatibili con un vantaggio nullo.
- Scegliere orario, orizzonte, segnali e barriera prima di valutare il campione. Ripetere molte prove e conservare soltanto la migliore altera il significato degli intervalli. Confermare i risultati su un altro periodo. La relazione è predittiva e osservazionale. Restano da verificare separatamente impatto causale, costi e profittabilità.

Il modulo esporta `QLFlow.parse(csv)`, `QLFlow.template()`, `QLFlow.archiveTemplate(days, cutoff)` e `QLFlow.run(rows, {days, barrier})`. Il comando `node --test tests/flow.mjs` controlla cronologia, recupero dei prezzi, probabilità, esclusioni, confronto fuori campione e CRPS con segnali costruiti esclusivamente per i test.
