# Laboratorio di volatilità SPX

Il motore locale `desk/lab/vol.js` espone `globalThis.QLVol`. Le simulazioni descrivono scenari sotto misura Q, a un orizzonte e con un forward esplicito. Le frequenze storiche P, la misura implicita originale e gli scenari dei flussi restano separati. La dinamica scelta incide sul primo tocco e sulla permanenza nei corridoi anche a parità di distribuzione finale.

## Convenzioni

| Campo | Unità e ipotesi |
|---|---|
| `spot`, `forward` | Prezzi positivi. Il forward coincide con lo spot se omesso. Carry logaritmico costante. |
| `T` | Anni ACT/365, da 1e−9 a 2. |
| `sigma` | Volatilità iniziale annualizzata decimale, da 0,01 a 2. |
| `rho` | Correlazione tra shock di prezzo e varianza. Default −0,65, intervallo da −0,98 a 0,98. |
| `kappa`, `theta`, `volvol` | Velocità annua di ritorno alla media, **varianza** di lungo periodo, volatilità della varianza. Default 2, sigma² e 0,45. |
| `hurst`, `eta` | Esponente H da 0,01 a 0,5 e intensità del log-processo di varianza da 0 a 3. Default 0,1 e 1,4. |
| `steps`, `n`, `seed` | Passi uniformi, numero pari di percorsi, seme intero a 32 bit. Default 48, 1024 e 42. Massimo 512 passi, 65.536 percorsi e quattro milioni di intervalli. |

## Prezzi e calibrazione

- `call({...p, strike})` calcola la call europea Heston **senza sconto** in punti indice. Per ottenere il valore attuale moltiplica per il fattore di sconto della scadenza. La formula di Lewis usa la funzione caratteristica di log(S_T/F) lungo la retta immaginaria −1/2, quadratura Gauss–Legendre a 16 nodi su blocchi e una variabile di controllo Black. Il motore blocca il calcolo se la coda resta rilevante al limite computazionale.
- `fft(p)` produce in parallelo i prezzi su una griglia di log-strike centrata sul forward tramite Carr–Madan. La FFT radix 2 usa frequenze a metà intervallo, controllo Black e smorzamento iniziale 1,5, ridotto se il momento rischia di esplodere. Il controllo confronta il prezzo ATM dimezzando il passo in frequenza a parità di banda. `errorEstimate` misura solo quella differenza assoluta. I due metodi di Fourier condividono la funzione caratteristica, quindi possono condividere un errore di modello.
- `fit({...p, smile: [{strike,iv}, …]})` ottimizza con minimi quadrati smorzati sigma iniziale, rho e volvol. Usa fino a 21 strike distinti entro tre deviazioni standard logaritmiche iniziali, almeno cinque prezzi e presenza su entrambi i lati del forward. Il coefficiente kappa e la varianza theta restano fissi. Le IV di modello derivano dai prezzi Lewis invertiti con la formula di Black. RMSE ed errore massimo sono in volatilità annualizzata decimale. Un RMSE di 0,01 corrisponde a un punto di volatilità.
- La calibrazione pesa allo stesso modo gli strike selezionati. Un buon adattamento a una singola smile, soprattutto 0DTE, può corrispondere a parametri instabili. Il fit misura la distanza sul campione. Quando la smile deriva da una ricostruzione CVI, misura la vicinanza a quella curva. La condizione di Feller violata consente alla varianza di toccare zero.

## Simulazioni

`simulate({...p, model: 'heston' | 'rough'})` restituisce prezzi assoluti in `paths`, volatilità istantanee annualizzate in `vols`, parametri, diagnostica e avvisi. Ogni vettore inizia al tempo zero e contiene `steps + 1` valori. La volatilità istantanea è una proxy per aggiornare i prezzi delle opzioni durante uno scenario. Una superficie implicita completa richiederebbe una nuova valutazione condizionata a ogni stato.

- **Heston** usa la discretizzazione quadratica esponenziale QE-M di Andersen. Il passaggio della varianza abbina media e varianza condizionate del processo CIR. La correzione di martingala preserva il forward in media condizionata nel modello discretizzato. Per volvol inferiore a 1e−6 si integra la varianza deterministica.
- **Rough Bergomi** assume una curva iniziale di varianza forward piatta pari a sigma². Lo schema ibrido integra la cella singolare del kernel con covarianza esatta rispetto all'incremento browniano. Proietta le celle precedenti sugli incrementi e corregge il drift del logaritmo della varianza usando la varianza del kernel effettivamente discretizzato. Lo schema log-Eulero del prezzo usa la varianza all'inizio dell'intervallo. H ed eta restano ipotesi di scenario. Un H storico può suggerire un test di sensibilità.
- I percorsi adiacenti 0 e 1, 2 e 3, ecc. sono antitetici. Le stime degli errori standard usano le medie per coppia. Per separare training e test mantieni ogni coppia nello stesso insieme. La media terminale va confrontata con il forward e la call ATM Monte Carlo con il prezzo Fourier a K = F. Scarti oltre tre errori standard attivano un avviso. Il bias di discretizzazione, gli errori sui dati e l'incertezza sui parametri richiedono controlli distinti.
- La griglia discreta può perdere passaggi di barriera tra due campioni. Controlla la stabilità dei risultati variando semi, numero di percorsi e passi. Per scadenze con pause di mercato, il tempo avanza uniformemente e non distingue l'overnight dalla seduta.

## Hurst storico

`hurst(rv)` richiede almeno 64 osservazioni positive ordinate ed equidistanti per seduta. Usa la pendenza della regressione di log della media degli incrementi quadratici di log RV su log del ritardo, divisa per due. I ritardi vanno da 1 a min(20, floor(n/5)). L'esponente restituito è grezzo e può uscire dal dominio del modello. R² descrive solo l'adattamento del variogramma. Rumore di misura, stagionalità, orari diversi, finestre sovrapposte e cambi di regime possono alterare H.

## Verifiche e riferimenti

Esegui `node tests/vol.mjs`. I test includono valori indipendenti P1/P2 calcolati con integrazione SciPy per scadenze a due ore e tre mesi, controllo del limite Black, confronto FFT/Lewis su griglia, recupero di parametri sintetici, momenti Monte Carlo ed errori standard per coppia. I test verificano il calcolo numerico. La capacità predittiva richiede confronti cronologici su esiti osservati.

- Heston (1993), *A Closed-Form Solution for Options with Stochastic Volatility*.
- Carr e Madan (1999), *Option Valuation Using the Fast Fourier Transform*.
- Lewis (2001), *A Simple Option Formula for General Jump-Diffusion and Other Exponential Lévy Processes*.
- Andersen (2008), *Simple and Efficient Simulation of the Heston Stochastic Volatility Model*.
- Bayer, Friz e Gatheral (2016), *Pricing under Rough Volatility*.
- Bennedsen, Lunde e Pakkanen (2017), *Hybrid scheme for Brownian semistationary processes*.
