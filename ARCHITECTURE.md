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

### Phase model (v2, `ANALYSIS_VERSION = 2`)

The timeline uses the user's own vocabulary in **three lanes**. Every phase has its own start and end, so phases overlap across lanes (e.g. Backstroke runs during Front Stride; Hip Drive overlaps Shoulder Rotation). Definitions, cues, faults and detection limits live in `src/lib/glossary.ts` (condensed from `docs/terminology-v2.md`) and are shown in the (i) popovers and the Glossary drawer. Coaches use these words differently; the app says so.

| Lane | Item | Kind | Start → end |
| --- | --- | --- | --- |
| Footwork | Base | phase | feet go still (end of drop/settle step; clip start if already set → approx.) → Front-Foot Lift |
| Footwork | Front Stride | phase | Front-Foot Lift → Front-Foot Plant |
| Body | Shoulder Rotation | phase (approx.) | early coil away from the target (if ≥ 5° is seen) or forward-turn onset → shoulder turn ends |
| Body | Hip Drive | phase (approx.) | hip-line forward turn onset → offset (15 % of peak angular speed) |
| Arm | Backstroke | phase | Hands Break → turnaround ("opposite L": forearm flattest with the ball behind the shoulder) |
| Arm | Upper 90 Position | **moment** (diamond, time only, approx.) | first frame after the backstroke with 2-D elbow ≈ 90° (±22°), elbow near shoulder height, forearm up |
| Arm | Elbow Path | phase | Max Layback → Release (forward path only) |
| Arm | Elbow Extension | phase | most-bent 2-D elbow angle after Upper 90 → Release (only if the arm straightens ≥ 20°) |
| all | Release, Front-Foot Plant, Max Layback | marker lines | — |

Inside a lane, overlapping phases sit on **fixed sub-rows** (`PHASE_META[k].row`, `LANE_ROWS`): Body has Shoulder Rotation / Hip Drive rows; Arm has Backstroke · Upper 90 · Elbow Path on one row and Elbow Extension on another (Elbow Path and Elbow Extension both end at Release, so they always overlap).

A phase that cannot be found is **absent** from `analysis.phases` (and Upper 90 from `analysis.moments`); the UI shows "not detected" and comparisons mark it "missing" instead of inventing a value. Confidence is computed per phase from detection rate, landmark visibility in the phase, and the clarity of the relevant signal; anything below 0.45 — and always Hip Drive, Shoulder Rotation and Upper 90 — is flagged `approx` and drawn faded/hatched.

### Events

| Event | Rule |
| --- | --- |
| Throwing hand | The wrist with the higher 97th-percentile speed. Can be overridden in the UI. |
| **Release** | Peak throwing-wrist speed |
| Throw direction | Sign of the wrist's horizontal velocity at release |
| Front-Foot Lift / **Front-Foot Plant** | Lead-ankle speed peak within 1.6 s before release. Threshold crossings (max(15 % of peak, 0.35)) before and after that peak. No clear peak → both `null`, Base and Front Stride not detected. |
| Base start | Walk back from the lift while both ankles stay still. |
| Hands Break | Last frame (within 2.5 s before release) where the wrists are within min(0.35, closest + 0.12) torso lengths, +1. Fallback: throwing-hand speed onset. |
| Backstroke end | Minimum forearm elevation with the wrist behind the shoulder between Hands Break and the acceleration onset (wrist speed > 40 % of peak); valid if < 40°. Fallback: Upper 90 time, approx. |
| Max Layback | Wrist furthest behind the throwing shoulder (along the throw direction) between max(Upper 90, plant) and release |
| Max elbow flex | Minimum 2-D elbow angle from Upper 90 (or backstroke end) to release |
| Motion start | Last calm stretch of whole-body motion energy before the stride (as v1) |
| Follow-through end | Wrist speed falls below 20 % of peak |

Hip–shoulder separation, Hip Drive, Shoulder Rotation and the kinematic sequence use MediaPipe's relative z (x–z line angles), so they are labelled approximate.

