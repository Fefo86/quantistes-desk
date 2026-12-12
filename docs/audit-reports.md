# Controlli su report, flussi sistematici e P condizionata

Il controllo usa il codice consegnato tramite `scripts/correct-reports.mjs`, che verifica la presenza univoca di ogni frammento prima della sostituzione. Le copie di partenza dei report e del modello sistematico restano intatte. Per ripetere i controlli si esegue `node --test tests/audit-reports.mjs tests/flow.mjs`.

## Risultati sui prezzi SPX in archivio

L'archivio contiene 859 sedute dal 1° giugno 2023 al 16 novembre 2026. Per ciascuna seduta si ricostruisce l'ultimo prezzo a un minuto dello SPX partendo dall'ancora delle 09:45 e dal rendimento finale quantizzato. Si usa questo prezzo come approssimazione della chiusura. Una seduta mancante nel calendario del modello azzera il periodo di formazione. Le sessioni parziali assenti dal file interrompono la serie. Ogni previsione precede il dato di confronto di una seduta.

| Verifica | Confronti | Risultato | Intervallo approssimato al 95% della differenza |
|---|---:|---|---|
| Segno dell'esposizione media CTA rispetto alla direzione della seduta successiva | 201 | 52,74% di direzioni corrette rispetto al 54,23% di una previsione sempre positiva. Differenza −1,49 punti percentuali | Da −5,27 a +2,28 punti percentuali |
| Errore QLIKE della varianza EWMA meno errore QLIKE della varianza mobile su 20 sedute | 637 | Differenza media −0,03265. Valori negativi favoriscono EWMA | Da −0,08716 a +0,02186 |

Entrambi gli intervalli includono zero. In questi confronti il vantaggio predittivo resta incerto. La verifica del segno è un controllo descrittivo di direzione. La verifica di volatilità confronta due stime della varianza. Nessuna delle due misura l'impatto dei ribilanciamenti reali o il rendimento di una strategia eseguibile.

Il test CTA richiede 96 osservazioni contigue, usa sette regole equiponderate e scarta segno o rendimento nullo. I parametri sono target annuo 10%, minimo di volatilità 3% e leva massima 2. Il test della varianza usa almeno 20 rendimenti logaritmici e un decadimento EWMA di 0,94. La perdita QLIKE è `log(v) + r²/v`, con varianza giornaliera prevista `v` e rendimento successivo `r`. In entrambi i confronti la differenza media è appaiata e l'errore standard HAC usa pesi Bartlett fino a cinque ritardi. Le stime dipendono dalla selezione delle sedute disponibili e dal calendario ricostruito. I prezzi in archivio possono comprendere revisioni e mancano gli orari originari di diffusione. Serve uno storico ufficiale delle chiusure con orari di disponibilità per ripetere la verifica con dati effettivamente negoziabili al tempo considerato.

## Correzioni verificate

- L'orario ISO conserva i millisecondi, l'offset e la data di New York. Un orario ET ambiguo o inesistente durante la transizione stagionale richiede un offset esplicito. Le osservazioni BofA di dicembre riportate a gennaio conservano l'anno corretto.
- Il testo inglese *short-term* identifica l'orizzonte. Prima poteva trasformare una posizione positiva in una posizione negativa. Sono distinte le diciture relative all'E-mini S&P 500 e all'indice cash. Le durate espresse in sedute come `5TD` vengono riconosciute.
- Le stime di gap escludono valori incompatibili di peso e leva, segnali duplicati su termini discordanti e scenari CTA su termini diversi. Per i reset ETF sono esclusi prodotti incompatibili e scenari con NAV finale non positivo.
- Le soglie CTA esplicitamente classificate come tali vengono considerate nel confronto con il prezzo. Il confronto di segno con gamma dealer nulla rimane indeterminato.
- I prezzi etichettati come esempio o sintetici e il vettore simultaneo storico di esempio sono isolati dai prezzi osservati, dalla chiusura precedente e dai percorsi di mercato. Le letture di esempio restano consultabili esplicitamente tramite `DeskMarkets.demo.state` e `DeskMarkets.demo.closes`. Un prezzo non etichettato di origine sconosciuta richiede ancora verifica della fonte.
- Il nastro opzioni scarta date di scadenza inesistenti, transazioni successive alla scadenza o all'ultimo orario di negoziazione dichiarato. I test verificano anche le unità di delta, gamma, vega, vanna e charm e la visibilità delle revisioni.
- Il lettore ThetaData EOD richiede un'ultima osservazione almeno nel minuto finale della seduta. Restano i controlli sulla disponibilità del report e sulla sequenza delle sedute. Una quotazione finale da sola non certifica la chiusura ufficiale.

Le correzioni di estrazione agiscono sulle letture nuove o rielaborate. Per le letture già salvate localmente va verificata l'estrazione rispetto al documento originale prima di utilizzarle. Le righe confermate manualmente richiedono in particolare controllo del segno, dell'unità e del perimetro.

## Come interpretare la P con flussi

La P di riferimento resta equiponderata sulle sedute ammissibili. La variante usa il 65% della base e il 35% di analoghi locali per tre segnali firmati. Le stime Q, P del desk e i pesi esistenti sono invariati. In un replay, una seduta con esito ancora indisponibile alla data di previsione è ora esclusa anche dal conteggio degli errori del test.

Si riportano copertura delle sedute candidate e scarto di calibrazione sulla chiusura. Si formano cinque intervalli di probabilità di ampiezza 20 punti percentuali e si calcola per ciascuno la differenza assoluta tra frequenza osservata e probabilità media. La media è ponderata per il numero di osservazioni della fascia. Il risultato è descrittivo e dipende dalla dimensione dei campioni. Gli errori di Brier e il CRPS restano i criteri di confronto appaiato. Un avviso indica se la riduzione del CRPS resta incerta.

Manca una serie storica verificata e allineata al medesimo cutoff per dealer, CTA e vol control. Il report esemplificativo BofA contiene posizionamenti, ipotesi e scenari di orizzonte diverso. Ricavare i flussi giornalieri moltiplicando indiscriminatamente queste grandezze altererebbe il significato dei dati. Le prove con segnali costruiti controllano solo il funzionamento del software.

Per stimare in futuro pesi diversi, servono versioni storiche archiviate alla pubblicazione, confronti con un segnale escluso alla volta, scelta dei pesi su sole finestre passate e valutazione su un periodo successivo tenuto separato. Va misurata anche la copertura nelle sedute estreme. Aumentare il peso in funzione dell'errore appena misurato e presentare lo stesso periodo come conferma introdurrebbe un errore di selezione.
