# ThrowLab: architecture, method and limitations

## Overview

ThrowLab is a static single-page app (Vite + React 18 + TypeScript) with no backend.

```
Capture (MediaRecorder | file) ─► IndexedDB record (video Blob)
        │
        ▼
Processing view
  1. loadVideo + estimateFps (requestVideoFrameCallback; snaps to 24/25/30/50/60/120)
  2. MediaPipe PoseLandmarker (VIDEO mode, GPU → CPU fallback), one seek per analysis frame
  3. detectPhases()        ── src/analysis/phases.ts
  4. ball: hand path + trackFlight() on down-scaled frames ── src/analysis/ballTrack.ts, src/lib/ballRunner.ts
  5. computeBallMetrics()  ── src/analysis/metrics.ts
  6. thumbnail → save Analysis into the record
        │
        ▼
Session view (Stage + Timeline + tabs)   Compare view (compareAnalyses, release-aligned clock)
```

* Everything under `src/analysis/` is pure TypeScript with no DOM. It is unit-tested in Node on synthetic landmark streams, including `demo.ts`, a parametric stick-figure throw with known ground-truth event times.
* The MediaPipe WASM (`public/mediapipe/wasm`) and the `.task` models (`public/models`) ship with the app. The pose runtime is loaded relative to `document.baseURI`, so `dist/` works from any sub-path and offline.
* An offline run with all non-localhost requests blocked analyzed a real clip successfully.
* Playback uses one requestAnimationFrame clock (`useClock`), not the media element. Each `<video>` is slaved to that clock with drift correction. This keeps multi-video comparison and the 0.1× speed consistent, and it also drives demo sessions, which have no video.

## Phase detection (heuristics)

Coordinates are aspect-corrected and normalized by the median torso length, so speeds are in torso-lengths per second and do not depend on resolution or distance. Each landmark series is gap-filled and Gaussian-smoothed, with sigma scaled to fps.

| Event | Rule |
| --- | --- |
| Throwing hand | The wrist with the higher 97th-percentile speed. Can be overridden in the UI. |
| **Release** | Peak throwing-wrist speed |
| Throw direction | Sign of the wrist's horizontal velocity at release |
| Stride start / **foot plant** | Lead-ankle speed peak within 1.6 s before release. Threshold crossings (max(15 % of peak, 0.35)) before and after that peak give stride start and plant. |
| Max layback | Wrist furthest behind the throwing shoulder (along the throw direction) between plant and release |
| Motion start | Walk back from stride start to the last calm stretch (≥150 ms) of whole-body motion energy. If the body is calm right up to the stride, fall back to throwing-hand onset. If that also fails, a note says load and stride overlap. |
| Follow-through end | Wrist speed falls below 20 % of peak |

The phases are set = 0 → motion start, load → stride start, stride → plant, rotation → max layback, acceleration → release, release (one frame), and follow-through.

Each phase gets a confidence based on:

* the pose detection rate,
* landmark visibility inside the phase,
* stride clarity, and
* how strongly the release peak stands out.

Hip–shoulder separation and the kinematic sequence use MediaPipe's relative z (x–z line angles), so they are labelled approximate.

## Ball path

* **In hand (≤ release):** wrist → index-knuckle direction, extended 15 %. This is a pose-based estimate and is drawn as such.
* **Flight (> release):**
  * Frames are down-scaled to 640 px.
  * Three-frame differencing is followed by connected components inside a search window around a constant-velocity prediction.
  * Candidates are scored on distance, colour similarity (when a seed colour is known), size, and a penalty for being near the wrist. An alpha-beta filter smooths the result.
  * Tracking stops after 4 misses, and each point carries a confidence.
* **Manual correction:**
  * Tap the ball on any frame. Manual keyframes always win.
  * Gaps of up to 8 frames between trusted points are interpolated and drawn dashed.
  * *Re-track from last tap* restarts the tracker from your tap, using its colour.
* **Metrics:**
  * Release angle comes from a regression on the first ~150 ms of flight. If there is no flight, it falls back to the hand direction, and the source is shown.
  * Release height is a fraction of body height.
  * Rise after release and load-to-release path length are in torso units.
  * Flight confidence is down-weighted when fewer than 8 flight points exist.

## Comparison

