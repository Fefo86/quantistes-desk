# Verifica delle probabilità e dei percorsi

Eseguire `node tests/audit-probability.mjs` e `node tests/bridge.mjs` dalla radice. I test operano sui file originali e sui motori trasformati da `scripts/correct-probability.mjs`, senza accesso a servizi esterni. Gli archivi originali rimangono invariati. Ogni correzione verifica che esista il blocco atteso prima di modificare il programma distribuito.

## Correzioni con riscontro numerico

| Verifica | Esito |
| --- | --- |
| Snapshot SPXW al cutoff | Nel test con un secondo gruppo di quote successivo di 1,5 s, il vecchio importatore P usava lo spot globale 7700 e i nuovi premi. La versione corretta seleziona soltanto i contratti disponibili alle 09:45 e usa lo spot 7400,81. |
| Sincronizzazione | Il passaggio di dati da P a CVI conserva i millisecondi, compresi quelli di un timestamp con offset UTC. Una barra già iniziata viene esclusa. Una quota delle 09:45:00,500 non costituisce un fixing delle 09:45:00. |
| Spot del sottostante | Un prezzo con data del giorno precedente e senza ora non eredita la freschezza della quotazione dell’opzione. Le catene prive di uno spot osservabile al cutoff sospendono il confronto. |
| Tocco di una barriera sulla griglia | Con spot di prova 6000 e 859 percorsi originali, i tocchi del livello 5985 passano da 515 a 517 e quelli del livello 6015 da 526 a 527. I risultati coincidono con il conteggio intero diretto. La precedente codifica Float32 rappresentava 0,0025 come 0,002499999944. Ora si usano Float64 e differenze rispetto allo spot. |
| Ordine dei tocchi | Una barriera coincidente con lo spot iniziale ha priorità su una toccata durante la prima barra. Due barriere distinte raggiunte nella stessa barra, senza ordine osservabile, restano ambigue. La proxy browniana di tocco al tempo iniziale è zero se il livello è diverso dallo spot. |

La sincronizzazione P aggiorna anche le quote quando cambia la revisione del Data Hub a parità di orario. I percorsi importati richiedono barre OHLC valide e minuti univoci. I riferimenti nativi Q vengono ammessi sullo stesso fixing della P intraday.

## Riproduzione delle metriche

- **Q e P statistica.** Sulla chain SPXW del 19 novembre 2026 la massa Q è 1,0000000000000002. Il test confronta le probabilità di coda con la derivata del prezzo di call e la densità con la derivata della CDF. Controlla il forward, i momenti dello scenario di entropia e l’identità dello scenario CRRA a parametro zero. Per il PIT il test sintetico usa 90 osservazioni e 50 valutazioni cronologiche, includendo controlli separati su pubblicazioni tardive, finestre sovrapposte, fuori supporto e duplicati incompatibili. È una prova del motore di calibrazione. La validità empirica della P risultante dipende dalla serie di fixing e dalle curve dell’utente.
- **P dinamica.** Un'implementazione indipendente ricostruisce le 30 combinazioni di sei eventi e cinque cutoff ET, su 220 date nel 2026, usando solo sedute strettamente precedenti alla previsione. I 60 Brier Score di riferimento e condizionati coincidono con quelli di `qt-dynamic-p-validation.json` alla precisione pubblicata. Le soglie in archivio riguardano il segno della variazione finale, la chiusura oltre ±0,25%, il tocco inclusivo di ±0,25% e la chiusura strettamente entro ±0,10%. Il pin del pannello operativo usa invece una distanza in punti configurabile.
- **P09.** La verifica ricostruisce i pesi e gli esiti di 145 previsioni con almeno 75 sedute anteriori. Il Brier della direzione di chiusura è 0,251927. Per i tocchi a ±0,50% i punteggi condizionati operativi di 0,196839 in salita e 0,211566 in discesa coincidono con il ricalcolo indipendente sui percorsi disponibili. Il vecchio riepilogo statico nell’archivio riporta rispettivamente 0,196756 e 0,211669. La causa esatta dello scarto non è identificabile dagli aggregati disponibili. Il pannello e l’esportazione usano il ricalcolo sui percorsi quantizzati, limitato alle date precedenti al cutoff.
- **ES.** Il controllo su 60.028 finestre verifica che gli estremi osservati comprendano i cinque prezzi al minuto. Il test separato su 133 sedute precedenti al 15 ottobre, con partenza alle 10:05 ET, conferma le frequenze di primo passaggio e fine finestra a +4 punti da chiusure al minuto. I due tipi di monitoraggio possono dare risultati diversi. Le finestre sovrapposte non rappresentano osservazioni indipendenti.

La riproduzione delle metriche conferma la coerenza dei calcoli alle definizioni specificate. Non dimostra un vantaggio economico, la qualità di un feed futuro o l’efficacia dei flussi dei dealer come predittori.
