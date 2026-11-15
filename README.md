# ThrowLab — QB mechanics lab

ThrowLab is a browser app for quarterbacks. You film a throw, and it:

* **times every phase of the motion in three overlapping lanes**, using your own coaching vocabulary:
  * **Footwork:** Base, Front Stride
  * **Body:** Shoulder Rotation (includes the early coil), Hip Drive
  * **Arm:** Backstroke, **Upper 90 Position** (a moment, drawn as a diamond), Elbow Path, Elbow Extension
  * Marker lines through all lanes: **Release** (the compare sync point), Front-Foot Plant, Max Layback.

  Each phase has its own start, duration, end (ms) and confidence. Low-confidence phases are faded and marked *approx.*; anything that can't be found shows as *not detected*. Every phase and event has an (i) definition (purpose, cues, common faults, detection limits) and there is a Glossary drawer (G). These are your own terms — coaches use them differently, and the app says so.
* **traces the ball path from Hands Break to release**, as a trail on the video and as a 2-D plot relative to the body. Pre-throw movement (dropping back, stepping up into the throw) and the post-release flight are excluded. Release is reconciled from ball–hand separation and peak hand speed; the source and confidence are shown, and you can override it with *Mark release here* or fix the path by tapping the ball. *Show post-release flight* (off by default) draws the flight dimmed for reference only. Try the *Step-up throw* demo.
* **compares you against reference QBs** that you upload. Both clips are synced on release and shown side by side or as a ghost overlay. You get per-phase start/duration/end deltas, overlap deltas, the Upper 90 timing difference relative to release, a 3-lane timeline with the reference as a ghost, a ball-path overlay with deviation metrics and release-angle/height differences, and short text insights.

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
node scripts/screens-v3.mjs            # motion-only checks + screenshots (uploads two clips from /workspace/testvideos; override with SESSION_VIDEO / REF_VIDEO)
node scripts/realvideo.mjs <video> [session|reference] "<name>" <shotPrefix>   # analyze any clip, dump summary
```

## Using it

1. **Library → Try demo data** loads two *synthetic* stick-figure throws, clearly labelled DEMO, so you can explore every screen without filming.
2. **Capture**: record with the camera (framing guide, 0/3/5 s countdown, 15 s cap) or upload a clip. Mark it as *My throw* or *Reference QB*. If needed, pick the model (Full/Lite), analysis fps and throwing hand.
3. **Session review**:
   * The video has skeleton, ball-trail, joint-angle and phase overlays, each toggled with its own button (Skeleton / Ball / Angles).
   * **Motion only:** turn the **Video** button off (or press **V**) to hide the video image and watch just the skeleton, ball and angles play on a clean dark grid. The video keeps playing and seeking underneath, so everything stays in sync and aligned to the original frame; strokes are drawn thicker and angle arcs are added for readability. Turn Video back on to see the footage again. The choice is remembered (localStorage). While *Edit ball* is on, the video is always shown so you can tap the ball.
   * Transport supports 0.1×–2× speed, frame stepping and loop.
   * The ball path starts with the ball in the QB's hands (set / carry / step-up) and ends exactly at release; hands break is a marker on it. In the Ball path tab choose *Path starts at: Ball in hands / Hands break*, or use *Mark path start here* and *Mark release here*.
   * The Phases / Ball path tabs give the numbers. The **Sequence Map** tab (replaces the old Metrics tab) lets you build your own timing map: drag blocks (Base, Front Stride, Shoulder Rotation, Hip Drive, Backstroke, Upper 90, Elbow Path, Elbow Extension) and markers (Release, Front-Foot Plant, Max Layback, Ball path start) onto the lanes, resize them, or type exact start/end times in seconds or frames. Manual timings drive the video overlay, the ball path, Compare and saved JSON. *Edit ball* lets you tap the ball on frames and re-track from that tap.
4. **Compare**:
   * Pick an athlete clip and a reference, or swap them. Star a reference to make it the default.
   * Choose side-by-side or overlay, then scrub the shared release-aligned clock (τ = ms from release).
   * The same Skeleton / Ball / Angles / **Video** buttons (and S / B / A / V keys) work here; Video off puts both panels in motion only. In overlay + motion only, your skeleton is solid white with a cyan throwing arm and cyan ball, and the reference is a dashed orange ghost with an orange ball path.
   * Export JSON or a PNG report.

### Keyboard

| Key | Action |
| --- | --- |
| Space / K | play / pause |
| ← → or , . | step 1 frame (Shift = 10) |
| Home / End | start / end |
| [ ] | slower / faster |
| R | jump to release |
| 1–7 | jump to phase start (Base … Elbow Extension) |
| G | glossary |
| S / B / A | toggle skeleton / ball / angles |
| V | toggle video (off = motion only: overlays without the video image) |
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
src/analysis/   pure, unit-tested analysis (no DOM): signal, phases, ballTrack, metrics, compare, analyze, demo, migrate
src/lib/        browser glue: pose (MediaPipe), video, ballRunner, db (IndexedDB), draw, exporters, clock, align
src/components/ Stage (video + canvas overlays), Timeline (3-lane), Glossary (info popover + drawer), Transport, PathPlot, PhaseTable, HelpPanel, ui
src/lib/glossary.ts  definitions / cues / faults / detection limits for every phase and event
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

## Save & load JSON

- **Save JSON**: on a clip card (download icon) or in Session Review. **Save library** in the Library header lets you pick all clips or only some. Files are named `throwlab-<name>-<YYYY-MM-DD>.json`.
- **Load JSON**: the button in the Library header, or drop a `.json` file onto the Library. A preview lists each session (name, role, fps, handedness, frames, phases) before you confirm. If a session is already in the library you choose **Keep both** (the copy gets "(imported)" added to its name), **Replace** (keeps any attached video), or **Skip**.
- Files hold the landmarks for every frame, the phases, moments and events (v2 terminology), ball keyframes and track, metrics, and the session details. **Videos are never included.** A loaded session plays in Motion only mode. Use **Attach video** in Session Review to link the original clip again.
- Format: `throwlab.library`, `schemaVersion: 3`, plus `appVersion`. Older `throwlab.session` exports (v2) still load. v1-analysis files are upgraded with the existing migration code. Comparison exports can't be imported, and the app says so.
- Safety: the file is read with `JSON.parse` only, with a 100 MB limit and at most 500 sessions. Every field is type-checked and copied explicitly. Prototype keys are dropped, and thumbnails must be `data:image` URLs.
- Browser check: `npx serve dist -l 4173 & node scripts/screens-v4.mjs`

### Clean ball path (v7)
The ball path is now put in time order (one point per frame), spikes are removed and it is smoothed over the whole
clip, so the carry at the chest is a smooth curve instead of a scribble. Choose **Path smoothing: Low / Medium / High**
in the Ball path tab (saved with the session and in JSON). The raw, unsmoothed path is kept for research (`ballRaw`).
The path still ends exactly at release.

## Compare: full clips and sync modes (v8)

Compare now shows **both full clips** — nothing is trimmed to a window around the throw. Each clip has its own
full-length timeline (phase lanes + Release / Plant / Layback markers), plus a shared aligned timeline that spans
the union of both clips.

- **Auto sync** — align on Release (default), Front-foot plant, Max layback, Hands break / start of motion, or
  Ball path start. The offset is shown in ms. If the event isn't detected in a clip, it falls back to Release
  with a notice and a "Switch to Manual" button.
- **Manual sync** — scrub each clip on its own timeline (only that clip moves), then *Sync these frames* (S) or
  *Set sync point* per clip. Nudge ±1 / ±10 frames, ±100 ms, `[` / `]`, or type the offset. Saved per pair.
- **Full footage** — both clips play from their own starts at the same time, one transport, shared speed, loop.

In synced playback the clip that reaches the sync point first waits on its first frame and the one that ends first
holds its last frame. Videos are drift-corrected to ~1 frame (rate nudge, then seek). Phase timing in the table is
relative to the chosen sync point; metrics, insights and the ball-path comparison stay release-based.
Mode, event and per-pair offsets persist in local settings (no JSON schema change).
Screenshots: `screenshots/v8-*.png` (`node scripts/screens-v8.mjs clipA.mp4 clipB.mp4`).

## Compare: ball path views (v9)
The Compare ball path card has a view switcher (remembered in settings):
- **Release-aligned**: the original chart; both paths are shifted so their releases meet at the crosshair.
- **Full motion**: each whole path (ball in hands → own release, optional dimmed post-release flight), from a shared origin at the path start. No forced common finish.
- **Side by side**: one chart per throw, same scale.
- **Timing**: distance along path (or speed) vs time, plus x(t) and y(t), aligned on the compare sync event, on the path start, or true clip time. Markers: start, hands break, front-foot plant, max layback, release. Start→release durations and the difference in ms are shown.
- **Animated**: both ball dots move along their paths in real time, driven by the compare master clock (follows the videos and the sync mode), with trails, play/pause/restart, speed and per-ball time readouts.
Units are torso lengths of each thrower, so different resolutions/framing compare. Path metrics (deviation, shape, largest gap) keep their release-aligned definitions and are labelled as such. Screenshot script: `scripts/screens-v9.mjs`.

## Body-relative ball path and background figure (v10)

Every ball path graph (single session and all five compare views) can show the ball **relative to a fixed point on the thrower**, divided by a body length, so throws from different QBs, cameras, zooms, step-ups and pans plot at the same scale and overlap on the body.

    rel(t) = mirror((ball(t) − anchor(t)) / scale)      +x toward target, +y up

* **Path coordinates:** Body-relative (default) / Camera (raw, the pre-v10 definition: origin at the path start, torso units).
* **Reference point:** Head center (default, mean of both ears + nose) / Throwing-side ear / Nose / Throwing shoulder / Shoulder center / Hip center. The anchor is median+mean smoothed over ±2 frames and held over frames where the pose is lost.
* **Scale:** Torso length (default, shoulder center → hip center) / Shoulder width / Arm length / Head size. One robust (median) value per clip, so the unit never "breathes".
* **Background figure:** Off / Your throw / Reference / Both, at **Pose moment** Release (default) / Hands break / Path start / Max layback / Follow playhead. The Animated view always follows the playhead. The figure uses exactly the same transform as the path (same anchor, scale, time and mirroring). Missing pose → figure hidden.
* **Distance rings** at 0.5 / 1 / 1.5 scale units around the reference point (optional).
* **Readouts:** release point relative to the reference point ("0.45 torso below and 0.10 ahead of head center") for each throw and the difference, body-relative path length and highest ball point. The older release-aligned metrics (path deviation, shape difference) are kept and labelled as before. Comparison JSON export gains an optional `bodyRelative` block (head center / torso).
* Settings persist in localStorage; nothing in the analysis or saved JSON changed, so old sessions load unchanged and are re-derived on the fly.

### Why head center + torso length (measured)

Per-frame anchor jitter (mean second difference, in torso lengths per frame², lower = steadier) and scale stability (robust CV) from the app's own MediaPipe output on the two test clips (`scripts/anchorJitter.ts`):

| Anchor | slow-mo throw | pitch |
|---|---|---|
| Head center | 0.0112 | **0.0186** |
| Throwing-side ear | 0.0107 | 0.0212 |
| Nose | 0.0165 | 0.0263 |
| Throwing shoulder | 0.0136 | 0.0384 |
| Shoulder center | 0.0078 | 0.0224 |
| Hip center | **0.0056** | 0.0235 |

| Scale | slow-mo throw | pitch |
|---|---|---|
| Torso length | **6.5 %** (100 % visible) | **8.1 %** |
| Shoulder width | 68 % (collapses side-on) | 29 % |
| Arm length | 3.4 % but only 40 % of frames visible | 21 % |
| Head size | 15.9 % | 9.8 % |

Head center is the steadiest *upper-body* point on the faster clip, averages three landmarks (robust to one ear being hidden side-on), and is where QB coaching cues live ("ball at the ear", release above/ahead of the head). Hips are steadier on the slow clip but far from the arm, so the arm path would include trunk tilt. Torso length is the steadiest, always-visible body unit; shoulder width shrinks to nothing when the QB turns side-on.

Not validated on real QB clips, Safari or phones; side-on vs behind-the-QB camera views have not been compared.

## On a phone (v12)

The whole app is laid out for 360–430 px portrait phones (landscape works too):

- **Session:** single column; the video sticks to the top while the timeline scrolls under it. Play / step / release / loop / speed and the Phases · Ball path · Map tabs live in a bottom dock within thumb reach (safe-area aware).
- **Sequence Map:** tap **Blocks** to open a bottom-sheet palette. Drag a chip up onto the map, or tap it to drop it at the playhead; swipe sideways for more chips. A dropped or tapped item opens in the sheet's **Selected** tab (type exact times, set at playhead, reset). Pinch the map or use **− / +** to zoom (1–16×); on a trackpad, Ctrl+scroll.
- **Capture:** *Start camera* records in the page; *Camera app* opens the phone's own camera (`<input accept="video/*" capture="environment">`, good for 60 fps / slo-mo). Upload picks from files or the camera roll.
- Touch targets are ≥ 44 px, there is no sideways page scroll, and dialogs become bottom sheets. *Add to Home Screen* works (web manifest + icons).

Checks + screenshots: `node scripts/screens-v12.mjs` (iPhone 390, Android 412, small 360, iPhone landscape, desktop regression) → `screenshots/v12-mobile-*`.

### Base path / GitHub Pages

`vite.config.ts` uses a relative base (`./`) unless `VITE_BASE` is set, so `npm run dev` and `serve dist` work unchanged. For GitHub Pages at `/throwlab/`:

```bash
VITE_BASE=/throwlab/ npm run build      # then publish dist/ (plus an empty .nojekyll) to the gh-pages branch
```

Models and wasm under `public/` are resolved against the page URL, so they load under any base.
