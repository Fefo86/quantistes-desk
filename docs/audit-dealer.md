# Verifica dei flussi, dei percorsi e delle coperture

I collaudi riguardano il motore dealer di origine, le finestre ES a cinque minuti, le metriche scalping e le coperture simulate del simulatore. I controlli usano dati costruiti per conoscere in anticipo il risultato atteso. Non misurano il rendimento di una strategia, l'identità delle posizioni di mercato o il vantaggio predittivo di un flusso reale.

## Primo passaggio delle barriere

Nel motore precedente ogni soglia riceveva una propria estrazione casuale per la correzione fra due campioni. Target e stop venivano estratti ancora una volta. Si poteva così superare una barriera lontana prima della barriera vicina sullo stesso lato, oppure assegnare due tempi diversi a uno stesso prezzo. Aggiungere un livello cambiava anche le traiettorie successive a parità di seed.

Il test usa 1.000 percorsi con prezzo iniziale 100, esito terminale uniforme fra 99 e 102, 24 intervalli e seed 20261120. La griglia contiene appositamente soglie ravvicinate, due livelli duplicati su ciascun percorso, lo spot, il target 100,5 e lo stop 99,5.

| Percorsi con almeno un errore della categoria | Prima | Dopo |
|---|---:|---:|
| Prezzo ripetuto con primi passaggi discordanti | 430 | 0 |
| Ordine dei primi passaggi incompatibile con un percorso continuo | 94 | 0 |
| Classificazione target/stop diversa da quella ricostruita dai medesimi livelli | 60 | 0 |
| Primo tocco dello spot successivo all'origine | 1.000 | 0 |

Le categorie si sovrappongono. Queste frequenze dipendono dalla griglia di prova. Dopo la correzione, cambiando barriere e coefficienti di ponderazione si mantengono i medesimi percorsi e i medesimi primi passaggi per tutte le soglie in comune. Il confronto alla chiusura esattamente sul livello iniziale usa la coda superiore, coerentemente con la probabilità analitica e con l'indicatore di rialzo. Impostando a zero i due coefficienti, i pesi sono uniformi e la distribuzione di scenario riproduce le frequenze Monte Carlo di riferimento.

### Metodo e riscontro indipendente

Il ponte browniano tra due osservazioni è definito sui logaritmi del prezzo. Sottraendo il punto iniziale e dividendo per la deviazione standard dell'incremento, gli estremi sono 0 e `y`. La probabilità di superare una soglia superiore `h` è `exp(−2 h (h−y))`. La prima estrazione determina il massimo dell'intervallo. Per il minimo si usa una seconda estrazione condizionata a quel massimo. La funzione di ripartizione condizionata si ricava dalla derivata rispetto a `h` della probabilità di rimanere tra le due soglie, calcolata per immagini e divisa per la densità del massimo. Ogni barriera nella stessa cella condivide le due estrazioni. La serie si arresta oltre sei unità standard di margine e usa il limite di sopravvivenza trascurabile per larghezze inferiori a 0,25. Il tocco iniziale viene registrato al passo zero. Se target e stop sono entrambi raggiunti per la prima volta nello stesso intervallo il risultato resta ambiguo.

Il test numerico indipendente usa lo sviluppo in seni del nucleo del calore con bordi assorbenti, normalizzato per la densità di transizione libera. Su 25 configurazioni di estremi e intervalli, integrando la probabilità condizionata con 2.048 nodi equispaziati, lo scarto assoluto massimo di probabilità è 0,000235 per la permanenza fra le due barriere e 0,00000431 per la coda inferiore. Questi scarti includono l'errore di quadratura. Il controllo verifica la coerenza del modello di ponte assunto. La distribuzione Q terminale da sola lascia indeterminata la dinamica intraday.

Per gli stessi seed i risultati Monte Carlo possono variare rispetto alla versione precedente perché è cambiato il consumo dei numeri casuali. La funzione Q del desk e i prezzi e le posizioni importati rimangono invariati.

## Campi dealer

Con una griglia di cinque zeri il codice precedente identificava falsi picchi e flip di gamma. Il motore richiede adesso un cambio tra segni opposti. Un tratto esattamente nullo fra segni opposti vale un solo passaggio al centro dell'intervallo nullo. Un plateau di massimi assoluti conta una sola volta e deve superare entrambi i lati. Non si espongono pareti di esposizione nulla né dislivelli nulli. Si controllano anche la corrispondenza delle date fra gamma e charm, l'interpolazione lineare e il rifiuto di griglie con celle mancanti o ripetute.

## ES, inventario con segno e vincoli temporali

Il test considera una variazione ES di +2 punti in cinque minuti a base ES–SPX costante, gamma totale 5, vanna totale 6, charm totale 3 al minuto e pendenza IV di −0,05 punti di volatilità per punto SPX. Il ribilanciamento teorico vale −10 + 0,6 − 15 = **−24,4 equivalenti ES**. La somma per strike e la somma per minuto coincidono con questo valore. A coefficiente zero le masse dei corridoi restano identiche, dopo la ponderazione sommano a uno.

La lettura dello snapshot durante il rendering sovrascriveva il riferimento ES e il VIX impostati dall'utente dopo la selezione delle finestre. Ora l'arrivo di un nuovo snapshot aggiorna gli ingressi attraverso il gestore dedicato e i successivi ridisegni conservano il riferimento selezionato. L'allineamento temporale controlla anche la pubblicazione effettiva della ladder. Un dato ricevuto un secondo dopo il cutoff viene escluso. I pesi rimangono storici anche quando l'ultimo orario di negoziazione noto cade prima del termine dei cinque minuti. Per SPXW si usa il calendario quando la seduta e il fixing PM sono verificati. In mancanza di snapshot datato, la ladder resta utilizzabile per la sola analisi di sensibilità. Sono respinti spot non finiti, date di scadenza inesistenti e valori IV malformati.

La copertura ES a cinque minuti mantiene costanti le greche firmate iniziali durante lo shock. Il simulatore SPXW calcola invece la copertura ricostruendo le greche per gamba su ogni percorso simulato, secondo le ipotesi di [copertura dinamica](lab-hedges.md).

## Scalping

Il controllo usa 61 rilevazioni contigue su cinque strike e uno spot che avanza di un tick al minuto. Con gamma 4, vanna −6, charm normalizzato −3, shock spot +2, variazione IV −0,2 e un minuto trascorso il contributo totale è −6,2 equivalenti ES. Il gamma per tick vale −1. I contributi cumulati a 60 minuti valgono −60 per gamma e +149,5 per charm. Si verificano anche le conversioni da USD a equivalenti ES, la convenzione di segno sul tempo residuo, la pendenza a 15 minuti, la media dell'ora precedente e la proiezione lineare. I 16 casi di classificazione sono distinti e un ingresso nullo sospende la classificazione.

Una revisione disponibile dopo il cutoff resta esclusa. Due edizioni discordanti con stessa pubblicazione bloccano la lettura. Una lacuna nella serie impedisce il calcolo dei cumulati e del momentum interessati. Con snapshot scaduto la direzione è sospesa. I casi provati non hanno richiesto modifiche alle formule scalping.

## Riproduzione

- `node tests/audit-dealer.mjs` confronta il codice importato con la correzione applicata in fase di build da `scripts/correct-dealer.mjs`. La trasformazione si interrompe se un frammento atteso manca o compare più di una volta.
- `node tests/hedges.mjs` controlla parità put-call con carry, differenze finite delle greche, commissioni, limiti, segregazione dei percorsi di test, stress causale, intervalli appaiati e integrazione con i due simulatori del simulatore.
