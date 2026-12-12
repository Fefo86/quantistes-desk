/* QLVol — price dynamics under Q, annual decimal volatilities, undiscounted prices. */
(function(root) {
'use strict';

const { log, exp, sqrt, abs, max, min, PI } = Math;
const clip = (v, lo, hi) => min(hi, max(lo, v));
function check(v, name, lo, hi, integer = false) {
  if (!Number.isFinite(v) || v < lo || v > hi || (integer && !Number.isInteger(v)))
    throw Error(name + ' fuori intervallo [' + lo + ', ' + hi + ']');
  return v;
}
function inputs(x) {
  const spot = check(x.spot, 'Spot', 1e-6, 1e10);
  const forward = check(x.forward ?? spot, 'Forward', 1e-6, 1e10);
  const sigma = check(x.sigma, 'Volatilità iniziale', .01, 2);
  return {
    spot, forward, sigma, T: check(x.T, 'Durata in anni', 1e-9, 2),
    rho: check(x.rho ?? -.65, 'Correlazione', -.98, .98),
    kappa: check(x.kappa ?? 2, 'Kappa', .01, 30),
    theta: check(x.theta ?? sigma * sigma, 'Theta (varianza)', .0001, 4),
    volvol: check(x.volvol ?? .45, 'Volatilità della varianza', 0, 4),
    hurst: check(x.hurst ?? .1, 'H', .01, .5),
    eta: check(x.eta ?? 1.4, 'Eta', 0, 3)
  };
}
function warnings(p) {
  return 2 * p.kappa * p.theta < p.volvol ** 2 ?
    ['Condizione di Feller violata. La varianza può toccare zero.'] : [];
}

// Deterministic local stream, no mutation of the desk's other simulations.
function normals(seed) {
  let s = seed >>> 0, spare;
  function u() {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ s >>> 15, 1 | s);
    t ^= t + Math.imul(t ^ t >>> 7, 61 | t);
    return ((t ^ t >>> 14) >>> 0) * (1 / 4294967296);
  }
  return () => {
    if (spare !== undefined) { const z = spare; spare = undefined; return z; }
    const a = 2 * PI * u(), r = sqrt(-2 * Math.log1p(-u()));
    spare = r * Math.cos(a);
    return r * Math.sin(a);
  };
}

// Andersen QE with conditional martingale correction. Conditional variance has
// the first two exact CIR moments. The atom at zero is deliberately retained.
function hestonStep(p, dt) {
  const { kappa: k, theta, volvol: xi, rho } = p;
  const h = -Math.expm1(-k * dt), b = h / k;
  if (xi < 1e-6) return (v, z, w, out) => {
    const integrated = v * b + theta * (dt - b);
    out.v = v * (1 - h) + h * theta;
    out.dx = sqrt(integrated) * w - .5 * integrated;
  };
  const k2 = (1 + k * dt * .5) * rho / xi - .25 * dt;
  const k3 = .5 * dt * (1 - rho * rho);
  const a = k2 + .5 * k3;
  return (v, z, w, out) => {
    const m = v * (1 - h) + theta * h;
    const psi = xi * xi * b * (v * (1 - h) + .5 * theta * h) / (m * m);
    let next, logM;
    if (psi <= 1.5) {
      const t = 2 / psi, b2 = t - 1 + sqrt(t * (t - 1));
      const scale = m / (1 + b2), c = 2 * a * scale;
      next = scale * (sqrt(b2) + z) ** 2;
      if (c >= 1) throw Error('Momento QE non finito. Aumenta il numero di passi.');
      logM = a * scale * b2 / (1 - c) - .5 * Math.log1p(-c);
    } else {
      const pos = 2 / (psi + 1), rate = pos / m;
      if (rate <= a) throw Error('Momento QE non finito. Aumenta il numero di passi.');
      const tail = cdf(-z);
      next = tail >= pos ? 0 : log(pos / tail) / rate;
      logM = Math.log1p(pos * a / (rate - a));
    }
    out.dx = k2 * next - logM - .5 * k3 * v + sqrt(k3 * (v + next)) * w;
    out.v = next;
  };
}

// Hybrid rough Bergomi, flat initial forward variance. Integrate the singular
// cell exactly (including covariance with dW), project older cells onto dW.
function roughStep(p, dt, steps) {
  const { hurst: H, eta, sigma, rho } = p, q = H + .5;
  const c = sqrt(2 * H) / q, scale = eta * dt ** H;
  const kernel = new Float64Array(steps), halfVar = new Float64Array(steps);
  const orth = scale * sqrt(max(0, 1 - c * c));
  kernel[0] = c * scale;
  halfVar[0] = .5 * scale * scale;
  for (let j = 1; j < steps; j++) {
    kernel[j] = scale * c * ((j + 1) ** q - j ** q);
    halfVar[j] = halfVar[j - 1] + .5 * kernel[j] ** 2;
  }
  const perp = sqrt(1 - rho * rho);
  return (v, z, w, out, i, dw, sign, u) => {
    out.dx = sqrt(v * dt) * (rho * z + perp * w) - .5 * v * dt;
    let integral = u * orth;
    for (let j = 0; j <= i; j++) integral += kernel[j] * dw[i - j];
    out.v = sigma * sigma * exp(sign * integral - halfVar[i]);
  };
}

function simulate(x) {
  const p = inputs(x), { model } = x;
  if (model !== 'heston' && model !== 'rough') throw Error('Scegli Heston o rough Bergomi.');
  const n = check(x.n ?? 1024, 'Numero di percorsi', 2, 65536, true);
  const steps = check(x.steps ?? 48, 'Passi', 1, 512, true);
  const seed = check(x.seed ?? 42, 'Seed', 0, 4294967295, true);
  if (n % 2) throw Error('Le coppie antitetiche richiedono un numero pari di percorsi.');
  if (steps * n > 4e6) throw Error('Riduci i percorsi o i passi. Massimo 4 milioni di punti.');
  const rng = normals(seed), dt = p.T / steps, drift = log(p.forward / p.spot) / steps;
  const rough = model === 'rough';
  const step = rough ? roughStep(p, dt, steps) : hestonStep(p, dt);
  const paths = [], vols = [], out = { v: 0, dx: 0 };
  const dw = new Float64Array(steps), du = new Float64Array(steps), db = new Float64Array(steps);
  let mean = 0, atmCall = 0, m2 = 0, c2 = 0;
  for (let pair = 1; pair <= n / 2; pair++) {
    // Use identical drivers across model comparisons (including the unused du).
    for (let i = 0; i < steps; i++) { dw[i] = rng(); db[i] = rng(); du[i] = rng(); }
    let y = 0, payoff = 0;
    for (let sign = 1; sign >= -1; sign -= 2) {
      const prices = new Float64Array(steps + 1), iv = new Float64Array(steps + 1);
      prices[0] = p.spot;
      iv[0] = p.sigma;
      let v = p.sigma ** 2;
      for (let i = 0; i < steps; i++) {
        step(v, sign * dw[i], sign * db[i], out, i, dw, sign, du[i]);
        v = out.v;
        iv[i + 1] = sqrt(v);
        prices[i + 1] = prices[i] * exp(drift + out.dx);
        if (!(prices[i + 1] > 0) || !Number.isFinite(prices[i + 1] + iv[i + 1]))
          throw Error('Traiettoria numericamente instabile. Controlla parametri e passo temporale.');
      }
      paths.push(prices);
      vols.push(iv);
      y += prices[steps] / 2;
      payoff += max(0, prices[steps] - p.forward) / 2;
    }
    const md = y - mean, cd = payoff - atmCall;
    mean += md / pair;
    atmCall += cd / pair;
    m2 += md * (y - mean);
    c2 += cd * (payoff - atmCall);
  }
  const se = sum => n > 2 ? sqrt(max(0, sum) / (n / 2 - 1) / (n / 2)) : null;
  const stats = { mean, forwardError: mean - p.forward, forwardSE: se(m2), atmCall,
    atmSE: se(c2), referenceCall: rough ? null : call({ ...p, strike: p.forward }) };
  const notes = rough ? ['Varianza forward iniziale piatta.'] : warnings(p);
  if (stats.forwardSE != null && abs(stats.forwardError) > 3 * stats.forwardSE + 1e-9 * p.spot)
    notes.push('Media terminale oltre 3 errori standard dal forward.');
  if (!rough && stats.atmSE != null && abs(atmCall - stats.referenceCall) > 3 * stats.atmSE + 1e-9 * p.spot)
    notes.push('Call ATM oltre 3 errori standard dal prezzo di riferimento. Aumenta passi e percorsi.');
  return { paths, vols, params: { ...p, model, n, steps, seed }, stats, warnings: notes };
}

// Normal CDF via rational approximation and continued fraction in the tail.
function cdf(x) {
  const y = abs(x), z = exp(-.5 * y * y);
  let a;
  if (y > 37) a = 0;
  else if (y < 7.07106781186547) {
    const num = (((((.0352624965998911 * y + .700383064443688) * y + 6.37396220353165) * y
      + 33.912866078383) * y + 112.079291497871) * y + 221.213596169931) * y + 220.206867912376;
    const den = ((((((.0883883476483184 * y + 1.75566716318264) * y + 16.064177579207) * y
      + 86.7807322029461) * y + 296.564248779674) * y + 637.333633378831) * y
      + 793.826512519948) * y + 440.413735824752;
    a = z * num / den;
  } else a = z / (sqrt(2 * PI) * (y + 1 / (y + 2 / (y + 3 / (y + 4 / (y + .65))))));
  return x < 0 ? a : 1 - a;
}
function black(k, sd) {
  if (!sd) return max(1 - exp(k), 0);
  const d = -k / sd + .5 * sd;
  return cdf(d) - exp(k) * cdf(d - sd);
}

// Heston CF of log(S_T/F) at u - i*beta. Rationalized b - d and log1p
// avoid the cancellation from nearly constant or very short-dated variance.
function cf(p, u, out, beta = .5) {
  const { T, kappa, theta, volvol: xi, rho, sigma } = p;
  const q = u * u + beta * (1 - beta), qi = (1 - 2 * beta) * u;
  const br = kappa - rho * xi * beta, bi = -rho * xi * u;
  const rr = br * br - bi * bi + xi * xi * q, ii = 2 * br * bi + xi * xi * qi;
  const norm = sqrt(rr * rr + ii * ii);
  const dr = rr >= 0 ? sqrt(.5 * (norm + rr)) : abs(ii) / sqrt(2 * (norm - rr));
  const di = ii / (2 * dr);
  const den = (br + dr) ** 2 + (bi + di) ** 2;
  const scale = -xi * xi / den;
  const ar = scale * (q * (br + dr) + qi * (bi + di));
  const ai = scale * (qi * (br + dr) - q * (bi + di));
  const er = -Math.expm1(-dr * T) + 2 * exp(-dr * T) * Math.sin(di * T / 2) ** 2;
  const ei = exp(-dr * T) * Math.sin(di * T);
  const pr = ar * er - ai * ei, pi = ai * er + ar * ei;
  const d2 = 2 * (dr * dr + di * di);
  const lr = (pr * dr + pi * di) / d2, li = (pi * dr - pr * di) / d2;
  const cm = kappa * theta / (xi * xi);
  const cr = cm * (ar * T - Math.log1p(lr * (2 + lr) + li * li));
  const ci = cm * (ai * T - 2 * Math.atan2(li, 1 + lr));
  const xr = 2 * dr + pr, xi2 = 2 * di + pi;
  const m = -sigma * sigma / (xr * xr + xi2 * xi2);
  const yr = er * xr + ei * xi2, yi = ei * xr - er * xi2;
  const amp = exp(cr + m * (q * yr - qi * yi));
  const angle = ci + m * (q * yi + qi * yr);
  out.r = amp * Math.cos(angle);
  out.i = amp * Math.sin(angle);
  return amp;
}

// Lewis inversion by composite 16-point Gauss-Legendre on normalized
// frequency, using Black as a control variate. One CF for all strikes.
const glX = [.09501250983763744,.2816035507792589,.4580167776572274,.6178762444026438,
  .755404408355003,.8656312023878318,.9445750230732326,.9894009349916499];
const glW = [.1894506104550685,.1826034150449236,.16915651939500254,.14959598881657673,
  .12462897125553387,.09515851168249278,.06225352393864789,.027152459411754096];
function calls(p, ks) {
  const ivar = p.theta * p.T + (p.sigma ** 2 - p.theta) * (-Math.expm1(-p.kappa * p.T) / p.kappa);
  const sd = sqrt(ivar), prices = ks.map(k => black(k, sd));
  if (p.volvol < 1e-6) return prices;
  const offsets = ks.map(k => exp(k / 2) / PI);
  const cfVal = { r: 0, i: 0 };
  const width = min(3, 10 * sd / max(1e-10, ...ks.map(abs)));
  let done = false;
  for (let block = 0; block < 512; block++) {
    const half = width / (2 * sd), center = (2 * block + 1) * half;
    let peak = 0;
    for (let j = 0; j < 8; j++) {
      for (let sign = -1; sign <= 1; sign += 2) {
        const u = center + sign * half * glX[j], q = u * u + .25;
        const cv = exp(-.5 * q * ivar);
        peak = max(peak, cf(p, u, cfVal), cv);
        const v = glW[j] * half / q, a = (cfVal.r - cv) * v, b = cfVal.i * v;
        for (let s = 0; s < ks.length; s++) {
          const y = ks[s] * u;
          prices[s] -= offsets[s] * (a * Math.cos(y) + b * Math.sin(y));
        }
      }
    }
    if (peak < 1e-11) { done = true; break; }
  }
  if (!done) throw Error('Integrale di Heston non convergente per i parametri selezionati.');
  return prices.map((price, i) => {
    const intr = max(0, 1 - exp(ks[i]));
    if (!Number.isFinite(price) || price < intr - 1e-8 || price > 1 + 1e-8)
      throw Error('Errore di inversione della funzione caratteristica.');
    return clip(price, intr, 1);
  });
}
function call(x) {
  const p = inputs(x), K = check(x.strike, 'Strike', 1e-6, 1e10);
  return p.forward * calls(p, [log(K / p.forward)])[0];
}
function implied(k, price, T) {
  let lo = 0, hi = 10;
  if (price > black(k, hi * sqrt(T))) throw Error('Volatilità implicita fuori scala.');
  for (let i = 0; i < 38; i++) {
    const mid = (lo + hi) / 2;
    if (black(k, mid * sqrt(T)) > price) hi = mid;
    else lo = mid;
  }
  return (lo + hi) / 2;
}

// Damped least squares on annualized implied volatilities. One tenor has
// little information about long-run variance and reversion, so fix both.
function solve(a, b) {
  const x = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    for (let j = i + 1; j < 3; j++) {
      const t = a[j][i] / a[i][i];
      for (let k = i; k < 3; k++) a[j][k] -= t * a[i][k];
      b[j] -= t * b[i];
    }
  }
  for (let i = 2; i >= 0; i--) {
    let v = b[i];
    for (let j = i + 1; j < 3; j++) v -= a[i][j] * x[j];
    x[i] = v / a[i][i];
  }
  return x;
}
function fit(x) {
  const p = inputs(x), { smile } = x;
  if (!Array.isArray(smile)) throw Error('Fornisci una smile della stessa scadenza.');
  const seen = new Set(), notes = [];
  let data = smile.map(({ strike, iv }) => {
    check(strike, 'Strike', 1e-6, 1e10);
    check(iv, 'Volatilità implicita', .001, 5);
    if (seen.has(strike)) throw Error('La smile contiene strike duplicati.');
    seen.add(strike);
    return { strike, iv, k: log(strike / p.forward) };
  }).filter(d => abs(d.k) <= 3 * p.sigma * sqrt(p.T)).sort((a, b) => a.k - b.k);
  if (data.length < 5 || data[0].k >= 0 || data.at(-1).k <= 0)
    throw Error('Servono almeno 5 strike entro 3 deviazioni standard, su entrambi i lati del forward.');
  if (data.length > 21) data = Array.from({ length: 21 }, (_, i) => data[Math.round(i * (data.length - 1) / 20)]);
  if (smile.length > data.length) notes.push(data.length + ' strike selezionati su ' + smile.length + '.');
  const ks = data.map(d => d.k);
  const ranges = [[.01, 2], [-.98, .98], [0, 4]];
  function evaluate(vec) {
    const [sigma, rho, volvol] = vec, params = { ...p, sigma, rho, volvol };
    const prices = calls(params, ks);
    const residual = data.map((d, i) => implied(d.k, prices[i], p.T) - d.iv);
    return { vec, params, residual, loss: residual.reduce((sum, e) => sum + e * e, 0) };
  }
  function trial(vec) {
    try { return evaluate(vec); } catch { return null; }
  }
  const dot = (a, b) => a.reduce((s, z, i) => s + z * b[i], 0);
  let best = evaluate([p.sigma, p.rho, p.volvol]), damping = .001;
  const initialRmse = sqrt(best.loss / data.length);
  for (let iteration = 0; iteration < 22 && best.loss > 1e-15; iteration++) {
    const J = best.vec.map((v, j) => {
      const d = max(.01, abs(v)) * .001;
      for (const inc of [d, -d]) {
        if (v + inc > ranges[j][1] || v + inc < ranges[j][0]) continue;
        const row = trial(best.vec.map((u, k) => k === j ? v + inc : u));
        if (row) return row.residual.map((e, i) => (e - best.residual[i]) / inc);
      }
      return data.map(() => 0);
    });
    let improved = false;
    for (let attempt = 0; attempt < 8; attempt++) {
      const A = J.map((u, i) => J.map((v, j) => dot(u, v) * (i === j ? 1 + damping : 1)
        + (i === j ? 1e-11 : 0)));
      const step = solve(A, J.map(u => -dot(u, best.residual)));
      const next = trial(best.vec.map((v, j) => clip(v + step[j], ...ranges[j])));
      if (next && next.loss + 1e-17 < best.loss) {
        best = next;
        damping = max(1e-7, damping / 3);
        improved = true;
        break;
      }
      damping *= 8;
    }
    if (!improved) break;
  }
  const { params, residual } = best;
  const points = data.map(({ strike, iv }, i) => ({ strike, iv, modelIv: residual[i] + iv }));
  if (best.vec.some((v, j) => ranges[j].includes(v))) notes.push('Fit sul limite dei parametri.');
  if (p.T < 7 / 365) notes.push('Scadenza breve. Skew e curvatura poco identificabili.');
  if (best.loss >= data.length * .01 ** 2) notes.push('Scarto RMS almeno 1 punto di volatilità.');
  return { params, points, initialRmse, rmse: sqrt(best.loss / data.length),
    maxError: max(...residual.map(abs)), warnings: notes.concat(warnings(params)) };
}

