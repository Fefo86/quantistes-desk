/* Scenario SPXW. All positions are signed from the supplied book's perspective.
   The policy is trained from scratch, locally, on complete antithetic pairs. */
;(function (root) {
  'use strict';
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const ok = (test, msg) => { if (!test) throw new Error(msg); };
  const finite = Number.isFinite;
  const positive = x => finite(x) && x > 0;
  const columns = ['strike', 'side', 'qty', 'iv'];
  const multiplier = 100;

  function checkBook(book) {
    ok(Array.isArray(book) && book.length && book.length <= 256, 'Portafoglio SPXW richiesto, massimo 256 righe.');
    for (const [i, leg] of book.entries()) {
      ok(leg && positive(leg.strike) && leg.strike <= 1e7 && ['C', 'P'].includes(leg.side)
        && Number.isSafeInteger(leg.qty) && leg.qty !== 0 && Math.abs(leg.qty) <= 1e7
        && positive(leg.iv) && leg.iv <= 5,
      'Posizione ' + (i + 1) + ' non valida. Inserisci strike positivo, C/P, quantità intera con segno e IV decimale (es. 0.18).');
    }
    return book;
  }
  function template(spot = 6000, iv = 0.20) {
    const k = Math.max(1, Math.round(spot / 5) * 5);
    return columns.join(',') + '\n' + k + ',C,-1,' + iv + '\n' + k + ',P,-1,' + iv + '\n';
  }
  function parse(csv) {
    ok(typeof csv === 'string' && csv.length < 65536, 'CSV SPXW vuoto o troppo grande.');
    const lines = csv.trim().split(/\r?\n/).filter(s => s.trim());
    const sep = lines[0]?.includes(';') ? ';' : lines[0]?.includes('\t') ? '\t' : ',';
    const split = line => line.split(sep).map(s => s.trim().replace(/^"([^"]*)"$/, '$1').trim());
    const headers = split(lines.shift() || '').map(s => s.toLowerCase());
    ok(headers.length === 4 && columns.every(c => headers.includes(c)), 'Colonne richieste nel CSV SPXW: strike,side,qty,iv.');
    const numeric = s => /^[+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+)$/.test(s) ? Number(s.replace(',', '.')) : NaN;
    return checkBook(lines.map((line, i) => {
      const row = split(line);
      ok(row.length === 4, 'Numero di campi errato alla riga ' + (i + 2) + '.');
      const [strike, side, qty, iv] = columns.map(c => row[headers.indexOf(c)]);
      return { strike: numeric(strike), side: side.toUpperCase().replace(/^CALL$/, 'C').replace(/^PUT$/, 'P'),
        qty: numeric(qty), iv: numeric(iv) };
    }));
  }

  // The worker and tests load vol.js. The browser data bridge only needs
  // parse/template. Keep a standalone CDF fallback (absolute error < 8e-8).
  const cdf = root.QLVol?.cdf || function (x) {
    const y = Math.abs(x), t = 1 / (1 + 0.2316419 * y);
    const tail = Math.exp(-0.5 * y * y) * 0.3989422804014327 * t *
      (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
    return x < 0 ? tail : 1 - tail;
  };

  // Annual net carry is treated as the financing rate with q=0.
  // A scalar instantaneous volatility shock multiplies each initial strike IV.
  function mark(book, spot, tau, rate, volRatio, detail) {
    const byStrike = detail ? [] : undefined;
    let value = 0, delta = 0, gamma = 0, vanna = 0, charm = 0;
    const sqrtT = Math.sqrt(tau), df = Math.exp(-rate * tau);
    for (const { strike, side, qty, iv } of book) {
      const sigma = Math.max(iv * volRatio, 1e-6);
      const sign = side === 'C' ? 1 : -1;
      let d = 0, g = 0, v = 0, c = 0, price;
      if (tau === 0) {
        price = Math.max(sign * (spot - strike), 0);
      } else {
        const sd = sigma * sqrtT, b = rate + sigma * sigma / 2;
        const d1 = (Math.log(spot / strike) + b * tau) / sd, d2 = d1 - sd;
        const phi = 0.3989422804014327 * Math.exp(-0.5 * d1 * d1);
        d = sign * cdf(sign * d1);
        g = phi / (spot * sd);
        v = -phi * d2 / sigma * 0.01;
        c = phi * (d1 / (2 * tau) - b / sd) / 365;
        price = Math.max(0, spot * d - sign * strike * df * cdf(sign * d2));
      }
      value += qty * price;
      delta += qty * d;
      gamma += qty * g;
      vanna += qty * v;
      charm += qty * c;
      if (detail) byStrike.push({ strike, side, qty, iv: sigma, value: qty * price, delta: qty * d,
        gamma: qty * g, vanna: qty * v, charm: qty * c });
    }
    return { value, delta, gamma, vanna, charm, byStrike };
  }

  // Residual policy 6 -> 8 -> 4 -> 1. The final layer starts at zero
  // (pure delta hedge). The previous holding is part of the neural state.
  const A = 8, B = 4, L2 = 7 * A, OUT = L2 + (A + 1) * B, DIM = OUT + B + 1;
  function network(x, prev, w, hidden, at) {
    for (let h = 0; h < A; h++) {
      const p = 7 * h;
      hidden[at + h] = Math.tanh(w[p] + w[p + 1] * x.move + w[p + 2] * x.shock
        + w[p + 3] * x.time + w[p + 4] * x.d + w[p + 5] * x.g + w[p + 6] * prev);
    }
    let out = w[OUT];
    for (let h = 0; h < B; h++) {
      const p = L2 + (A + 1) * h;
      let z = w[p];
      for (let j = 0; j < A; j++) z += w[p + 1 + j] * hidden[at + j];
      out += w[OUT + 1 + h] * (hidden[at + A + h] = Math.tanh(z));
    }
    return Math.tanh(out);
  }

  function backprop(x, prev, w, hidden, at, upstream, grad, tmp) {
    tmp.fill(0);
    grad[OUT] += upstream;
    for (let h = 0; h < B; h++) {
      const p = L2 + (A + 1) * h;
      const z = hidden[at + A + h];
      grad[OUT + 1 + h] += upstream * z;
      const a = upstream * w[OUT + 1 + h] * (1 - z * z);
      grad[p] += a;
      for (let j = 0; j < A; j++) {
        grad[p + 1 + j] += a * hidden[at + j];
        tmp[j] += a * w[p + 1 + j];
      }
    }
    let feedback = 0;
    for (let h = 0; h < A; h++) {
      const p = 7 * h, z = hidden[at + h], a = tmp[h] * (1 - z * z);
      grad[p] += a;
      grad[p + 1] += a * x.move;
      grad[p + 2] += a * x.shock;
      grad[p + 3] += a * x.time;
      grad[p + 4] += a * x.d;
      grad[p + 5] += a * x.g;
      grad[p + 6] += a * prev;
      feedback += a * w[p + 6];
    }
    return feedback;
  }

  function stats(list) {
    const n = list.length;
    const avg = f => list.reduce((s, row) => s + f(row), 0) / n;
    const mean = avg(r => r.pnl);
    const losses = list.map(r => -r.pnl).sort((a, b) => b - a);
    // Fractionally weight the last loss if the sample is not a multiple of 20.
    const count = n / 20, full = Math.floor(count);
    const es95 = (losses.slice(0, full).reduce((a, b) => a + b, 0) + (count - full) * losses[full]) / count;
    return { mean, sd: Math.sqrt(avg(r => (r.pnl - mean) ** 2)), rmse: Math.sqrt(avg(r => r.pnl ** 2)),
      cost: avg(r => r.cost), turnover: avg(r => r.turnover), var95: losses[full], es95 };
  }

  // The two policies see the same paths. Leave out one entire antithetic
  // pair at a time, keeping the already trained policy fixed.
  function differences(delta, neural) {
    const n = delta.length, pairs = n / 2;
    function interval(transform, metric) {
      const sum = rows => rows.reduce((v, r) => v + transform(r), 0);
      const a = sum(neural), b = sum(delta);
      const estimate = metric(a / n) - metric(b / n);
      if (pairs < 30) return { estimate, low: null, high: null };
      const omit = (total, rows, i) => metric((total - transform(rows[i]) - transform(rows[i + 1])) / (n - 2));
      let avg = 0, m2 = 0;
      for (let i = 0; i < n; i += 2) {
        const value = omit(a, neural, i) - omit(b, delta, i);
        const d = value - avg;
        avg += d / (i / 2 + 1);
        m2 += d * (value - avg);
      }
      const half = 1.96 * Math.sqrt(Math.max(0, m2) * (pairs - 1) / pairs);
      return { estimate, low: estimate - half, high: estimate + half };
    }
    return {
      pairs,
      rmse: interval(row => row.pnl ** 2, x => Math.sqrt(Math.max(0, x))),
      cost: interval(row => row.cost, x => x),
      mean: interval(row => row.pnl, x => x)
    };
  }

  function validate({ paths, vols, T, spot, forward, book, limit, turnLimit }) {
    checkBook(book);
    const gross = book.reduce((a, l) => a + Math.abs(l.qty), 0);
    if (limit === undefined) limit = gross;
    if (turnLimit === undefined) turnLimit = 2 * gross;
    ok(positive(spot) && positive(T) && T <= 10 && positive(forward) && forward / spot >= 0.1
      && forward / spot <= 10, 'Verifica spot, forward e durata del contratto SPXW.');
    ok(finite(limit) && limit >= 0 && finite(turnLimit) && turnLimit >= 0, 'Limiti SPXW non validi.');
    const n = paths?.length, steps = (paths?.[0]?.length ?? 0) - 1;
    ok(Number.isInteger(n) && n >= 1 && vols?.length === n && steps >= 1 && steps <= 2048,
      'Percorsi e volatilità non allineati.');
    ok(n * steps <= 4e6 && n * steps * book.length <= 24e6, 'Riduci percorsi, intervalli o numero di posizioni SPXW.');
    const vol0 = vols[0]?.[0];
    ok(positive(vol0), 'Volatilità iniziale non valida.');
    for (let i = 0; i < n; i++) {
      ok(paths[i]?.length === steps + 1 && vols[i]?.length === steps + 1
        && Math.abs(paths[i][0] / spot - 1) < 1e-8 && Math.abs(vols[i][0] / vol0 - 1) < 1e-8,
      'Spot e volatilità iniziali devono coincidere in tutti i percorsi.');
      for (let j = 0; j <= steps; j++) {
        ok(positive(paths[i][j]) && finite(vols[i][j]) && vols[i][j] >= 0, 'Percorso SPX o di volatilità non valido.');
      }
    }
    return { n, steps, vol0, gross, limit, turnLimit };
  }

  // Optional counterfactual, separate from execution slippage. A trade at j
  // shifts prices from j+1 onwards, then the delta is repriced at the new spot.
  function stress({ paths, vols, T, spot, forward = spot, book, limit, turnLimit, moveBps = 0 }) {
    const input = validate({ paths, vols, T, spot, forward, book, limit, turnLimit });
    const { steps, vol0 } = input;
    ok(finite(moveBps) && moveBps >= 0 && moveBps <= 100, 'Impatto permanente ammesso da 0 a 100 pb per 1.000 unità SPX.');
    const rate = Math.log(forward / spot) / T;
    const projected = paths.map((base, i) => {
      const out = Float64Array.from(base);
      if (!moveBps) return out;
      let cumulative = 0, held = 0;
      for (let j = 0; j < steps; j++) {
        const tau = T * ((steps - j) / steps);
        const delta = mark(book, out[j], tau, rate, vols[i][j] / vol0, false).delta;
        const target = clamp(-delta, -input.limit, input.limit);
        const trade = clamp(target - held, -input.turnLimit, input.turnLimit);
        held += trade;
        if (j > 0) cumulative += moveBps * trade / 1e7;
        ok(Math.abs(cumulative) <= 0.1, 'Stress fuori dominio. Riduci impatto permanente o esposizione SPXW.');
        out[j + 1] = base[j + 1] * Math.exp(cumulative);
        ok(positive(out[j + 1]), 'Spot non valido dopo lo stress.');
      }
      return out;
    });
    return { paths: projected };
  }

  function run({ paths, vols, T, spot, forward = spot, book, costBps = 0.25, impactBps = 0,
    limit, turnLimit, seed = 42, epochs = 15 }) {
    const checked = validate({ paths, vols, T, spot, forward, book, limit, turnLimit });
    const { gross, n, steps, vol0 } = checked;
    limit = checked.limit;
    turnLimit = checked.turnLimit;
    ok(n >= 64 && n % 2 === 0, 'Servono almeno 64 percorsi in coppie antitetiche.');
    ok(finite(costBps) && costBps >= 0 && costBps <= 1e4 && finite(impactBps) && impactBps >= 0 && impactBps <= 1e4,
      'Costi di esecuzione SPXW non validi.');
    ok(Number.isSafeInteger(seed) && Number.isInteger(epochs) && epochs >= 1 && epochs <= 60, 'Seed o epoche non validi.');
    const rate = Math.log(forward / spot) / T;
    const initial = mark(book, spot, T, rate, 1, true);
    const width = Math.max(vol0 * Math.sqrt(T), 1e-4);
    const norm = spot * width, dollars = multiplier * gross * norm;
    const cap = limit / gross, tradeCap = turnLimit / gross;
    const fees = costBps / 1e4, impact = impactBps * gross / 1e7;
    const trainN = 2 * Math.min(Math.floor(0.30 * n), 384, Math.floor(24576 / steps));
    const valN = 2 * Math.min(Math.floor(0.075 * n), 96, Math.floor(6144 / steps));
    const testN = n - trainN - valN;
    const prepare = (index, detail = false) => {
      const seq = [];
      for (let j = 0; j <= steps; j++) {
        const s = paths[index][j], u = vols[index][j], tau = T * ((steps - j) / steps);
        const row = j === 0 ? { ...initial } : mark(book, s, tau, rate, u / vol0, detail);
        row.spot = s;
        row.disc = s * Math.exp(-rate * T * j / steps) / norm;
        row.d = row.delta / gross;
        row.g = clamp(row.gamma * s * u * Math.sqrt(tau) / gross, -4, 4);
        row.move = clamp(Math.log(s / spot) / width, -4, 4);
        row.shock = clamp(Math.log(Math.max(1e-6, u / vol0)), -4, 4);
        row.time = Math.sqrt(tau / T);
        seq.push(row);
      }
      return { seq, option: (seq[steps].value * spot / forward - initial.value) / (gross * norm) };
    };

    // Normalised by gross contracts and one implied spot move. Final settlement
    // always closes the entire hedge, including fees, independently of tradeCap.
    const hidden = new Float64Array(steps * (A + B)), tmp = new Float64Array(A);
    const holds = new Float64Array(steps + 1), trades = new Float64Array(steps + 1);
    const gates = new Int8Array(steps), responses = new Float64Array(steps), dc = new Float64Array(steps + 1);
    const penalty = 0.05;
    function evaluate(sample, w, grad) {
      const { seq } = sample;
      let prev = 0, pnl = sample.option, cost = 0, turnover = 0;
      for (let j = 0; j <= steps; j++) {
        const x = seq[j];
        let h = 0;
        if (j < steps) {
          const y = w ? network(x, prev, w, hidden, j * (A + B)) : 0;
          const raw = -x.d + 0.25 * y;
          const target = clamp(raw, -cap, cap);
          h = clamp(target, prev - tradeCap, prev + tradeCap);
          pnl += h * (seq[j + 1].disc - x.disc);
          if (grad) {
            gates[j] = Math.abs(target - prev) >= tradeCap ? -1 : Math.abs(raw) >= cap ? 0 : 1;
            responses[j] = y;
          }
        }
        const trade = h - prev, amount = Math.abs(trade);
        turnover += amount;
        cost += x.disc * amount * (fees + impact * amount);
        if (grad) dc[j] = x.disc * Math.sign(trade) * (fees + 2 * impact * amount);
        holds[j] = h;
        trades[j] = trade;
        prev = h;
      }
      pnl -= cost;
      if (grad) {
        let feedback = 0;
        for (let j = steps - 1; j >= 0; j--) {
          const adj = feedback + 2 * pnl * (seq[j + 1].disc - seq[j].disc)
            + (penalty - 2 * pnl) * (dc[j] - dc[j + 1]);
          if (gates[j] === 1) {
            const deriv = adj * 0.25 * (1 - responses[j] * responses[j]);
            feedback = backprop(seq[j], j ? holds[j - 1] : 0, w, hidden, j * (A + B), deriv, grad, tmp);
          } else feedback = gates[j] === -1 ? adj : 0;
        }
      }
      const loss = pnl * pnl + penalty * cost;
      ok(finite(loss) && finite(pnl * dollars), 'Valori estremi nel modello di copertura. Riduci l’esposizione.');
      return { loss, pnl: pnl * dollars, cost: cost * dollars, turnover: turnover * gross };
    }

    // Fixed pair-preserving split. The hold-out is used only after training.
    let state = seed >>> 0;
    const rand = () => ((state = (Math.imul(1664525, state) + 1013904223) >>> 0) / 4294967296);
    const train = Array.from({ length: trainN }, (_, i) => prepare(i));
    const valid = Array.from({ length: valN }, (_, i) => prepare(i + trainN));
    const w = new Float64Array(DIM), m = new Float64Array(DIM), v = new Float64Array(DIM), grad = new Float64Array(DIM);
    for (let i = 0; i < OUT; i++) w[i] = rand() - 0.5;
    let selectedEpoch = 0, bestLoss = Infinity, best, updates = 0;
    const order = Array.from({ length: trainN / 2 }, (_, i) => 2 * i);
    for (let e = 1; e <= epochs; e++) {
      for (let k = order.length - 1; k > 0; k--) {
        const j = Math.floor(rand() * (k + 1));
        [order[j], order[k]] = [order[k], order[j]];
      }
      for (let start = 0; start < order.length; start += 8) {
        grad.fill(0);
        const end = Math.min(order.length, start + 8);
        for (let j = start; j < end; j++) {
          evaluate(train[order[j]], w, grad);
          evaluate(train[order[j] + 1], w, grad);
        }
        updates++;
        const lr = 0.003 * Math.sqrt(1 - 0.999 ** updates) / (1 - 0.9 ** updates);
        for (let j = 0; j < DIM; j++) {
          const g = clamp(grad[j] / (2 * (end - start)), -1, 1);
          m[j] = 0.9 * m[j] + 0.1 * g;
          v[j] = 0.999 * v[j] + 0.001 * g * g;
          w[j] -= lr * m[j] / (Math.sqrt(v[j]) + 1e-8);
        }
      }
      const score = valid.reduce((s, p) => s + evaluate(p, w).loss, 0) / valN;
      if (score < bestLoss) { best = w.slice(); bestLoss = score; selectedEpoch = e; }
    }

    const delta = [], neural = [], hedgePaths = [], example = [];
    const fields = ['spot', 'delta', 'gamma', 'vanna', 'charm', 'demand', 'impactBps', 'neural', 'hedge'];
    const timeline = Array.from({ length: steps + 1 }, (_, step) =>
      ({ step, ...Object.fromEntries(fields.map(k => [k, 0])) }));
    for (let i = n - testN; i < n; i++) {
      const first = i === n - testN;
      const sample = prepare(i, first);
      delta.push(evaluate(sample, null));
      const demand = trades.map(t => t * gross), holding = holds.map(t => t * gross);
      hedgePaths.push(demand);
      neural.push(evaluate(sample, best));
      for (let step = 0; step <= steps; step++) {
        const x = sample.seq[step];
        const row = { step, spot: x.spot, delta: x.delta, gamma: x.gamma, vanna: x.vanna, charm: x.charm,
          demand: demand[step], impactBps: impactBps * demand[step] / 1000, neural: holds[step] * gross, hedge: holding[step] };
        if (first) example.push({ ...row, byStrike: x.byStrike });
        for (const key of fields) timeline[step][key] += row[key] / testN;
      }
    }
    return { delta: stats(delta), neural: stats(neural), difference: differences(delta, neural),
      initial, timeline, example, hedgePaths,
      trainN, valN, testN, epochs, selectedEpoch, limit, turnLimit, costBps, impactBps, bookN: book.length,
      rate, multiplier, parameterCount: DIM, weights: Array.from(best) };
  }
  root.QLHedge = Object.freeze({ parse, template, run, stress });
})(globalThis);
