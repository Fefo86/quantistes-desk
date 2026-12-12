# Copertura per strike

Aprire **Dealer Flow → Signed ladder** e scegliere **Carica ladder JSON**. Il pannello legge la stessa ladder del desk. Il pulsante **Modello JSON** scarica un file vuoto da compilare con almeno tre strike diversi della stessa scadenza. Nessun dato di esempio viene usato come posizione di mercato. Le operazioni restano nel browser.

## File e orari

Il formato è `quantistes.dealer_strikes.v1`, con `signed` vero e `units` pari a `ES_DELTA_EQUIVALENT`. Usare `source` per il nome della fonte, `asof` per l'osservazione, `available_at` per la prima pubblicazione e `last_trade_at` per l'ultima negoziazione. Gli orari sono ISO 8601 con offset o Z, per esempio `2026-03-16T10:30:00-04:00`. La data `expiry` è nel formato `AAAA-MM-GG`. L'esempio vuoto è predisposto per SPXW con regolamento PM. Il campo `spot_spx` contiene il riferimento SPX della ladder. La base `es_basis` è ES meno SPX in punti. Indicare il contratto ES in `es_contract`.

- Un file manuale conserva `provenance` pari a `USER_SUPPLIED`. Il segno è dichiarato dall'utente. Il pannello evidenzia che l'identità delle posizioni non è verificata.
- Una ladder dichiarata `PROVIDER_OBSERVED` richiede anche `dealer_position_identified` vero. Questa proprietà descrive quanto dichiarato dalla fonte. Il desk non certifica la provenienza del file.
- Sono escluse le superfici della demo e le ladder con origine esplicitamente sintetica. L'open interest aggregato non permette di ricavare il lato dealer.
- In presenza di uno snapshot ES il cutoff è quello dello snapshot. Il prezzo ES deve precederlo di al massimo 90 secondi. I codici contratto, se presenti in entrambi i file, devono coincidere. Senza snapshot il cutoff è la pubblicazione della ladder. La procedura nativa, se manca `available_at`, usa `asof`. Per un replay affidabile occorre dichiarare il vero orario di rilascio.
- Una ladder non può essere posteriore al cutoff né precederlo di oltre cinque minuti. L'orizzonte deve terminare entro la fine delle negoziazioni nota. Per contratti PM il calendario verificato può anticipare il limite, ad esempio in una seduta ridotta. Senza orario finale noto lo stress deve finire prima della data di scadenza. Una data storica mantiene il proprio cutoff e non diventa un dato live.

## Shock e unità

Ogni riga richiede `strike` e tre sensibilità con segno, riferite alla posizione aggregata dei dealer. Gamma esprime equivalenti ES per punto SPX, vanna per punto percentuale di volatilità implicita e charm per minuto di calendario trascorso. Se la fonte misura il charm rispetto al tempo residuo, invertire il segno prima di importare. Una variazione IV da 18% a 19% vale +1. Un equivalente ES corrisponde a 50 USD per punto indice.

Per lo strike k, la variazione teorica della copertura è

```
H_k = −Gamma_k × ΔSPX − Vanna_k × ΔIV − Charm_k × minuti
```

Gli shock di prezzo, IV e tempo sono indipendenti. I limiti locali sono ±5% sullo spot, ±5 punti IV e da 0 a 60 minuti. Le greche e la base sono mantenute costanti, senza usare la pendenza IV opzionale del modulo ES. La stima misura un ribilanciamento incrementale ipotizzando un portafoglio inizialmente coperto. Nessun ordine effettivo è osservato.

## Interpretazione

Il **netto** somma le coperture per strike. Il **lordo** somma i rispettivi valori assoluti. La compensazione fra strike è uno meno il rapporto fra netto assoluto e lordo. La compensazione interna è uno meno il rapporto fra lordo e somma assoluta dei contributi di tutte le greche, prima di compensare le tre componenti. Se il denominatore è nullo appare un trattino.

Il pannello ricalcola anche la variazione totale di SPX oppure di IV che azzererebbe il saldo a parità di tutti gli altri shock. Si omettono le soluzioni oltre il dominio locale o con sensibilità nulla.

La quota dello strike k è `|H_k| / lordo`. Il numero effettivo di strike è l'inverso della somma delle quote al quadrato. Una concentrazione elevata segnala che un numero limitato di righe determina gran parte dell'esposizione. La colonna **Senza strike** sottrae la singola copertura al totale. Se il segno cambia, il risultato dipende in modo particolare da quella riga. Il grafico cumula le coperture in ordine crescente di strike. Non descrive un percorso nel tempo.

**Esporta scenario** salva input, cutoff, shock e attribuzioni in JSON. Il collaudo `node tests/dealer-stress.mjs` usa il lettore nativo e un inventario costruito per verificare segni, date, contributi, concentrazione, cancellazione e condizioni di arresto.