### Migration

`src/analysis/migrate.ts` upgrades stored v1 sessions (old keys set/load/stride/rotation/acceleration/release/follow) the first time the library loads (`store.refresh`). Phases are **re-derived from the stored landmarks** with the stored handedness; ball keyframes, the auto track and ball colour are kept. Demo records are regenerated. A v1 analysis without landmarks is dropped so the UI offers "Analyze now". The upgraded record is written back to IndexedDB, so it runs once.

## Ball path cleaning (v7, `ANALYSIS_VERSION = 5`, `src/analysis/smoothPath.ts`)

Problem seen on the user's real clip (screen recording, 30 fps): during the carry/backstroke the trail was a dense
back-and-forth scribble. Causes found: (1) the in-hand estimate switched frame-by-frame between the two-hand midpoint
and the one-hand ball point whenever the hold test flickered (these sit 0.2–0.4 torso apart), and (2) raw per-frame
hand-landmark jitter was drawn almost unsmoothed (only a 3-tap filter) as one straight segment per frame.
Fix:
- `handPathCompensated` blends the two estimates with a median-filtered, eased hold weight (no hard switching).
- `cleanBallPath`: chronological order + one point per frame (manual > auto > synthetic > hand > interp),
  Hampel outlier rejection (manual taps untouched), offline Kalman + RTS smoother (constant velocity; measurement
  noise by source; process noise scaled by local speed so the slow carry is smoothed hard and the fast throw is not).
- `Analysis.pathSmoothing` = low / medium (default) / high, set in the Ball path tab, saved in JSON. `ballRaw`
  keeps the unsmoothed merged path (derived; recomputed on load). Display, metrics, exports use `ball` (smoothed).
- The path is still trimmed to end exactly at release (cleaned first, then trimmed). Post-release flight is cleaned too.
- The trail is drawn as one quadratic curve through the points with dots ~every 100 ms.
- v4 analyses migrate to v5 (re-derived). `pathStats` gives chronological / jitter / reversal metrics for tests.

## Ball path start (v6, `ANALYSIS_VERSION = 4`)

* **Default start = "Ball in hands"** (`pathStartInfo`): the earliest reliable of (a) the start of the continuous two-hand hold that leads into hands break (`twoHandHold`: both wrists visible, ≤ 0.6 torso apart, between upper chest and belt height — the QB ball carriage at the chest/throwing-side pec, both hands on the ball, through the drop / step-up), (b) the start of the whole-body motion phase, and (c) if no two-hand hold is seen (one-handed carry, hands hidden), a pre-throw window of 1.5 s before hands break (`PRE_THROW_MS`). Clamped to the first frame with a pose and never after hands break.
* During the carry the in-hand estimate is the two-hand midpoint (source `hand`, i.e. estimated), with the same hip-relative motion compensation and smoothing; pixel detections from the hand-anchored colour tracker (gating, distractor rejection) replace it where confident. The tracker in the browser now reads frames up to 10 s before release (was 1.5 s).
* **Hands break is a marker** on the path (dashed yellow ring on the trail), not the start. The path-length metric is still measured hands break → release so comparisons keep their meaning.
* Ball path tab: **Path starts at: Ball in hands (default) / Hands break** (v3 behaviour) and **Mark path start here** / *Auto start*. Stored per session as `pathStartMode`, `pathStartOverride`; derived `ballPathStartInfo` (start time, source, hands-break time). JSON file schema stays 3 (new fields are optional); v3 analyses are migrated to v4 on load and their path re-derived. The end rule (exactly at release) is unchanged.

## Ball path (v5, `ANALYSIS_VERSION = 3`, `src/analysis/ballPath.ts`)

**Definition.** The ball path is the throwing motion only: it starts at **Hands Break** (fallback: backstroke start, then max(motion start, release − 700 ms)) and ends **exactly at release** (an interpolated end point is added at the release time). Pre-throw movement (drop-back, step-up, shuffles) and post-release flight are not part of the path. This trimmed path is used everywhere: the stored `ballTrack`, the video overlay, the path plot, compare metrics, PNG/JSON exports and saved JSON.

