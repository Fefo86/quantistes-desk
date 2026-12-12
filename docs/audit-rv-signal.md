# Volatilità realizzata e probabilità SPX nel pomeriggio

**La volatilità realizzata a cinque minuti merita una verifica prospettica.** Nel campione esaminato la stima condizionata riduce il Brier medio in tutti e sei gli eventi rispetto a entrambi i riferimenti. Una sola delle 12 differenze esclude lo zero dopo la correzione per confronti multipli. Riguarda il tocco al ribasso dalle 14:30 rispetto a P per orario. Nessuna differenza rispetto a P condizionata al percorso osservato è conclusiva.

## Risultati

Ogni numero rappresenta l’errore quadratico medio delle probabilità per le stesse 220 sedute. Valori minori sono migliori. Δ è lo score con volatilità realizzata meno quello del riferimento. Gli estremi tra parentesi indicano gli intervalli simultanei approssimati al 95%.

| Ora ET | Evento da spot | RV a 5 min | P orario | P percorso | Δ vs orario (IC) | Δ vs percorso (IC) |
|---|---|---:|---:|---:|---:|---:|
| 14:30 | Chiusura entro ±0,10% | 0,235579 | 0,247906 | 0,245308 | −0,012327 (−0,025241 … +0,000587) | −0,009729 (−0,022374 … +0,002916) |
| 14:30 | Tocco +0,25% | 0,160109 | 0,170654 | 0,167830 | −0,010545 (−0,029401 … +0,008312) | −0,007721 (−0,026431 … +0,010989) |
| 14:30 | Tocco −0,25% | 0,181114 | 0,204900 | 0,201632 | −0,023786 (−0,047191 … −0,000382) | −0,020518 (−0,042820 … +0,001783) |
| 15:30 | Chiusura entro ±0,10% | 0,236983 | 0,251474 | 0,248618 | −0,014491 (−0,034420 … +0,005439) | −0,011634 (−0,031417 … +0,008149) |
| 15:30 | Tocco +0,25% | 0,087854 | 0,094904 | 0,093259 | −0,007050 (−0,018423 … +0,004323) | −0,005405 (−0,016364 … +0,005553) |
| 15:30 | Tocco −0,25% | 0,087216 | 0,092242 | 0,089433 | −0,005025 (−0,019066 … +0,009015) | −0,002217 (−0,015471 … +0,011038) |

Le riduzioni medie hanno lo stesso segno in ciascuna metà di 110 sedute. Per il tocco al ribasso dalle 14:30 il miglioramento rispetto a P per orario scende da 0,035011 a 0,012562. Rispetto a P percorso scende da 0,032666 a 0,008371. La seconda metà comincia l’11 giugno 2026. La suddivisione serve a descrivere la stabilità, senza ulteriori test di significatività.

## Regola fissata prima del calcolo

- Una variabile per ogni seduta e ora. Si sommano i quadrati dei logaritmi dei rapporti fra chiusure successive su una griglia di cinque minuti, partendo dal livello SPX delle 09:45 ET. Alle 14:30 sono disponibili 57 intervalli, alle 15:30 sono 69. La radice quadrata della somma dà la volatilità cumulata, senza annualizzazione. Le barre successive forniscono esclusivamente gli esiti.
- Nelle 639 sedute disponibili dal 1° giugno 2023 al 31 dicembre 2025 si calcolano i terzili della varianza per ciascun orario e le frequenze nei tre gruppi di 213 giorni. I quantili usano interpolazione lineare. Un valore esattamente sulla soglia ricade nel gruppo superiore. Le soglie in unità di volatilità cumulata sono circa 0,3731% e 0,5330% alle 14:30, 0,4028% e 0,5932% alle 15:30. Frequenze e soglie restano congelate per tutto il 2026.
- Il test usa le 220 date dal 2 gennaio al 16 novembre 2026. Le tre fasce contengono rispettivamente 60, 78 e 82 sedute alle 14:30 e 66, 78 e 76 alle 15:30. P per orario e P percorso replicano i riferimenti in espansione del desk, con i soli giorni precedenti a ogni previsione. I due riferimenti incorporano le sedute del 2026 man mano che diventano disponibili. La stima RV usa solamente il campione anteriore al 2026.
- La chiusura deve distare **meno** di 0,10% dal prezzo all’ora di analisi. I tocchi includono l’uguaglianza e usano i massimi e minimi delle successive barre da un minuto fino all’ultima delle 15:59 ET. Le soglie si confrontano con prodotti interi sulla griglia dell’archivio. I tre valori nel vettore delle frequenze di ogni fascia seguono l’ordine chiusura, tocco in salita, tocco in discesa.
- Le differenze di Brier sono appaiate per data. La varianza Newey–West usa cinque ritardi e pesi di Bartlett. La correzione di Bonferroni sulle dodici differenze usa un valore critico normale bilaterale arrotondato per eccesso a 2,866.

Le sedute del 2026 erano già state esaminate in altre analisi del desk. Questo confronto è esplorativo e non rappresenta una conferma indipendente. La correzione copre i dodici test di questa analisi. Il confronto non isola quanto dipenda dalla diversa finestra di stima dei riferimenti, né misura la redditività di una strategia. Prima di cambiare le probabilità operative occorre verificare la regola congelata su dati successivi.

## Riproduzione

```sh
node scripts/audit-rv-signal.mjs --write
node --test tests/rv-signal.mjs
```

L’unico archivio dei prezzi è `desk/data/qt-dynamic-p-history.txt`. Il codice confronta i 12 Brier di riferimento con `qt-dynamic-p-validation.json` e genera `docs/audit-rv-signal.json`. I test controllano le soglie, le osservazioni al confine temporale e la separazione fra campione di stima e verifica.
