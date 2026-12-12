# TERM · Concentrazione della varianza implicita

In **Volatilità → Term structure**, carica nel Data Hub una catena SPXW con almeno due scadenze dello stesso snapshot. Usa prezzi bid/ask, forward automatico da parità, orologio osservato e Q cash nativa. Dopo il calcolo dei livelli, premi **Analizza le scadenze caricate**. La scheda sopra il comando si aggiorna al termine del calcolo nativo. Il selettore modifica la distanza logaritmica dal forward. Il pulsante di esportazione salva in locale la scomposizione e le impronte delle singole curve.

## Come leggere la scheda

Il grafico confronta la quota cumulata di varianza totale implicita con la percentuale di tempo fino all’ultima scadenza ammessa. Le osservazioni sono disponibili ai fixing. Le linee fra i punti servono alla lettura. Il calcolo mantiene costante k = ln(K/F), con il forward della singola scadenza.

Per ogni intervallo con inizio a T₀ e fine a T₁ si considera w(T) = IV(T,k)² × T. All’origine T₀ e w(T₀) valgono zero.

| Colonna | Calcolo |
|---|---|
| Quota Δw | Incremento di w diviso per la varianza totale all’ultima scadenza |
| Tempo | Durata effettiva dell’intervallo divisa per la durata totale, in anni ACT/365 |
| Intensità | Quota Δw divisa per quota di tempo |
| √Δw | Ampiezza implicita dell’intervallo, senza annualizzazione |

Una quota del 50% di varianza in un quarto del tempo corrisponde a un’intensità 2×. Il rapporto include notti e fine settimana. Il premio per il rischio e la forma dello smile incidono sulla misura. La concentrazione non dimostra l’esistenza di un evento, il suo impatto, la direzione o la probabilità di un movimento. La varianza totale ricavata dall’IV a una singola moneyness è una misura del modello, distinta dalla varianza realizzata e dal prezzo di uno swap di varianza.

## Origine e controlli

Il metodo `QuantistesTermSnapshot()` proietta una copia dei risultati nativi già calcolati. Nessun caricamento esterno, archivio simulato o seconda calibrazione. La scheda si svuota quando il risultato perde validità o inizia un nuovo fit. Valida identità CVI, cutoff comune, fixing, anni residui, limiti di età dei prezzi bilaterali, cronologia delle scadenze, copertura comune e certificati calendar. Rifiuta una differenza negativa o una scadenza caricata ed esclusa fra due curve accettate. Le date non fornite dal file non possono essere ricostruite. Avvisi di qualità ed esclusioni esterne sono conteggiati separatamente.

Verifica con `node tests/term-monitor.mjs`. Tre curve sintetiche certificate alimentano il gestore nativo della scheda attraverso un DOM controllato. Il test copre le quote temporali, la normalizzazione della varianza, aggiornamento e invalidazione, soglie di qualità e calendario, date escluse e moneyness fuori supporto.
