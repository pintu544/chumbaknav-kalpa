import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS, seededRng, anomalyField, fieldGradient, trajectory, deadReckon, particleFilter, calculateMetrics, runSweep, exportEvidence, evidenceCsv } from '../lib/magnav.js';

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
  const evidence = exportEvidence({ truth, estimate, deadReckoning: baseline, metrics, seed: 11, scenario: 'lower-drift', sensorSigmaNt: 5, fieldGradient: 1.4, drift: 0.004, particles: 80, steps: 4 });
  assert.equal(evidence.meta.data, 'synthetic');
  assert.deepEqual(evidence.meta.parameters, {
    seed: 11, scenario: 'lower-drift', sensorSigmaNt: 5, fieldGradient: 1.4, drift: 0.004, particles: 80, steps: 4,
    initialPosition: 'known true start', fieldModel: 'synthetic heuristic anomaly field; inverse-square-like falloff', data: 'synthetic',
  });
  assert.equal(evidence.metrics.units, 'map units');
  assert.equal(evidence.trajectory.length, 4);
  assert.match(evidenceCsv(evidence), /^step,true_x_map/);
  assert.match(evidenceCsv(evidence), /param_sensorSigmaNt/);
});
