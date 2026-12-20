# ChumbakNav

**Live demo:** https://chumbaknav-kalpa.vercel.app

ChumbakNav is a **declared pre-kickoff preparation prototype** for exploring GPS-denied magnetic-anomaly navigation. It uses a seeded synthetic heuristic anomaly field with inverse-square-like falloff, a generated trajectory, a dead-reckoning baseline with configurable synthetic drift, Gaussian magnetic observation noise, and a particle filter. Both methods are given the known true start position. The dashboard also includes clean, jammed, and spoofed synthetic GPS error scenarios. This is a synthetic GPS error model only; it does not simulate RF jamming or spoofing. The magnetic filter never consumes GPS, so its estimate is unchanged by the GPS scenario. When jammed, no GPS position is produced after onset; the dashed track coasts on dead reckoning from the last fix using the same synthetic drift setting as the dead-reckoning baseline. The dashboard includes a particle-spread-over-time chart. The canvas and metrics are illustrative only; they do not establish real-world position accuracy.

## Run locally

Requires Node.js compatible with Next.js 16.

```sh
npm install
npm run dev
npm test
```

## Evidence and data

JSON and CSV exports include the synthetic run parameters, GPS scenario and onset, GPS model constants, GPS metrics with map units, and per-step true/filter/dead-reckoning/GPS coordinates and GPS fix flags. The GPS threat scenarios use a synthetic GPS error model only; no RF jamming or spoofing is simulated. The field noise slider uses a Gaussian observation standard deviation in nT-like synthetic units; those values are not calibrated physical sensor units. The map field scale multiplies the field used by both observations and matching. No PII, credentials, or secrets are included. This prototype does not use public flight data or real sensor data.

## Prep and in-window plan

This work was created before the Kalpa kickoff and must be declared as prior preparation. During the event window, rebuild or extend it against the exact statement released at kickoff. If the statement and rules permit, replace the synthetic field/data with suitable public MagNav flight data and document provenance, preprocessing, limitations, and reproducible evaluation. Do not present this preparation prototype as work built during the event.

## AI use

AI tools assisted with code and test authoring. Human review and validation against real public data remain necessary; current results are synthetic and unvalidated.