* **In hand:** wrist → index-knuckle direction extended 15 %, expressed relative to the hip midpoint and smoothed there, so whole-body translation (stepping up, camera pan) does not add jitter.
* **Pixel refinement (when a ball colour is known from a tap):** colour blobs near the hand, gated by a constant-velocity prediction. Before release a blob more than 0.4 torso from the hand is rejected, so jerseys, gloves or other balls do not capture the track.
* **Release reconciliation** (`reconcileRelease`): candidates are the peak of body-relative wrist speed and ball–hand separation (distance crosses a threshold, a free-flight line is fitted to the next detections and walked back to where the ball leaves it). Separation is used when its confidence ≥ 0.6 and it is within 160 ms of the wrist peak; otherwise wrist speed (confidence 0.8 if both agree within 2 frames, else 0.6). A manual **Mark release here** override always wins. The source and confidence are shown in Ball path and stored in `releaseInfo`.
* **Post-release flight** is kept separately in `ballFlight` and drawn dimmed only when the *Show post-release flight* setting is on (default off). It is never used for metrics.
* **Manual correction:** taps always win; gaps ≤ 8 frames are interpolated (dashed); re-track seeds from the last tap at or before release.
* **Metrics:** release angle = path direction into release (no longer the launch angle), release height, path length hands break → release, path points, path confidence. Apex/rise after release was removed.
* **Migration:** v2 sessions and v2 JSON are re-trimmed with `rebuildBall` on load (phases kept, a note added); v1 still re-derives everything.

## Comparison

