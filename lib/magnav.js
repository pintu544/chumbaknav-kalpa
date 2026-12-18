// Synthetic magnetic-anomaly navigation utilities. No real sensor or flight data.
export const DEFAULTS = Object.freeze({
  steps: 90,
  seed: 42,
  sensorSigmaNt: 7,
  fieldGradient: 1,
  drift: 0.02,
  particles: 320,
  sweepSeeds: 30,
  sweepSigmasNt: [2.5, 5, 9, 14],
});
export const GPS_MODEL = Object.freeze({
  noiseSigma: 0.004,
  spoofOffsetX: -0.20,
  spoofOffsetY: 0.22,
  spoofRampSteps: 30,
});

export function seededRng(seed = 1) {
  let state = seed >>> 0;
  return () => { state = (1664525 * state + 1013904223) >>> 0; return state / 4294967296; };
}

const sources = [
  { x: 0.22, y: 0.25, strength: 1.3 }, { x: 0.72, y: 0.27, strength: -1.1 },
  { x: 0.45, y: 0.68, strength: 1.5 }, { x: 0.82, y: 0.76, strength: -0.9 },
  { x: 0.16, y: 0.78, strength: 0.75 },
];
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const gaussian = (rng) => {
  const u = Math.max(Number.EPSILON, rng());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng());
};

// Heuristic anomaly field with inverse-square-like falloff; values are nT-like.
export function anomalyField(x, y, gradient = 1) {
  return gradient * sources.reduce((sum, p) => {
    const dx = x - p.x, dy = y - p.y, r2 = dx * dx + dy * dy + 0.003;
    return sum + p.strength * (2 * dy * dy - dx * dx) / (r2 * r2);
  }, 0);
}
export function fieldGradient(x, y, step = 0.003, scale = 1) {
  return {
    x: (anomalyField(x + step, y, scale) - anomalyField(x - step, y, scale)) / (2 * step),
    y: (anomalyField(x, y + step, scale) - anomalyField(x, y - step, scale)) / (2 * step),
  };
}
export function trajectory(steps = DEFAULTS.steps) {
  return Array.from({ length: steps }, (_, i) => {
    const t = steps < 2 ? 0 : i / (steps - 1);
    return { x: 0.1 + 0.78 * t, y: 0.52 + 0.21 * Math.sin(t * Math.PI * 2 - 0.7) + 0.04 * Math.sin(t * Math.PI * 5) };
  });
}
export function deadReckon(path, rng = seededRng(31), drift = DEFAULTS.drift) {
  let x = path[0].x, y = path[0].y;
  return path.map((p, i) => {
    if (i) {
      x += p.x - path[i - 1].x + (rng() - 0.5) * drift;
      y += p.y - path[i - 1].y + (rng() - 0.5) * drift;
    }
    return { x, y };
  });
}

export function gpsTrack(path, { seed = DEFAULTS.seed, mode = 'clean', onset = 0.4, drift = DEFAULTS.drift } = {}) {
  if (!['clean', 'jammed', 'spoofed'].includes(mode)) throw new RangeError(`Unknown GPS mode: ${mode}`);
  const rng = seededRng(seed + 707), onsetStep = Math.floor(onset * path.length);
  let x = path[0].x + gaussian(rng) * GPS_MODEL.noiseSigma, y = path[0].y + gaussian(rng) * GPS_MODEL.noiseSigma;
  return path.map((p, i) => {
    const cleanX = p.x + gaussian(rng) * GPS_MODEL.noiseSigma, cleanY = p.y + gaussian(rng) * GPS_MODEL.noiseSigma;
    if (mode === 'clean' || (mode === 'jammed' && i < onsetStep)) {
      x = cleanX; y = cleanY;
      return { x, y, fix: true };
    }
    if (mode === 'jammed') {
      if (i) {
        x += p.x - path[i - 1].x + (rng() - 0.5) * drift;
        y += p.y - path[i - 1].y + (rng() - 0.5) * drift;
      }
      return { x, y, fix: false };
    }
    const t = clamp((i - onsetStep) / GPS_MODEL.spoofRampSteps);
    const smooth = t * t * (3 - 2 * t);
    return { x: cleanX + GPS_MODEL.spoofOffsetX * smooth, y: cleanY + GPS_MODEL.spoofOffsetY * smooth, fix: true };
  });
}

