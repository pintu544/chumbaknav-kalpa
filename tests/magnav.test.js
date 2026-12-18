import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS, GPS_MODEL, seededRng, anomalyField, fieldGradient, trajectory, deadReckon, particleFilter, calculateMetrics, gpsTrack, trackMetrics, runSweep, exportEvidence, evidenceCsv } from '../lib/magnav.js';

test('seeded RNG and full filter run are deterministic', () => {
  assert.equal(seededRng(9)(), seededRng(9)());
  const path = trajectory(30);
  assert.deepEqual(particleFilter(path, { seed: 3 }), particleFilter(path, { seed: 3 }));
});

test('heuristic field and scaled gradient are finite and scale together', () => {
  for (const [x, y] of [[0, 0], [0.5, 0.5], [1, 1]]) {
    assert.ok(Number.isFinite(anomalyField(x, y)));
    const g = fieldGradient(x, y), scaled = fieldGradient(x, y, 0.003, 2);
    assert.ok(Number.isFinite(g.x) && Number.isFinite(g.y));
    assert.ok(Math.abs(scaled.x - 2 * g.x) < 1e-7);
    assert.ok(Math.abs(scaled.y - 2 * g.y) < 1e-7);
  }
  const values = trajectory().map(p => anomalyField(p.x, p.y));
  assert.ok(Math.max(...values) - Math.min(...values) > 100);
});

test('filter beats dead reckoning on average across seeds 1–30 at UI defaults', () => {
  const path = trajectory(DEFAULTS.steps);
  let filterTotal = 0, deadReckoningTotal = 0;
  for (let seed = 1; seed <= 30; seed++) {
    const baseline = deadReckon(path, seededRng(seed + 101), DEFAULTS.drift);
    const estimates = particleFilter(path, { seed }).map(row => row.estimate);
    const metrics = calculateMetrics(path, estimates, baseline);
    filterTotal += metrics.rmse;
    deadReckoningTotal += metrics.deadReckoningRmse;
  }
  assert.ok(filterTotal / 30 < deadReckoningTotal / 30, `${filterTotal / 30} should be less than ${deadReckoningTotal / 30}`);
});

test('particle weights normalize and spread reports a finite uncertainty', () => {
  for (const row of particleFilter(trajectory(24), { seed: 2, sensorSigmaNt: 6 })) {
    assert.ok(Math.abs(row.particles.reduce((sum, p) => sum + p.w, 0) - 1) < 1e-9);
    assert.ok(Number.isFinite(row.spread) && row.spread >= 0);
  }
});

test('metrics are correct on a simple offset', () => {
  const truth = [{ x: 0, y: 0 }, { x: 1, y: 0 }], estimate = [{ x: 1, y: 0 }, { x: 1, y: 1 }];
  const metrics = calculateMetrics(truth, estimate, estimate);
  assert.equal(metrics.rmse, 1);
  assert.equal(metrics.finalError, 1);
  assert.equal(metrics.deadReckoningFinalError, 1);
});

test('synthetic GPS modes are deterministic and expose expected error behavior', () => {
  const path = trajectory(DEFAULTS.steps), options = { seed: 42, drift: DEFAULTS.drift };
  const onsetStep = Math.floor(0.4 * path.length);
  const clean = gpsTrack(path, { ...options, mode: 'clean' });
  const jammed = gpsTrack(path, { ...options, mode: 'jammed' });
  const spoofed = gpsTrack(path, { ...options, mode: 'spoofed' });
  assert.deepEqual(gpsTrack(path, { ...options, mode: 'jammed' }), jammed);
  assert.ok(trackMetrics(path, clean).rmse < 0.01);
  assert.ok(jammed.slice(0, onsetStep).every(p => p.fix));
  assert.ok(jammed.slice(onsetStep).every(p => !p.fix));
  assert.ok(trackMetrics(path, jammed).rmse > trackMetrics(path, clean).rmse);
  assert.ok(trackMetrics(path, jammed).finalError > trackMetrics(path, clean).finalError);
  assert.ok(spoofed.every(p => p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1));
  assert.ok(trackMetrics(path, spoofed).finalError > 0.2);
  assert.ok(trackMetrics(path, spoofed).finalError > trackMetrics(path, jammed).finalError);
  assert.throws(() => gpsTrack(path, { mode: 'unknown' }), RangeError);
});

