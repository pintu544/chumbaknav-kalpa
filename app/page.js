'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { anomalyField, trajectory, deadReckon, particleFilter, seededRng, calculateMetrics, gpsTrack, trackMetrics, runSweep, exportEvidence, evidenceCsv, DEFAULTS } from '../lib/magnav.js';

const words = {
  en: {
    title: 'ChumbakNav', sub: 'Magnetic navigation workbench', run: 'Run simulation', scenario: 'Synthetic drift scenario',
    high: 'Higher dead-reckoning drift', low: 'Lower dead-reckoning drift', sensor: 'Magnetic sensor noise (σ)', gradient: 'Map field scale',
    match: 'Field matching', tag: 'SYNTHETIC FIELD', true: 'True path', filter: 'Particle estimate', drPath: 'Dead reckoning', particles: 'Particle spread',
    gps: 'Synthetic GPS track', gpsJammedTrack: 'Jammed GPS track — coasts on dead reckoning; no GPS position after onset', gpsThreat: 'GPS threat scenario', gpsClean: 'Clean', gpsJammed: 'Jammed', gpsSpoofed: 'Spoofed', onset: 'Threat onset',
    gpsRmse: 'GPS RMSE', gpsFinal: 'GPS final error', gpsTruth: 'Synthetic GPS error model only — no RF jamming or spoofing is simulated. The magnetic filter never consumes GPS, so its estimate is unchanged by this threat toggle. When jammed, no GPS position is produced after onset; the dashed track coasts on dead reckoning from the last fix using the same synthetic drift setting.',
    rmse: 'Filter RMSE', dr: 'Dead-reckoning RMSE', final: 'Filter final error', drFinal: 'DR final error', spread: 'Final particle spread', ess: 'Particle ESS',
    sweep: 'Sensor-noise sweep', json: 'Export JSON', csv: 'Export CSV', honesty: 'What this prototype shows',
    note: 'Synthetic preparation prototype · no real sensor, flight, GPS, or public data is used. GPS tracks use a synthetic GPS error model only; no RF jamming or spoofing is simulated. Results are illustrative, not validated navigation performance.',
    plan: 'In-window plan: rebuild against the exact brief and evaluate with public MagNav flight data if permitted.', ai: 'AI use: code and test authoring assistance.',
    start: 'Known true start position is supplied to both the filter and dead-reckoning baseline.',
    sweepNote: 'Mean across 30 deterministic seeds · synthetic readings · current steps and scenario.',
    sweepSigma: 'Sensor σ (nT-like)', sweepFilter: 'Filter RMSE (map units)', sweepDr: 'DR RMSE (map units)', sweepFinal: 'Filter final error (map units)',
    canvas: 'Map of the synthetic heuristic anomaly field with true, particle-estimated, dead-reckoning, and synthetic GPS paths and the final particle spread.',
    spreadTitle: 'Final particle spread (map units)',
    uncertainty: 'Particle spread over time', uncertaintyAxis: 'Step → · spread (map units)',
  },
  hi: {
    title: 'चुम्बकNav', sub: 'चुंबकीय नेविगेशन कार्यक्षेत्र', run: 'सिमुलेशन चलाएँ', scenario: 'सिंथेटिक ड्रिफ्ट परिदृश्य',
    high: 'अधिक डेड रेकनिंग ड्रिफ्ट', low: 'कम डेड रेकनिंग ड्रिफ्ट', sensor: 'चुंबकीय सेंसर शोर (σ)', gradient: 'मैप फ़ील्ड स्केल',
    match: 'फ़ील्ड मिलान', tag: 'सिंथेटिक फ़ील्ड', true: 'वास्तविक पथ', filter: 'पार्टिकल अनुमान', drPath: 'डेड रेकनिंग', particles: 'पार्टिकल फैलाव',
    gps: 'सिंथेटिक GPS पथ', gpsJammedTrack: 'जैम किया गया GPS पथ — डेड रेकनिंग से आगे बढ़ता है; शुरुआत के बाद GPS स्थिति नहीं', gpsThreat: 'GPS खतरे का परिदृश्य', gpsClean: 'साफ़', gpsJammed: 'जैम किया गया', gpsSpoofed: 'स्पूफ़ किया गया', onset: 'खतरे की शुरुआत',
    gpsRmse: 'GPS RMSE', gpsFinal: 'GPS की अंतिम त्रुटि', gpsTruth: 'केवल सिंथेटिक GPS त्रुटि मॉडल — RF जैमिंग या स्पूफ़िंग का सिमुलेशन नहीं। चुंबकीय फ़िल्टर GPS का उपयोग नहीं करता, इसलिए खतरे के टॉगल से उसका अनुमान नहीं बदलता। जैम होने पर शुरुआत के बाद GPS स्थिति नहीं बनती; डैश वाली रेखा आख़िरी फ़िक्स से डेड रेकनिंग के आधार पर, उसी सिंथेटिक ड्रिफ्ट सेटिंग का उपयोग करके आगे बढ़ती है।',
    rmse: 'फ़िल्टर RMSE', dr: 'डेड रेकनिंग RMSE', final: 'फ़िल्टर की अंतिम त्रुटि', drFinal: 'DR की अंतिम त्रुटि', spread: 'अंतिम पार्टिकल फैलाव', ess: 'पार्टिकल ESS',
    sweep: 'सेंसर शोर परीक्षण', json: 'JSON निर्यात', csv: 'CSV निर्यात', honesty: 'यह प्रोटोटाइप क्या दिखाता है',
    note: 'सिंथेटिक तैयारी प्रोटोटाइप · कोई वास्तविक सेंसर, उड़ान, GPS या सार्वजनिक डेटा उपयोग नहीं हुआ। GPS पथ केवल सिंथेटिक GPS त्रुटि मॉडल से बने हैं; RF जैमिंग या स्पूफ़िंग का सिमुलेशन नहीं है। परिणाम केवल उदाहरण हैं, सत्यापित नेविगेशन प्रदर्शन नहीं।',
    plan: 'कार्यक्रम के दौरान: सटीक विवरण के अनुसार पुनर्निर्माण और अनुमति होने पर सार्वजनिक MagNav उड़ान डेटा से मूल्यांकन।', ai: 'AI उपयोग: कोड और परीक्षण लेखन में सहायता।',
    start: 'फ़िल्टर और डेड रेकनिंग, दोनों को शुरुआती वास्तविक स्थिति पहले से दी जाती है।',
    sweepNote: '30 नियतात्मक सीड का औसत · सिंथेटिक रीडिंग · मौजूदा चरण और परिदृश्य।',
    sweepSigma: 'सेंसर σ (nT-जैसा)', sweepFilter: 'फ़िल्टर RMSE (मैप इकाई)', sweepDr: 'DR RMSE (मैप इकाई)', sweepFinal: 'फ़िल्टर अंतिम त्रुटि (मैप इकाई)',
    canvas: 'सिंथेटिक हीयूरिस्टिक विसंगति फ़ील्ड का मैप, जिसमें वास्तविक, पार्टिकल अनुमान, डेड रेकनिंग और सिंथेटिक GPS पथ तथा अंतिम पार्टिकल फैलाव दिखाया गया है।',
    spreadTitle: 'अंतिम पार्टिकल फैलाव (मैप इकाई)',
    uncertainty: 'समय के साथ पार्टिकल फैलाव', uncertaintyAxis: 'चरण → · फैलाव (मैप इकाई)',
  },
};