export function particleFilter(path, {
  seed = DEFAULTS.seed,
  sensorSigmaNt = DEFAULTS.sensorSigmaNt,
  particles: count = DEFAULTS.particles,
  drift = DEFAULTS.drift,
  fieldGradient: gradient = 1,
} = {}) {
  const rng = seededRng(seed);
  const dr = deadReckon(path, seededRng(seed + 101), drift);
  const observationSigma = Math.max(0.001, sensorSigmaNt);
  // Process uncertainty represents per-step DR displacement error, independently of sensor noise.
  const processSigma = drift / Math.sqrt(12);
  let ps = Array.from({ length: count }, () => ({
    x: clamp(path[0].x + gaussian(rng) * 0.025),
    y: clamp(path[0].y + gaussian(rng) * 0.025),
    w: 1 / count,
  }));
  return path.map((truth, i) => {
    if (i) ps = ps.map(p => ({
      x: clamp(p.x + dr[i].x - dr[i - 1].x + gaussian(rng) * processSigma),
      y: clamp(p.y + dr[i].y - dr[i - 1].y + gaussian(rng) * processSigma),
      w: p.w,
    }));
    const observed = anomalyField(truth.x, truth.y, gradient) + gaussian(rng) * observationSigma;
    const logs = ps.map(p => Math.log(p.w + 1e-300) - ((anomalyField(p.x, p.y, gradient) - observed) / observationSigma) ** 2 / 2);
    const peak = Math.max(...logs), weights = logs.map(v => Math.exp(v - peak));
    const total = weights.reduce((a, b) => a + b, 0);
    ps = ps.map((p, j) => ({ ...p, w: weights[j] / total }));
    const estimate = ps.reduce((a, p) => ({ x: a.x + p.x * p.w, y: a.y + p.y * p.w }), { x: 0, y: 0 });
    const ess = 1 / ps.reduce((a, p) => a + p.w * p.w, 0);
    const covariance = ps.reduce((a, p) => ({
      xx: a.xx + p.w * (p.x - estimate.x) ** 2,
      xy: a.xy + p.w * (p.x - estimate.x) * (p.y - estimate.y),
      yy: a.yy + p.w * (p.y - estimate.y) ** 2,
    }), { xx: 0, xy: 0, yy: 0 });
    const spread = Math.sqrt(covariance.xx + covariance.yy);
    if (ess < count * 0.55) {
      const next = [];
      let pos = rng() / count, cum = ps[0].w, j = 0;
      for (let n = 0; n < count; n++) {
        const target = pos + n / count;
        while (target > cum && j < count - 1) cum += ps[++j].w;
        next.push({ ...ps[j], w: 1 / count });
      }
      ps = next;
    }
    return { estimate, particles: ps, ess, covariance, spread };
  });
}

export function trackMetrics(truth, track) {
  const rmse = Math.sqrt(track.reduce((sum, p, i) => sum + (p.x - truth[i].x) ** 2 + (p.y - truth[i].y) ** 2, 0) / track.length);
  const finalError = Math.hypot(track.at(-1).x - truth.at(-1).x, track.at(-1).y - truth.at(-1).y);
  return { rmse, finalError };
}
export function calculateMetrics(truth, estimates, baseline) {
  const filter = trackMetrics(truth, estimates), dr = trackMetrics(truth, baseline);
  return { rmse: filter.rmse, deadReckoningRmse: dr.rmse, finalError: filter.finalError, deadReckoningFinalError: dr.finalError };
}