// Log-log variogram on strictly positive, equally spaced realized variances.
// Return the raw exponent, even outside the rough model's admissible range.
function hurst(rv) {
  if (!(Array.isArray(rv) || ArrayBuffer.isView(rv)) || !(rv.length >= 64))
    throw Error('Servono almeno 64 varianze realizzate consecutive.');
  const x = Array.from(rv, v => {
    if (!Number.isFinite(v) || v <= 0) throw Error('La serie RV contiene dati mancanti o non positivi.');
    return log(v);
  });
  const n = x.length, lags = [];
  for (let lag = 1; lag <= min(20, Math.floor(n / 5)); lag++) {
    let s = 0;
    for (let i = lag; i < n; i++) s += (x[i] - x[i - lag]) ** 2;
    if (!(s > 0)) throw Error('Variogramma degenere. Verifica la serie RV.');
    lags.push({ lag, msd: s / (n - lag) });
  }
  const mean = f => lags.reduce((s, r) => s + f(r), 0) / lags.length;
  const mx = mean(r => log(r.lag)), my = mean(r => log(r.msd));
  const xy = mean(r => (log(r.lag) - mx) * (log(r.msd) - my));
  const xx = mean(r => (log(r.lag) - mx) ** 2), yy = mean(r => (log(r.msd) - my) ** 2);
  return { hurst: .5 * xy / xx, r2: yy > 0 ? min(1, xy * xy / (xx * yy)) : 0, n, lags };
}
// Carr–Madan cross-check. The moment of order (1 + alpha) exists only
// before the explosion time of the real Heston Riccati solution.
function momentTime(p, beta) {
  const b = p.kappa - p.rho * p.volvol * beta;
  const disc = b * b - p.volvol ** 2 * beta * (beta - 1);
  if (disc < 0) return 2 * Math.atan2(sqrt(-disc), -b) / sqrt(-disc);
  if (b >= 0) return Infinity;
  return disc === 0 ? -2 / b : 2 * Math.atanh(sqrt(disc) / -b) / sqrt(disc);
}
function radix2(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    while (j & bit) { j ^= bit; bit >>= 1; }
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len *= 2) {
    const half = len / 2;
    for (let j = 0; j < half; j++) {
      const phase = -2 * PI * j / len, c = Math.cos(phase), s = Math.sin(phase);
      for (let a = j; a < n; a += len) {
        const b = a + half, r = re[b] * c - im[b] * s, i = re[b] * s + im[b] * c;
        re[b] = re[a] - r; im[b] = im[a] - i;
        re[a] += r; im[a] += i;
      }
    }
  }
}
function fft(x) {
  const p = inputs(x);
  const ivar = p.theta * p.T + (p.sigma ** 2 - p.theta) * (-Math.expm1(-p.kappa * p.T) / p.kappa);
  const sd = sqrt(ivar);
  let alpha = 1.5;
  while (alpha > .01 && momentTime(p, 1 + alpha) < 2 * p.T) alpha /= 2;
  if (alpha <= .01) throw Error('Momento insufficiente per la trasformata di Carr–Madan.');
  const beta = 1 + alpha, step = .1 / max(sd, p.volvol * p.T);
  const tmp = { r: 0, i: 0 };
  // Subtract the Black transform before inversion to remove its two poles.
  // This permits normalized frequency spacing even for intraday expiries.
  function transform(n, h, grid) {
    const re = new Float64Array(n), im = new Float64Array(n);
    const dk = 2 * PI / (n * h);
    for (let j = 0; j < n; j++) {
      const u = (j + .5) * h, ar = alpha * beta - u * u, ai = (2 * alpha + 1) * u;
      const amp = exp(.5 * ivar * ar), phase = .5 * ivar * ai;
      const br = amp * Math.cos(phase), bi = amp * Math.sin(phase);
      if (p.volvol < 1e-6) { tmp.r = br; tmp.i = bi; }
      else cf(p, u, tmp, beta);
      const r = tmp.r - br, i = tmp.i - bi;
      const w = (j % 2 ? -1 : 1) * h / (PI * (ar * ar + ai * ai));
      re[j] = w * (r * ar + i * ai);
      im[j] = w * (i * ar - r * ai);
    }
    radix2(re, im);
    const value = m => {
      const k = m * dk, phase = -PI * m / n, j = m + n / 2;
      const adj = exp(-alpha * k) * (re[j] * Math.cos(phase) - im[j] * Math.sin(phase));
      const v = black(k, sd) + adj;
      const intrinsic = max(0, 1 - exp(k));
      if (!Number.isFinite(v) || v < intrinsic - 1e-8 || v > 1 + 1e-8)
        throw Error('Prezzo FFT fuori dai limiti di arbitraggio.');
      return clip(v, intrinsic, 1) * p.forward;
    };
    if (grid) {
      const edge = min(n / 2 - 1, Math.floor(3 * sd / dk));
      const stride = max(1, Math.ceil(edge / 40)), count = Math.floor(edge / stride);
      for (let j = -count; j <= count; j++)
        grid.push({ strike: p.forward * exp(j * stride * dk), call: value(j * stride) });
    }
    return value(0);
  }
  let n = 512;
  if (p.volvol >= 1e-6) {
    while (n <= 16384 && (n * step * sd < 8 || cf(p, n * step, tmp, beta) > 1e-12)) n *= 2;
    if (n > 16384) throw Error('Coda della trasformata FFT oltre il limite della griglia.');
  }
  const grid = [];
  const coarse = transform(n, step), atmCall = transform(2 * n, step / 2, grid);
  const errorEstimate = abs(coarse - atmCall);
  if (errorEstimate > 1e-7 * p.forward) throw Error('Prezzo FFT instabile al raffinamento.');
  return { atmCall, n: 2 * n, alpha, errorEstimate, grid };
}
root.QLVol = Object.freeze({ simulate, call, fit, hurst, cdf, fft });
})(globalThis);
