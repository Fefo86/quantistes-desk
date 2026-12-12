# Verifica dei motori di volatilità

Eseguire `node tests/audit-vol.mjs` e `node tests/vol.mjs` dalla radice del progetto. Il primo test carica i motori originali e quelli corretti in due ambienti JavaScript separati. Le correzioni si applicano in fase di assemblaggio con `scripts/correct-vol.mjs`. Ogni sostituzione richiede una corrispondenza univoca nel sorgente importato. I test rifiutano anche un frammento mancante o duplicato. Nessuna modifica ai dati storici.

## Risultati delle correzioni

| Caso sintetico | Risultato originale | Risultato dopo la correzione |
|---|---|---|
| Q sopra strike nella superficie CVI, un minuto al fixing, IV piatta 16%, log(K/F) pari a una deviazione standard | 16,6742805% | 15,8628555%, uguale al valore Black |
| Intervallo 6–8 gennaio con il 7 gennaio esplicitamente sospeso | CVI, SSVI e Smooth restituivano ancora una varianza forward positiva | Tutti restituiscono valore indisponibile ed escludono l’intervallo |
| SSVI con almeno un prezzo fuori spread | Il singolo punto poteva portare lo stato `CERTIFIED_MARK` pur con modello di solo confronto | Stato `BENCHMARK_ONLY` e pricing disabilitato |
| Curva con forward variato di 35 punti rispetto al contesto firmato numericamente | Il controllo iniziale accettava la curva | Superficie sospesa per contesto incompatibile |
| Put profondamente OTM in estrapolazione | Prezzo zero per sottrazione in SSVI, IV a volte indisponibile in Smooth | Calcolo diretto del premio OTM, mantenendo il divieto di pricing nelle ali |
| Ora ripetuta di New York, 1 novembre 2026 alle 01:30 con scarto −05:00 | Il motore storico interpretava le 05:30 UTC, sovrapponendo due osservazioni | Ora corretta 06:30 UTC, distinta dalle 05:30 UTC. Scarto obbligatorio per l’ora locale ambigua |
| Prezzo unitario, F e K a 100, D a 1, lato opzione sconosciuto | Varianza implicita 0,015625 | Input respinto |

Il primo caso riguarda la sonda della superficie multiscadenza. La legge Q utilizzata per i livelli della singola scadenza forniva già il risultato analitico. Lo scarto sul caso di prova era circa **0,81 punti percentuali**. Con scadenze molto brevi l’incremento fisso in strike scelto per approssimare la derivata del prezzo copriva una quota rilevante della dispersione residua.

Per k = log(K/F) e varianza totale w, il calcolo usa d₂ = −k/√w − √w/2 e la formula

    Q(S_T > K) = Φ(d₂) − φ(d₂) · w′(k) / (2√w).

CVI usa la stessa combinazione temporale affine dei prezzi normalizzati per le probabilità digitali delle scadenze adiacenti. SSVI usa la derivata analitica della propria smile. Smooth applica integralmente lo stesso kernel triangolare ai valori delle digitali. Queste operazioni sono valide perché i pesi dipendono dal tempo, a parità di strike normalizzato. C-FLEX dispone già della derivata dei polinomi di Bernstein.

## Controlli riproducibili

- **Black e sensibilità.** Confronto del premio e di 18 derivate con valori indipendenti calcolati a 45 cifre decimali tramite `mpmath.diff` sulla formula Black. F = 6030, K = 6110, D = 0,993, T = 0,1, σ = 0,22. Per il passaggio di un giorno si applica −∂/∂T diviso 365 a forward e sconto fissi. Inclusi Vanna, Charm, Vomma, Speed, Snap e derivate miste. Controllate anche parità put-call e inversione della varianza su 35 combinazioni di moneyness e deviazione standard.
- **Parità e limiti.** Recuperati forward 6020 e sconto exp(−0,039 × 30/365) da bid e ask simulati. Controllati 23 intervalli di digitale e 16 limiti di quantile contro la legge generatrice. Verificati trattamento di prezzi futuri, scaduti o discordanti, book incompatibile e ambiguità dell’ora legale di New York.
- **Orologio del mercato.** Verificati CSV opzioni e barre OHLC durante il cambio dell’ora. Le due occorrenze locali delle 01:30 con scarti −04:00 e −05:00 rimangono distinte e ordinate per istante UTC. Le quotazioni delle 01:55 EDT precedono quelle delle 01:05 EST. Il cutoff esclude le osservazioni future. Le ore ET prive di scarto, ambigue in autunno o inesistenti in primavera, vengono scartate. Testati anche timestamp UTC, scarti compatti, epoche in secondi e millisecondi, testo italiano e date compatte.
- **CVI.** Su una spline asimmetrica certificata con F = 100, la quadratura di controllo in log-strike da −4 a 4, passo 0,0005, restituisce massa 1,000000087 e media 100,00000854. Controllate derivate del prezzo, quantili della legge nativa, rifiuto di una curva corrotta, varianza negativa, violazione del limite di Lee e inversione del calendario.
- **Superfici.** A quattro strike intermedi, verifica delle digitali di CVI, SSVI, Smooth e C-FLEX contro differenze centrate dei prezzi normalizzati. Controlli su parità, monotonia temporale, densità C-FLEX, divieto di estrapolazione operativa e interruzioni del calendario. Su dati di prova separati, verificati un fattore PCA di rango uno, il rifiuto di una quotazione obsoleta e la scomposizione di varianza annuale 0,03 più salto 0,0003.
- **Heston.** Con 320 configurazioni deterministiche, scadenze tra un minuto e un anno, 316 confronti ATM tra Lewis e Carr–Madan si completano con massimo scarto circa 3,49 × 10⁻⁷ punti indice. In quattro casi la coda della trasformata supera il limite della griglia e il motore rifiuta il risultato FFT. I due metodi condividono la funzione caratteristica. Il test separato `tests/vol.mjs` contiene prezzi indipendenti da inversione P1/P2 e verifiche Monte Carlo.

## Limiti

I casi di prova sono sintetici e isolano proprietà matematiche e numeriche. Le soglie dei test non rappresentano l’errore atteso sulle opzioni negoziate. Restano esterni a questa verifica la qualità di ogni feed, la stabilità di ogni possibile ottimizzazione, il rischio di modello, i salti tra osservazioni e l’efficacia predittiva fuori campione. Una probabilità digitale Q si riferisce alla distribuzione a scadenza. La probabilità di aver toccato il livello prima del fixing richiede un modello dei percorsi.
