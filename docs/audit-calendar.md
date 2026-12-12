# Calendario SPXW e cutoff 2026

Il comando `node tests/audit-calendar.mjs` controlla il calendario PM e la conversione degli orari su tutti i 365 giorni del 2026. Non richiede connessioni esterne. Gli orari riguardano il fixing dell’indice per SPXW PM. L’ultima negoziazione di altri contratti può seguire orari diversi.

## Fonti e limiti

La tabella di riferimento locale è in `desk/terminal/desk-calendar.js`, che rimanda agli [orari Cboe](https://www.cboe.com/about/hours/us-options) e alle [specifiche SPX e SPXW](https://www.cboe.com/tradable-products/sp-500/spx-options/spx-specifications/). Il test usa un elenco di festività fissato separatamente e calcola i timestamp UTC attesi con le date di cambio dell’ora USA e UE del 2026. Il controllo offline verifica la coerenza interna e non sostituisce una verifica di variazioni straordinarie pubblicate dalla borsa.

Gli archivi di prezzi SPX e opzioni SPXW coincidono, giorno per giorno, con le sedute attese nei rispettivi intervalli. Le 220 sedute cash terminano il 16 novembre e i 224 snapshot di opzioni il 20 novembre. I dati incorporati non coprono le due sedute ridotte di fine anno. Per queste date il riscontro è fra calendario, orologi e procedura di importazione del desk.

## Esito

- Il 2026 comprende 251 sedute, di cui 249 ordinarie e due con fixing alle 13:00 ET. Sono escluse dieci festività infrasettimanali oltre ai fine settimana.
- Dal 9 al 27 marzo e dal 26 al 30 ottobre ci sono 20 sedute in cui le 16:00 a New York corrispondono alle 21:00 a Roma. Nelle altre sedute ordinarie corrispondono alle 22:00.
- Il 27 novembre e il 24 dicembre le 13:00 ET corrispondono alle 18:00 UTC e alle 19:00 a Roma. Il passaggio dal modulo P al Data Hub usa ora il fixing da calendario anche per il target. In passato imponeva le 16:00. La P basata sulle sedute complete resta sospesa e le date senza fixing vengono respinte.
- Il millisecondo precedente al fixing appartiene alla seduta corrente. Al fixing esatto il calendario passa alla prossima seduta. Sono inclusi i salti di Pasqua, Independence Day, Thanksgiving e Natale.
- Il parser CVI rifiuta l’ora locale inesistente nel passaggio di marzo e quella ambigua nel cambio di novembre. Il test distingue le due occorrenze delle 01:30 a New York quando sono indicati gli offset UTC espliciti.
