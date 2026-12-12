# Sorgenti per simulazioni e coperture

Il modulo `desk/lab/bridge.js` legge il Data Hub e gli archivi locali. Non richiama fornitori esterni, non cambia i parametri del desk e non modifica il modello P selezionato. Ricalcola il replay in uno spazio di lavoro separato.

## Data Hub

Usa una chain SPXW, calcola i livelli e seleziona il Data Hub come sorgente in Distribuzioni Q/P. La curva deve avere il certificato CVI, un insieme di prezzi ammissibili e l’audit di Q superato. Lo spot è la mediana dei prezzi del sottostante disponibili al cutoff fra le quote selezionate, filtrati per età. Il valore di settlement inserito manualmente non sostituisce uno spot mancante.

La distribuzione Q corrisponde al fixing della chain. I livelli trasformati per un orizzonte diverso non entrano nel confronto. Per il fit sulla curva certificata si campionano fino a 17 strike della calibrazione, vicini a una griglia di ±2 deviazioni standard nello spazio del logaritmo del rapporto strike/forward. Ogni IV è ricavata dalla varianza totale del mark al suo strike.

P appare nel confronto solo se coincidono data, minuto esatto, scadenza SPXW dello stesso giorno, fixing alle 16:00 ET, orizzonte e spot entro 0,01 punti. Sono richiesti pesi normalizzati e percorsi storici datati, completi, in ordine cronologico e anteriori alla seduta. La P09 viene esclusa se il file contiene quote della scadenza con timestamp successivo al cutoff, perché le caratteristiche del modulo storico potrebbero averle incluse.

## Replay alle 09:45 ET

La selezione iniziale dell’archivio è il 19 novembre 2026, una seduta ordinaria con mark CVI disponibile. Nel file locale `qt-physical-data` sono presenti 224 snapshot di opzioni del 2026 e 220 percorsi con esito. Lo snapshot contiene strike, bid e ask al cutoff aggregato. I timestamp dei singoli contratti e un tasso archivistico specifico non sono disponibili. Si usa il cutoff comune delle 09:45 ET e si assume tasso zero.

Il replay applica i controlli CVI del desk ai bid e ask. Se un controllo fallisce, Q resta assente. Le simulazioni esplorative possono usare le IV dai mid OTM, il forward stimato e la volatilità ATM archiviata, con un avviso. Ad esempio il 20 novembre 2026 non supera il controllo di convessità.

Il modello P09 usa solo percorsi con esito noto di sedute precedenti. Servono almeno 75 sedute. Il peso di ogni percorso combina prossimità alla scala dello straddle e agli skew a 25 e 10 delta con una componente equiponderata. I coefficienti sono quelli dell’archivio e del motore P09. Il rendimento terminale è quello non arrotondato quando disponibile. Nessun prezzo successivo al cutoff della seduta analizzata entra nel calcolo.

## Varianza realizzata e Hurst

L’archivio SPX di base contiene 859 sedute con 375 barre da un minuto dalle 09:45 alle 15:59 ET. Le ulteriori sedute valide caricate nel modulo P dinamica vengono incluse. Si usano solo sedute strettamente precedenti alla data scelta. La varianza realizzata di ciascuna seduta somma i quadrati di 75 rendimenti logaritmici consecutivi a cinque minuti, partendo dal prezzo di apertura della prima barra. Gli intervalli overnight e i primi quindici minuti di mercato sono esclusi. La stima di H è diagnostica e può essere sensibile al campionamento, al rumore dei prezzi e al periodo osservato.

## Flussi e provenienza

Per il Data Hub la proprietà `context` può esporre le greche aggregate per strike della ladder SPXW firmata, se identificata come dealer, contemporanea, disponibile e coerente con lo spot. Può includere anche i flussi CTA e vol control pubblicati in USD nel pannello sistematico, verificati manualmente e datati al cutoff del giorno. Questi riferimenti sono separati dai dati per l’apprendimento. Dalle greche non si ricavano quantità univoche per call e put, e i valori riportati in documenti con orizzonti diversi non formano automaticamente una serie intraday omogenea. Il campione demo del desk combina date diverse e non entra nella P condizionata.

## Controlli riproducibili

Esegui `node tests/bridge.mjs` dalla radice. Il test esegue il motore CVI originale e confronta pesi, minimi, massimi e chiusure della P09 con il calcolo nativo. Verifica isolamento dello stato, varianza realizzata, esclusione dei dati futuri, rifiuto dei mark non validi e separazione della P non allineata.