* Both throws are aligned on **release** (τ = 0).
* Phase deltas are A − B, per phase: duration, start and end (start/end relative to each throw's release). A duration delta counts as "similar" when it is within max(1 frame, 8 %). A phase missing in either throw is "missing" and not compared.
* Overlap deltas: ms that pairs run together (Backstroke∩Front Stride, Hip Drive∩Front Stride, Hip Drive∩Shoulder Rotation, Elbow Path∩Elbow Extension).
* Upper 90 delta: Upper 90 time relative to release, athlete − reference.
* Insights are short QB-language sentences built only from values detected in both throws (`qbInsights`).
* The compare timeline draws the athlete solid and the reference as a dashed ghost in the same lanes; Release is the shared sync line.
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
  * a 1600×1320 PNG report drawn on a canvas (frames, ball path, 3-lane timeline with the reference as an outline, phase start/duration/end deltas, Upper 90 delta, metrics, insights, demo watermark when relevant). JSON exports are `version: 2` and include `moments`, overlap and Upper 90 deltas.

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
* **v2 phase model on the same real landmark dumps** (re-run with `scripts/analyzeFrames.ts`, no new footage):
  * *MLB pitch:* Base (only 33 ms — the leg lift starts almost at clip start), Front Stride, Backstroke (approx.), Shoulder Rotation and Hip Drive (both approx.; Hip Drive runs past release, which is implausible) and Elbow Path were found; **Upper 90 and Elbow Extension were "not detected"** (low wrist/elbow visibility, ~0.2–0.6, and a noisy 2-D elbow angle). These are pitching clips, not QB throws.
  * *Backyard slow-mo:* only the arm lane's Elbow Path was found (from the wrong release); everything else "not detected". The app shows that instead of guessing.
  * No real QB footage has been analysed with v2.

## Known limitations (be candid with users)

* **The camera angle matters a lot.** The heuristics assume a static, roughly side-on camera. With front or back views, most of the forward motion is depth, which a single camera barely sees, so release and layback can be badly off. Use the handedness override and the visible confidence badges.
* **Frame rate bounds precision.** At 30 fps every event is ±33 ms, and the release phase is one frame. Use 60 fps or more, or slo-mo with the actual capture rate selected.
* **Ball flight tracking is heuristic.** Small, fast or motion-blurred balls, busy backgrounds, other moving people and camera shake all break it, and it can lock onto the hand or arm. The in-hand path is a pose-based estimate, not a detected ball. Use tap-to-correct for anything you rely on.
* **Separation and rotation peaks** use MediaPipe's relative depth and are approximate.
* **Hip Drive and Shoulder Rotation** are turns mostly *toward/away from* a side-on camera, so the app estimates them from MediaPipe's relative z. Their start/end can be off by several frames; they are always shown as *approx.* The early coil only counts if ≥ 5° is seen.
* **Upper 90 Position** is an interpretation of the user's own term (no QB source uses it). It is measured with a **2-D** elbow angle, which camera angle and foreshortening distort; it is always *approx.* and often "not detected" on real clips.
* **Elbow Extension** needs the 2-D elbow to visibly open ≥ 20° before release; a forearm pointing at the camera hides that.
* **Sub-rows inside a lane.** Phases within the Body and Arm lanes overlap in time (Elbow Path and Elbow Extension both end at release), so those lanes use two fixed sub-rows rather than one strip.
* **Comparisons across different camera setups** (distance, angle, lens) are only roughly normalized, by torso length and mirroring. Path deviation is most meaningful when both clips are filmed the same way.
* **Single person only.** If several people are in frame, MediaPipe may pick the wrong one.
* **Speed and limits.** Analysis seeks frame by frame, roughly 0.3–0.5 s per frame on CPU and faster with WebGPU/WebGL. Clips are limited to 20 s.
* **Browser behaviour.** In Safari/iOS, MediaRecorder output and `requestVideoFrameCallback` behave differently. Safari was not tested. Fps falls back to the value you select.
* **Telemetry string.** The MediaPipe JS bundle contains a Google logging endpoint string. In the offline test it made no network requests.
* **Demo data is synthetic** and labelled everywhere it appears: badges, a ribbon on the stage, the PNG watermark and the JSON flag.

## Motion-only mode (v3)

`Settings.showVideo` (persisted in `localStorage`, default `true`) is toggled by the **Video** button in `OverlayToggles` (same row/style as Skeleton / Ball / Angles) or the **V** key, in both Session and Compare. `Stage` receives `motionOnly`; it keeps the `<video>` mounted, playing and seeking (only `opacity: 0`), so the clock/overlay sync logic is unchanged. The `bg` canvas then draws `drawMotionBackground` — a dark grid aligned to the same `containRect` used for overlays, plus a ground line from `estimateGroundY` — and skeleton / ball / angle strokes are scaled up (angles also get vertex arcs). In compare overlay mode the reference ghost is drawn dashed orange vs. the athlete's solid white/cyan skeleton. Ball edit mode forces the video visible.

## JSON save / load (`src/lib/jsonio.ts`, `src/components/JsonIO.tsx`)

- `buildLibraryFile(records)` → schema 3 `throwlab.library` container. `exportSessionJSON` / `exportLibraryJSON` in `exporters.ts` wrap it, so single-session saves use the same format. Video blobs are never serialized.
- `parseThrowLabJSON(text, size)` validates and rebuilds `SessionRecord`s. It throws `ImportError` with a message for the user. It accepts `throwlab.library` (schema ≤ 3) and the older `throwlab.session` (v1/v2). Analyses older than `ANALYSIS_VERSION` go through `migrateRecord`.
- `findDuplicates` / `planImport(incoming, existing, 'rename'|'replace'|'skip', newId)` are pure functions. Replace keeps the existing video.
- UI: `LoadJsonButton`, `ImportDialog` (preview, duplicate choice, writes to IndexedDB), `SaveLibraryDialog`. Library handles drag-and-drop. `AttachVideoButton` in Session Review links a clip again. The Stage falls back to Motion only when a non-demo record has no video.
- `Modal` now renders through a portal to `<body>`. The `.fade-in` transform on page roots was trapping `position: fixed` overlays, which pushed modals off-screen on tall mobile pages.
- Tests: `tests/jsonio.test.ts` covers round-trip, validation, older versions and duplicates. `scripts/screens-v4.mjs` covers the end-to-end browser flow.

## Compare sync (v8) — `src/lib/compareSync.ts`

Master clock τ (ms) lives on clip A's axis, origin at A's sync point: `tA = τ + syncA`, `tB = τ + syncA + offset`.
`computeAutoSync` derives `offset = event(B) − event(A)` with fallback (event → Release → starts). Manual stores
`{offset, markA, markB}` per pair in `settings.comparePairs`. Independent uses `syncA = offset = 0`.
`unionRange` spans both full clips; `clipTimes` clamps and reports held start/end frames. The rAF `useClock`
is the master (works without video); each `Stage` gets `driftTol ≈ 1 frame` and corrects its `<video>` by a
small playbackRate nudge, seeking only past ~3 frames. `compareAnalyses(a, b, name, anchors?)` makes phase
start/end and Upper 90 relative to the sync anchors for the timing table. Tests: `tests/compareSync.test.ts`.

## Compare ball path views (v9) — `src/analysis/pathViews.ts`, `src/components/ComparePathViews.tsx`
Pure helpers: `normalizeFull` (torso-normalized full path, origin at start or release, optional flight), `buildSeries` (cumulative distance, x, y, speed vs t), `alignShift` (sync event / start / none), `startToRelease`, `durationDiff`, `pathMarkers`, `sampleAt`, `dotAt` (moving dot with before/after holds), `pathBounds`. Settings: `comparePathView`, `compareTimeAlign`, `compareTimingMetric`, `comparePathFlight`. The Animated view reuses the compare `useClock` and `clipTimes`, so it shares the video transport. Tests: `tests/pathViews.test.ts`.

## Body frame (v10)

`src/analysis/bodyFrame.ts` holds the body-relative transform. `bodyFrame(analysis, {anchor, scale})` builds a smoothed, hold-last anchor track and one median scale per clip; `toBody(bf, x, y, t)` is the single transform used by both `bodyPath` (ball) and `figureAt` (stick figure). `cameraFrame` expresses the old camera/torso normalization (`normalizeFull`) through the same API so the figure also works in Camera mode. `SpacePlot` (`src/components/SpacePlot.tsx`) draws paths, figures and rings; `BodyControls` holds the shared controls (settings: `pathCoords`, `pathAnchor`, `pathScale`, `pathFigure`, `pathFigureMoment`, `pathRings`). Tests: `tests/bodyFrame.test.ts`.

## Sequence Map — manual timings (v11)

* **Tab:** the old *Metrics* tab is replaced by **Sequence Map** (same position). When it is open, the lanes under the video become an editor (`components/SequenceMap.tsx`); the side panel (`components/SequencePanel.tsx`) holds the Inventory, the Inspector (typed start/end in seconds and frames, ±1 frame, set at playhead, reset, remove), the item list with Auto/Manual state, *Reset all to auto* and the timing read-out that used to live on the Metrics tab.
* **Model (`analysis/timing.ts`):** detected phases/moments/events stay in `a.phases` / `a.moments` / `a.events`. User edits live in the optional `a.manualTiming = { phases: {key: {start,end} | null}, marks: {upper90|footPlant|maxLayback: t | null} }` (null = removed). `effectiveTiming(a)` / `withTiming(a)` layer them on top; every display (video overlay, lanes, Phases table, Compare, Library cards, exports) uses the effective view. All edits snap to frame times and are pure functions.
* **Unified overrides:** the Release marker *is* `releaseOverride` (same as "Mark release here") and the Ball path start marker *is* `pathStartOverride` (same as "Mark path start here"); both rebuild the ball path. A manual Backstroke also feeds the hands-break path start.
* **Persistence:** IndexedDB stores the record as-is; JSON saves the raw analysis plus `manualTiming` (optional field, validated on load by `parseManualTiming`). No ANALYSIS_VERSION / SCHEMA_VERSION bump was needed: old files load as all-auto.
