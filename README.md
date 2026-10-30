# ThrowLab — QB mechanics lab

ThrowLab is a browser app for quarterbacks. You film a throw, and it:

* **times every phase of the motion** (set → load → stride → rotation → arm acceleration → release → follow-through). The phases show up as a colour-coded timeline you can scrub, with start, duration and end in ms.
* **traces the ball path**, as a trail on the video and as a 2-D plot relative to the body. The in-hand path comes from the pose. The flight comes from motion tracking, and you can fix it by tapping the ball.
* **compares you against reference QBs** that you upload. Both clips are synced on release and shown side by side or as a ghost overlay. You get per-phase ms deltas, a ball-path overlay with deviation metrics and release-angle/height differences, and short text insights.

Everything runs on-device. Videos stay in the browser (IndexedDB) and are never uploaded. The MediaPipe WASM runtime and both pose models ship in `public/`, so the built app works offline.

## Quick start

```bash
npm install
npm run dev          # http://localhost:5173
npm test             # unit tests for the analysis modules (vitest)
npm run build        # type-check + production build into dist/
npm run serve        # serve dist/ on http://localhost:4173  (or: npm run preview)
```

Camera recording needs a secure context: `localhost`, or HTTPS when you open it from a phone.

Optional browser checks (Playwright, run against a served `dist/`):

```bash
npx playwright install chromium        # or set CHROME=/path/to/chrome
npm run screens                        # demo walkthrough → screenshots/*.png
npm run e2e                            # fake-camera record, real-video upload, ball edit, compare
node scripts/realvideo.mjs <video> [session|reference] "<name>" <shotPrefix>   # analyze any clip, dump summary
```

## Using it

1. **Library → Try demo data** loads two *synthetic* stick-figure throws, clearly labelled DEMO, so you can explore every screen without filming.
2. **Capture**: record with the camera (framing guide, 0/3/5 s countdown, 15 s cap) or upload a clip. Mark it as *My throw* or *Reference QB*. If needed, pick the model (Full/Lite), analysis fps and throwing hand.
3. **Session review**:
   * The video has skeleton, ball-trail, joint-angle and phase overlays.
   * Transport supports 0.1×–2× speed, frame stepping and loop.
   * The Phases / Ball path / Metrics tabs give the numbers. *Edit ball* lets you tap the ball on frames and re-track from that tap.
4. **Compare**:
   * Pick an athlete clip and a reference, or swap them. Star a reference to make it the default.
   * Choose side-by-side or overlay, then scrub the shared release-aligned clock (τ = ms from release).
   * Export JSON or a PNG report.

### Keyboard

| Key | Action |
| --- | --- |
| Space / K | play / pause |
| ← → or , . | step 1 frame (Shift = 10) |
| Home / End | start / end |
| [ ] | slower / faster |
| R | jump to release |
| 1–7 | jump to phase |
| S / B / A | toggle skeleton / ball / angles |
| E | ball edit mode (real clips) |
| O | compare: toggle overlay |
| ? | help |

### Filming tips (also in the in-app Help)

* Film **side-on**, perpendicular to the throwing direction, with the whole body in frame and some room toward the target.
* Keep the camera **still**, ideally on a tripod at chest height.
* Use **60 fps or higher** (slo-mo works too). At 30 fps, release timing is only accurate to ±33 ms.
* Use good light, a contrasting background and one person in frame. Trim the clip to the throw (2–6 s).

## Project layout

```
src/analysis/   pure, unit-tested analysis (no DOM): signal, phases, ballTrack, metrics, compare, analyze, demo
src/lib/        browser glue: pose (MediaPipe), video, ballRunner, db (IndexedDB), draw, exporters, clock, align
src/components/ Stage (video + canvas overlays), Timeline, Transport, PathPlot, PhaseTable, HelpPanel, ui
src/views/      Library, Capture, Processing, Session, Compare
tests/          vitest suites on synthetic landmark data
public/         mediapipe/wasm/*, models/pose_landmarker_{lite,full}.task, favicon
scripts/        Playwright screenshot / e2e / real-video scripts, offline frame analyzer
screenshots/    captured screens (desktop + mobile, demo + real clips)
```

See **ARCHITECTURE.md** for how the analysis works and for its limitations.

## Credits

* Pose estimation: [MediaPipe Pose Landmarker](https://developers.google.com/mediapipe) (Apache-2.0). The WASM and models are bundled.
* The `real-*` and `flow-*` screenshots use two Wikimedia Commons clips, which are **not** included in this repo:
  * "Throwing-slowmotion-man2013-stabilized.webm" by Nesnad, CC BY 4.0.
  * "Hyun-jin Ryu Pitching motion.webm" by Johnmaxmena2, CC BY-SA 4.0.