export default function Page() {
  const canvas = useRef(null);
  const [seed, setSeed] = useState(DEFAULTS.seed);
  const [sensorSigmaNt, setSensorSigmaNt] = useState(DEFAULTS.sensorSigmaNt);
  const [gradient, setGradient] = useState(DEFAULTS.fieldGradient);
  const [scenario, setScenario] = useState('higher-drift');
  const [gpsMode, setGpsMode] = useState('jammed');
  const [gpsOnset, setGpsOnset] = useState(0.4);
  const [lang, setLang] = useState('en');
  const t = words[lang];
  const steps = DEFAULTS.steps;
  const particles = DEFAULTS.particles;
  const drift = scenario === 'lower-drift' ? 0.004 : DEFAULTS.drift;
  const path = useMemo(() => trajectory(steps), [steps]);
  const dr = useMemo(() => deadReckon(path, seededRng(seed + 101), drift), [path, seed, drift]);
  const filtered = useMemo(() => particleFilter(path, { seed, sensorSigmaNt, fieldGradient: gradient, drift, particles }), [path, seed, sensorSigmaNt, gradient, drift, particles]);
  const est = useMemo(() => filtered.map(row => row.estimate), [filtered]);
  const metrics = useMemo(() => calculateMetrics(path, est, dr), [path, est, dr]);
  const gps = useMemo(() => gpsTrack(path, { seed, mode: gpsMode, onset: gpsOnset, drift }), [path, seed, gpsMode, gpsOnset, drift]);
  const gpsMetrics = useMemo(() => trackMetrics(path, gps), [path, gps]);
  const gpsTrackLabel = gpsMode === 'jammed' ? t.gpsJammedTrack : t.gps;
  const last = filtered.at(-1);
  const spreadSeries = filtered.map(row => row.spread);
  const spreadMax = Math.max(...spreadSeries);
  const sweep = useMemo(() => runSweep({ seed: 1, seeds: 30, steps, scenario, drift, particles, fieldGradient: gradient }), [steps, scenario, drift, particles, gradient]);

  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  useEffect(() => {
    const c = canvas.current;
    if (!c) return undefined;
    const drawCanvas = () => {
      const box = c.getBoundingClientRect();
      if (!box.width || !box.height) return;
      const dpr = window.devicePixelRatio || 1;
      c.width = Math.round(box.width * dpr); c.height = Math.round(box.height * dpr);
      const ctx = c.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const w = box.width, h = box.height;
      ctx.fillStyle = '#081713'; ctx.fillRect(0, 0, w, h);
      const cell = 12;
      for (let y = 0; y < h; y += cell) for (let x = 0; x < w; x += cell) {
        const v = anomalyField(x / w, y / h, gradient);
        const opacity = Math.min(0.62, Math.abs(v) / 500);
        ctx.fillStyle = v > 0 ? `rgba(111,183,119,${opacity})` : `rgba(86,145,187,${opacity})`;
        ctx.fillRect(x, y, cell, cell);
      }
      ctx.strokeStyle = '#243b32'; ctx.lineWidth = 1;
      for (let x = 0; x < w; x += w / 10) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
      for (let y = 0; y < h; y += h / 8) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
      const draw = (arr, color, width) => {
        ctx.beginPath(); arr.forEach((p, i) => { const x = p.x * w, y = p.y * h; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
        ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke();
      };
      draw(dr, '#ecad69', 2); draw(est, '#6ac8b5', 2.4);
      ctx.setLineDash([6, 4]); draw(gps, '#e06c5a', 1.8); ctx.setLineDash([]);
      if (gpsMode !== 'clean') {
        const onsetPoint = gps[Math.floor(gpsOnset * gps.length)];
        ctx.beginPath(); ctx.arc(onsetPoint.x * w, onsetPoint.y * h, 5, 0, Math.PI * 2);
        ctx.fillStyle = '#f3eee0'; ctx.fill(); ctx.strokeStyle = '#e06c5a'; ctx.lineWidth = 2; ctx.stroke();
      }
      draw(path, '#f3eee0', 1.5);
      const spreadRadius = Math.min(30, Math.max(3, last.spread * w * 2));
      ctx.beginPath(); ctx.arc(last.estimate.x * w, last.estimate.y * h, spreadRadius, 0, Math.PI * 2);
      ctx.strokeStyle = '#a8d978aa'; ctx.setLineDash([4, 3]); ctx.stroke(); ctx.setLineDash([]);
      last.particles.filter((_, i) => i % 8 === 0).forEach(p => {
        ctx.fillStyle = '#a8d978aa'; ctx.beginPath(); ctx.arc(p.x * w, p.y * h, 2, 0, Math.PI * 2); ctx.fill();
      });
      ctx.font = '12px system-ui';
      let labelX = 12, labelY = 18;
      [[t.true, '#f3eee0'], [t.filter, '#6ac8b5'], [t.drPath, '#ecad69'], [gpsTrackLabel, '#e06c5a'], [t.particles, '#a8d978']].forEach(([label, color]) => {
        const labelWidth = ctx.measureText(label).width;
        if (labelX + labelWidth > w - 10) { labelX = 12; labelY += 16; }
        ctx.fillStyle = color; ctx.fillText(label, labelX, labelY);
        labelX += labelWidth + 14;
      });
    };
    drawCanvas();
    const observer = new ResizeObserver(drawCanvas);
    observer.observe(c);
    return () => observer.disconnect();
  }, [path, dr, est, gps, last, gradient, lang, gpsMode, gpsOnset, gpsTrackLabel, t]);

  const save = (type) => {
    const data = exportEvidence({ truth: path, estimate: filtered, deadReckoning: dr, metrics, gpsMode, gpsOnset, gps, gpsMetrics, seed, scenario, sensorSigmaNt, fieldGradient: gradient, drift, particles, steps });
    const blob = new Blob([type === 'json' ? JSON.stringify(data, null, 2) : evidenceCsv(data)], { type: type === 'json' ? 'application/json' : 'text/csv' });
    const url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = `chumbaknav-evidence.${type}`; a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return <main>
    <header><div><h1>{t.title}</h1><p>{t.sub}</p></div><button className="toggle" onClick={() => setLang(lang === 'en' ? 'hi' : 'en')} aria-label="Toggle language">{lang === 'en' ? 'हिंदी' : 'English'}</button></header>
    <div className="layout">
      <section className="visual"><div className="plothead"><h2>{t.match}</h2><span className="tag">{t.tag}</span></div>
        <canvas ref={canvas} aria-label={`${t.canvas} ${gpsTrackLabel}. ${t.gpsTruth}`} />
        <div className="legend"><span><i className="white" />{t.true}</span><span><i className="teal" />{t.filter}</span><span><i className="amber" />{t.drPath}</span><span><i className="gps" />{gpsTrackLabel}</span><span><i className="green" />{t.particles}</span></div>
        <section className="uncertainty"><div className="uncertainty-head"><h2>{t.uncertainty}</h2><span>{spreadMax.toFixed(3)} {lang === 'en' ? 'max' : 'अधिकतम'}</span></div>
          <svg viewBox="0 0 720 150" role="img" aria-label={t.uncertainty}>
            <line x1="42" y1="12" x2="42" y2="120" /><line x1="42" y1="120" x2="710" y2="120" />
            <text x="4" y="18">{spreadMax.toFixed(3)}</text>
            <path d={spreadSeries.map((spread, i) => `${i ? 'L' : 'M'} ${42 + i * 668 / Math.max(1, spreadSeries.length - 1)} ${120 - spread / Math.max(spreadMax, 0.0001) * 100}`).join(' ')} />
          </svg><p>{t.uncertaintyAxis}</p>
        </section>
      </section>
      <aside>
        <label>{t.gpsThreat}<select value={gpsMode} onChange={e => setGpsMode(e.target.value)}><option value="clean">{t.gpsClean}</option><option value="jammed">{t.gpsJammed}</option><option value="spoofed">{t.gpsSpoofed}</option></select></label>
        <label>{t.onset}<output>{Math.round(gpsOnset * 100)}%</output><input type="range" min="10" max="80" step="1" value={Math.round(gpsOnset * 100)} onChange={e => setGpsOnset(+e.target.value / 100)} /></label>
        <label>{t.scenario}<select value={scenario} onChange={e => setScenario(e.target.value)}><option value="higher-drift">{t.high}</option><option value="lower-drift">{t.low}</option></select></label>
        <label>{t.sensor}<output>{sensorSigmaNt.toFixed(1)} nT*</output><input type="range" min="2" max="18" step="0.5" value={sensorSigmaNt} onChange={e => setSensorSigmaNt(+e.target.value)} /></label>
        <label>{t.gradient}<output>{gradient.toFixed(1)}×</output><input type="range" min="0.5" max="2" step="0.1" value={gradient} onChange={e => setGradient(+e.target.value)} /></label>
        <button className="primary" onClick={() => setSeed(current => current + 1)}>{t.run} <span aria-hidden="true">↗</span></button>
        <p className="start-note">{t.start}</p>
        <p className="start-note">{t.gpsTruth}</p>
        <div className="metrics">
          <div><small>{t.rmse} ({lang === 'en' ? 'map units' : 'मैप इकाई'})</small><b>{metrics.rmse.toFixed(3)}</b></div>
          <div><small>{t.dr} ({lang === 'en' ? 'map units' : 'मैप इकाई'})</small><b>{metrics.deadReckoningRmse.toFixed(3)}</b></div>
          <div><small>{t.final} ({lang === 'en' ? 'map units' : 'मैप इकाई'})</small><b>{metrics.finalError.toFixed(3)}</b></div>
          <div><small>{t.drFinal} ({lang === 'en' ? 'map units' : 'मैप इकाई'})</small><b>{metrics.deadReckoningFinalError.toFixed(3)}</b></div>
          <div><small>{t.gpsRmse} ({lang === 'en' ? 'map units' : 'मैप इकाई'})</small><b>{gpsMetrics.rmse.toFixed(3)}</b></div>
          <div><small>{t.gpsFinal} ({lang === 'en' ? 'map units' : 'मैप इकाई'})</small><b>{gpsMetrics.finalError.toFixed(3)}</b></div>
          <div><small>{t.spread} ({lang === 'en' ? 'map units' : 'मैप इकाई'})</small><b>{last.spread.toFixed(3)}</b></div>
          <div><small>{t.ess}</small><b>{last.ess.toFixed(0)} / {last.particles.length}</b></div>
        </div>
        <div className="exports"><button onClick={() => save('json')}>{t.json}</button><button onClick={() => save('csv')}>{t.csv}</button></div>
      </aside>
    </div>
    <section className="sweep"><div><h2>{t.sweep}</h2><p>{t.sweepNote}</p></div><table><thead><tr><th>{t.sweepSigma}</th><th>{t.sweepFilter}</th><th>{t.sweepDr}</th><th>{t.sweepFinal}</th></tr></thead><tbody>{sweep.map(row => <tr key={row.sensorSigmaNt}><td>{row.sensorSigmaNt.toFixed(1)}</td><td>{row.rmse.toFixed(3)}</td><td>{row.deadReckoningRmse.toFixed(3)}</td><td>{row.finalError.toFixed(3)}</td></tr>)}</tbody></table></section>
    <footer><h2>{t.honesty}</h2><p>{t.note}</p><p>{t.plan}</p><p>{t.ai}</p><p>{t.start}</p><p>{t.gpsTruth}</p><p>* {lang === 'en' ? 'nT-like is a scale label for synthetic field values, not a calibrated physical sensor unit.' : 'nT-जैसा सिंथेटिक फ़ील्ड मानों का पैमाना है, कैलिब्रेटेड भौतिक सेंसर इकाई नहीं।'}</p></footer>
  </main>;
}