* Both throws are aligned on **release** (τ = 0).
* Phase deltas are A − B. A delta counts as "similar" when it is within max(1 frame, 8 %).
* Ball paths are converted to a body-centric frame: origin at the release point, +x toward the target (mirrored for opposite directions), +y up, and units of torso length.
* Path deviation is reported two ways:
  * time-aligned RMS over τ ∈ [−700, +200] ms, plus the largest gap and when it happens;
  * shape RMS after arc-length resampling, which ignores timing.
* The overlay ghost maps the reference skeleton into the athlete's frame by anchoring the hip centre at release, scaling by the torso ratio, and mirroring when needed.

## Storage and export

* IndexedDB (`throwlab` / `sessions`) holds each record with its video Blob, analysis and thumbnail.
* Settings, including the active reference, live in `localStorage`.
* Exports:
  * session JSON;
  * comparison JSON;
  * a 1600×1060 PNG report drawn on a canvas (frames, ball path, dual timeline, tables, insights, demo watermark when relevant).

## What was verified

* **Unit tests:** 28 vitest tests on synthetic data.
  * Detected events land within about 1 frame (release) to a few frames (plant, layback) of the synthetic ground truth.
  * Left-handed mirroring, 30 fps with dropouts, and faster deliveries are covered.
  * Ball tracking stays within 2.5 px on synthetic frames and is robust to a coloured distractor.
  * Merge and interpolation are tested, and so are the comparison math and the metrics.
* **Headless Chromium (Playwright):**
  * Every screen was walked through on desktop (1440×900) and mobile (390×844), with no console errors.
  * Fake-camera recording → analysis shows a graceful "no athlete" error.
  * Upload → analysis → review works.
  * Ball tapping adds a keyframe, and re-tracking runs.
  * Compare (side-by-side and overlay), JSON export and the PNG report all work.
  * The offline run is described in the overview.
* **Real footage** (two Commons clips, full model, about 40–50 s each for ~100 frames on CPU/SwiftShader):
  * *MLB pitch, centre-field camera (1280×720, 29.97 fps):*
    * Left-handedness was detected correctly.
    * Release came out at 1.933 s. By eye from the frames, release is about 1.90–1.93 s, so it is within about 1 frame.
    * Foot plant at 1.533 s looks plausible by eye but was not measured precisely.
    * Load was not separable from the leg lift; the app shows a note.
    * Automatic flight tracking found only 4 points, and the release angle (−37°) is not meaningful for a ball thrown away from the camera.
  * *Backyard throw, slow-motion, thrower facing partly toward the camera (420×340):*
    * **Release was wrong.** The app found it at 1.13 s; by eye it is about 1.85 s.
    * The low-res, back/three-quarter view gave the throwing wrist low visibility (~0.4). The fastest 2-D wrist motion was the arm raise, not the forward throw, which mostly moves toward the camera.
    * Stride was flagged "not clear".
  * This is exactly the failure mode the filming tips warn about.

## Known limitations (be candid with users)

* **The camera angle matters a lot.** The heuristics assume a static, roughly side-on camera. With front or back views, most of the forward motion is depth, which a single camera barely sees, so release and layback can be badly off. Use the handedness override and the visible confidence badges.
* **Frame rate bounds precision.** At 30 fps every event is ±33 ms, and the release phase is one frame. Use 60 fps or more, or slo-mo with the actual capture rate selected.
* **Ball flight tracking is heuristic.** Small, fast or motion-blurred balls, busy backgrounds, other moving people and camera shake all break it, and it can lock onto the hand or arm. The in-hand path is a pose-based estimate, not a detected ball. Use tap-to-correct for anything you rely on.
* **Separation and rotation peaks** use MediaPipe's relative depth and are approximate.
* **Comparisons across different camera setups** (distance, angle, lens) are only roughly normalized, by torso length and mirroring. Path deviation is most meaningful when both clips are filmed the same way.
* **Single person only.** If several people are in frame, MediaPipe may pick the wrong one.
* **Speed and limits.** Analysis seeks frame by frame, roughly 0.3–0.5 s per frame on CPU and faster with WebGPU/WebGL. Clips are limited to 20 s.
* **Browser behaviour.** In Safari/iOS, MediaRecorder output and `requestVideoFrameCallback` behave differently. Safari was not tested. Fps falls back to the value you select.
* **Telemetry string.** The MediaPipe JS bundle contains a Google logging endpoint string. In the offline test it made no network requests.
* **Demo data is synthetic** and labelled everywhere it appears: badges, a ribbon on the stage, the PNG watermark and the JSON flag.