test('default filter beats jammed GPS on seed 42 and in mean across seeds 42–71', () => {
  const path = trajectory(DEFAULTS.steps);
  const filterMetrics = seed => trackMetrics(path, particleFilter(path, { seed, drift: DEFAULTS.drift }).map(row => row.estimate));
  const jammedMetrics = seed => trackMetrics(path, gpsTrack(path, { seed, mode: 'jammed', onset: 0.4, drift: DEFAULTS.drift }));
  const filter42 = filterMetrics(42), jammed42 = jammedMetrics(42);
  assert.ok(filter42.rmse < jammed42.rmse, `${filter42.rmse} should be less than ${jammed42.rmse}`);
  assert.ok(filter42.finalError < jammed42.finalError, `${filter42.finalError} should be less than ${jammed42.finalError}`);
  let filterTotal = 0, jammedTotal = 0;
  for (let seed = 42; seed <= 71; seed++) {
    filterTotal += filterMetrics(seed).rmse;
    jammedTotal += jammedMetrics(seed).rmse;
  }
  assert.ok(filterTotal / 30 < jammedTotal / 30, `${filterTotal / 30} should be less than ${jammedTotal / 30}`);
});

test('GPS scenario generation does not affect particle filter estimates', () => {
  const path = trajectory(24), before = particleFilter(path, { seed: 42 });
  for (const mode of ['clean', 'jammed', 'spoofed']) gpsTrack(path, { seed: 42, mode });
  assert.deepEqual(particleFilter(path, { seed: 42 }), before);
});

test('sweep averages multiple seeds and respects its run controls', () => {
  const options = { levels: [6], seed: 4, seeds: 3, steps: 12, scenario: 'lower-drift', fieldGradient: 1.5, particles: 80 };
  const [row] = runSweep(options);
  assert.equal(row.sensorSigmaNt, 6);
  assert.equal(row.seeds, 3);
  assert.equal(row.steps, 12);
  assert.equal(row.scenario, 'lower-drift');
  assert.equal(row.fieldGradient, 1.5);
  assert.equal(row.deadReckoningRmse < 0.02, true);
});

test('JSON and CSV evidence include every reproduction parameter and map units', () => {
  const truth = trajectory(4), baseline = deadReckon(truth), estimate = particleFilter(truth, { seed: 11, particles: 80 });
  const metrics = calculateMetrics(truth, estimate.map(row => row.estimate), baseline);
  const legacyEvidence = exportEvidence({ truth, estimate, deadReckoning: baseline, metrics });
  assert.equal(legacyEvidence.meta.parameters.gpsMode, 'clean');
  assert.equal(legacyEvidence.trajectory[0].gpsFix, true);
  const gpsMode = 'spoofed', gpsOnset = 0.3, gps = gpsTrack(truth, { seed: 11, mode: gpsMode, onset: gpsOnset, drift: 0.004 }), gpsMetrics = trackMetrics(truth, gps);
  const evidence = exportEvidence({ truth, estimate, deadReckoning: baseline, metrics, gpsMode, gpsOnset, gps, gpsMetrics, seed: 11, scenario: 'lower-drift', sensorSigmaNt: 5, fieldGradient: 1.4, drift: 0.004, particles: 80, steps: 4 });
  assert.equal(evidence.meta.data, 'synthetic');
  assert.deepEqual(evidence.meta.parameters, {
    seed: 11, scenario: 'lower-drift', sensorSigmaNt: 5, fieldGradient: 1.4, drift: 0.004, particles: 80, steps: 4,
    gpsNoiseSigma: GPS_MODEL.noiseSigma, gpsSpoofOffsetX: GPS_MODEL.spoofOffsetX, gpsSpoofOffsetY: GPS_MODEL.spoofOffsetY, gpsSpoofRampSteps: GPS_MODEL.spoofRampSteps,
    gpsMode: 'spoofed', gpsOnset: 0.3, gpsModel: 'synthetic GPS error model; not RF jamming/spoofing simulation',
    initialPosition: 'known true start', fieldModel: 'synthetic heuristic anomaly field; inverse-square-like falloff', data: 'synthetic',
  });
  assert.equal(evidence.metrics.units, 'map units');
  assert.equal(evidence.metrics.gpsRmse, gpsMetrics.rmse);
  assert.equal(evidence.metrics.gpsFinalError, gpsMetrics.finalError);
  assert.equal(evidence.trajectory.length, 4);
  assert.equal(evidence.trajectory[0].gpsFix, true);
  assert.equal(evidence.trajectory[0].gpsX, gps[0].x);
  assert.match(evidenceCsv(evidence), /^step,true_x_map/);
  assert.match(evidenceCsv(evidence), /param_sensorSigmaNt/);
  assert.match(evidenceCsv(evidence), /gps_x_map,gps_y_map,gps_fix/);
});