export function runSweep({
  levels = DEFAULTS.sweepSigmasNt,
  seed = DEFAULTS.seed,
  seeds = DEFAULTS.sweepSeeds,
  steps = DEFAULTS.steps,
  drift = DEFAULTS.drift,
  particles = DEFAULTS.particles,
  scenario = 'higher-drift',
  fieldGradient: gradient = 1,
} = {}) {
  const actualDrift = scenario === 'lower-drift' ? 0.004 : drift;
  const path = trajectory(steps);
  return levels.map(sensorSigmaNt => {
    const all = Array.from({ length: seeds }, (_, offset) => {
      const runSeed = seed + offset;
      const baseline = deadReckon(path, seededRng(runSeed + 101), actualDrift);
      const estimates = particleFilter(path, { seed: runSeed, sensorSigmaNt, particles, drift: actualDrift, fieldGradient: gradient }).map(v => v.estimate);
      return calculateMetrics(path, estimates, baseline);
    });
    const mean = key => all.reduce((sum, row) => sum + row[key], 0) / all.length;
    return { sensorSigmaNt, seedStart: seed, seeds, steps, scenario, fieldGradient: gradient, rmse: mean('rmse'), deadReckoningRmse: mean('deadReckoningRmse'), finalError: mean('finalError'), deadReckoningFinalError: mean('deadReckoningFinalError') };
  });
}

export function exportEvidence({ truth, estimate, deadReckoning, metrics, gpsMode = 'clean', gpsOnset = 0.4, gps, gpsMetrics, seed = DEFAULTS.seed, scenario = 'higher-drift', sensorSigmaNt = DEFAULTS.sensorSigmaNt, fieldGradient: gradient = 1, drift = DEFAULTS.drift, particles = DEFAULTS.particles, steps = truth.length }) {
  const gpsTrackData = gps ?? gpsTrack(truth, { seed, mode: gpsMode, onset: gpsOnset, drift });
  const gpsTrackMetrics = gpsMetrics ?? trackMetrics(truth, gpsTrackData);
  const parameters = { seed, scenario, sensorSigmaNt, fieldGradient: gradient, drift, particles, steps, gpsMode, gpsOnset, gpsNoiseSigma: GPS_MODEL.noiseSigma, gpsSpoofOffsetX: GPS_MODEL.spoofOffsetX, gpsSpoofOffsetY: GPS_MODEL.spoofOffsetY, gpsSpoofRampSteps: GPS_MODEL.spoofRampSteps, gpsModel: 'synthetic GPS error model; not RF jamming/spoofing simulation', initialPosition: 'known true start', fieldModel: 'synthetic heuristic anomaly field; inverse-square-like falloff', data: 'synthetic' };
  return {
    meta: { prototype: 'ChumbakNav', data: 'synthetic', parameters, createdAt: new Date().toISOString() },
    metrics: { ...metrics, gpsRmse: gpsTrackMetrics.rmse, gpsFinalError: gpsTrackMetrics.finalError, units: 'map units', finalParticleSpread: estimate.at(-1).spread },
    trajectory: truth.map((p, i) => ({ step: i, trueX: p.x, trueY: p.y, trueFieldNt: anomalyField(p.x, p.y, gradient), estimateX: estimate[i].estimate.x, estimateY: estimate[i].estimate.y, particleSpread: estimate[i].spread, deadReckoningX: deadReckoning[i].x, deadReckoningY: deadReckoning[i].y, gpsX: gpsTrackData[i].x, gpsY: gpsTrackData[i].y, gpsFix: gpsTrackData[i].fix })),
  };
}
export function evidenceCsv(evidence) {
  const parameters = evidence.meta.parameters;
  const headers = ['step', 'true_x_map', 'true_y_map', 'true_field_nT_like', 'estimate_x_map', 'estimate_y_map', 'particle_spread_map', 'dead_reckoning_x_map', 'dead_reckoning_y_map', 'gps_x_map', 'gps_y_map', 'gps_fix', ...Object.keys(parameters).map(key => `param_${key}`)];
  const rows = [headers, ...evidence.trajectory.map(p => [p.step, p.trueX, p.trueY, p.trueFieldNt, p.estimateX, p.estimateY, p.particleSpread, p.deadReckoningX, p.deadReckoningY, p.gpsX, p.gpsY, p.gpsFix, ...Object.values(parameters)])];
  return rows.map(row => row.join(',')).join('\n');
}
