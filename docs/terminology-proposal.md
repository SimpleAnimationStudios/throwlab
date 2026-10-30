# ThrowLab: QB terminology and overlapping-phase timeline (research proposal)

Status: **PROPOSAL ONLY. No app code has been changed.** Written 2026-10-30 for review before implementation.

---

## 0. What the app does today (from `src/`)

Phase definitions: `src/analysis/types.ts` (`PhaseKey`, `PHASE_META`, `PHASE_ORDER`). Detection: `src/analysis/phases.ts`. Display: `src/components/Timeline.tsx` (a single track per athlete). Compare: `src/analysis/compare.ts` (`phaseDeltas` = duration A − duration B per phase key).

| Current key | Label | Interval (strictly back-to-back) | Signal used |
|---|---|---|---|
| `set` | Set / Stance | clip start → **motion start** | last "calm" frame of a whole-body speed signal (wrists, elbows, ankles, hips) |
| `load` | Drop / Load | motion start → **stride start** | same calm-energy signal; falls back to throwing-hand speed ("ball take-away") |
| `stride` | Stride | stride start → **foot plant** | front (lead) ankle speed rises above / falls below 15% of its stride peak |
| `rotation` | Rotation / Cocking | foot plant → **max layback** | throwing wrist furthest behind the throwing shoulder (opposite the throw direction) |
| `acceleration` | Arm Acceleration | max layback → **release** | — |
| `release` | Release | release → release + 1 frame | **peak throwing-wrist speed** |
| `follow` | Follow-through | release → **follow end** | wrist speed decays below 20% of its peak |

Side metrics: hip-shoulder separation and hip/shoulder peak-rotation times are computed from MediaPipe's monocular z (depth) estimate, which the app already labels "approx."

**Structural problem:** the seven phases are contiguous and serial. Every event closes one phase and opens the next, so nothing can overlap. As shown below, real throws overlap heavily: hips and shoulders rotate *while* the arm cocks, the ball is loaded *during* the drop, and the body keeps rotating after release. The "Rotation / Cocking" phase also lumps a body action and an arm action into one bar.

---

## 1. Recommended QB-specific phases

### Naming principle
- **Use the coaching term as the main label** (what QBs and QB coaches actually say), and **show the biomechanics term as a subtitle** where one exists, because the research literature uses baseball-derived labels (cocking, acceleration, deceleration).
- Group phases into **three lanes** (Footwork, Body/Core, Arm) plus **instant events**. Inside a lane, phases are sequential. Between lanes they can overlap freely.
- **Release becomes an event marker** (an instant), not a phase bar.

### Key events (instant markers, shared by all lanes)
| Event | QB term(s) | Biomech term | Used as |
|---|---|---|---|
| E0 First movement | "snap", "first step", "break" | windup start | start of Drop |
| E1 Back-foot plant | "top of the drop", "plant", "set" | rear-foot plant (Kelly 2002) | end of Drop; Kelly's start of early cocking |
| E2 Front-foot lift | "step", "stride" | stride start / lead-leg lift | start of Stride |
| E3 Front-foot plant | "foot strike" (House), "plant foot", "land" | stride-foot contact (SFC) | end of Stride; biomech t=0% |
| E4 Max layback | "layback", "arm cocked" | maximal shoulder external rotation (MER) | Layback → Acceleration |
| E5 Release | "release point", "let it go" | ball release (BR) | biomech t=100% |
| E6 Finish | "finish", "thumb down / opposite pocket" | max horizontal adduction (Kelly) or max internal rotation (Fleisig) | end of Finish |

### Lane A: Footwork (lower half)

**A1. Stance** *(pre-snap stance, ready position)*
- **Definition:** The balanced starting position before the first movement: under center, shotgun, or a stationary "ready" stance in drills. Ball is carried with two hands at chest height.
- **Purpose:** Gives a consistent, repeatable starting posture so the drop and timing begin the same way every rep. Balance and posture problems here carry through the throw.
- **Good looks like:** Athletic base with feet about shoulder-width, knees bent, weight on the balls of the feet. Eyes downfield, two hands on the ball.
- **Detection:** start = clip start; end = **E0** (current `motionStart` logic is fine).
- **Sources:** Suhr (Gridiron Strategies); QB Factory (low quality, see §5).

**A2. Drop** *(drop-back; "1/3/5/7-step drop"; shotgun "catch-and-set")*
- **Definition:** The footwork that takes the QB from the stance to the throwing platform. Common versions: 3-step (quick game), 5-step (intermediate), 7-step (deep), and the shotgun 1- or 3-step.
- **Purpose:** It is the **timing clock of the pass**. Drop depth and rhythm are matched to the route so the ball comes out on time. Walsh: the QB "takes five big steps and a hitch step and throws on time", and a 3-step drop goes with quick outs, hitches and slants. A bad drop (drifting, too deep, hopping) kills balance and accuracy (Cover1 on Josh Allen / Jordan Palmer).
- **Good looks like:** No false step. Quick, controlled steps. Ball carried high (Suhr: "We want the ball to go to the loaded position on the first step"). Arrives at the top balanced, not drifting back.
- **Detection:** start = **E0**; end = **E1 back-foot plant**, the last frame where the rear (throwing-side) ankle moves away from the target before it comes to rest. Optional: count the drop steps from alternating ankle-speed peaks to label the drop type (3/5/7, gun).
- **Sources:** Walsh (1979 clinic notes); Suhr; Cabarkapa et al. 2020 (drop type changes rear-leg force and time to release); Cover1 (Palmer/Allen).

**A3. Hitch / Set** *(top of the drop; "hitch step", "gather", "reset")*
- **Definition:** The short window at the top of the drop where the QB stops backward momentum and sets his feet. A **hitch step** is a short step forward to reset rhythm or move up in the pocket. Many timing throws have **no hitch**, so this phase can be ~0 ms.
- **Purpose:** It turns backward momentum into a balanced platform aimed at the target. Coaches call this "setting the hallway" (Dub Maddox) or getting the back-foot "ankle eye" to face the target (Tom House). Throwing before the platform is set is a classic cause of misses.
- **Good looks like:** Weight on the inside of the back foot, back knee flexed, shoulders level and eyes level. Back foot roughly perpendicular to the target line.
- **Detection:** start = **E1**; end = **E2 front-foot lift**. Any small toward-target movement of the rear ankle inside this window counts as a hitch step (thresholds to be tuned; **not from a source**).
- **Sources:** Walsh ("hitch step… throws on time"; "On a timed pattern, a quarterback does not take a hitch step"); Suhr ("gathers on 4 and comes to balance on 5"; hitch step to reset to a second receiver); House via Mustard/A11 ("ankle eye"); Cover1 ("setting the hallway").
- ⚠️ Avoid using bare "hitch" here, because "a hitch in his motion" also names a **flaw** (an extra arm pump). Label it **"Hitch / Set"** and explain it in the tooltip.

**A4. Stride** *(step to the target; biomech "stride phase")*
- **Definition:** The front foot lifts and steps toward the target, ending at **front-foot plant ("foot strike")**.
- **Purpose:** Direction and weight transfer. The plant foot steers the throw ("point your toe where you want it to go", QB Stable), and the QB moves from the back leg onto the front leg. QB strides are short. House: about one foot-length, versus 6–7 for pitchers (coach claim). The weight shift to foot strike happens in about 0.2 s (House: Brees ≈ 0.17 s; claim from the Saints/House article, not peer-reviewed).
- **Good looks like:** A short step toward the target, not over-striding. Front toe on the target line. Head stays level and centered ("one inch of head movement costs two inches at release", House claim).
- **Detection:** start = **E2** (front-ankle speed onset, as in today's `strideStart`); end = **E3** (today's `footPlant`).
- **Sources:** Fleisig et al. 1996 (stride ends at front-foot contact; QBs stride shorter than pitchers); IJSPT 2025 (same definition); Mustard/A11 (House); Saints/House on Brees.

### Lane B: Body / Core (hips and torso)

**B1. Hip Drive** *(hip rotation; "open the hips", "fire the hips"; biomech: pelvis rotation)*
- **Definition:** The pelvis rotates toward the target. Power starts here, driven by the back leg and braced against the front leg.
- **Purpose:** It is the first link of the kinetic chain (legs → hips → shoulders → arm). It produces the speed that later reaches the ball. Starting it on time is what separates a "body throw" from an "arm throw" (QB Stable; Cover1).
- **Good looks like:** The hips open around front-foot plant while the throwing shoulder "stays back". Brees/House: "the hips begin opening and rotating while the throwing shoulder stays back for as long as possible… His front hip is nearly square to the target before his back shoulder ever kicks in."
- **Detection:** start = onset of pelvis-line rotation toward the target (hip-line angle velocity rises above a threshold); peak = max pelvis angular velocity; end = pelvis faces the target (square) or rotation velocity decays. From a side-on camera, use the **projected hip width** (distance between the two hip landmarks in x/y) plus z as a rotation proxy, because z alone is noisy. Low-to-medium confidence on monocular video.
- **Literature timing:** QB pelvis peak angular velocity at **~56% (SD 12)** of the front-foot-contact → release interval (Fleisig 1996; pitchers 35%).
- **Sources:** Fleisig 1996; Seroyer et al. 2010 (kinetic chain review); Saints/House; QB Stable.

**B2. Shoulder Turn** *(torso/trunk rotation; "square the shoulders"; biomech: upper-torso rotation)*
- **Definition:** The upper torso rotates toward the target after the hips, pulling the arm through.
- **Purpose:** It stores energy in the stretched trunk (separation) and passes it to the arm. If the trunk turns too early or too late, the arm has to make up the difference (worse velocity and accuracy, more arm stress).
- **Good looks like:** The shoulders stay closed while the hips open, then turn hard. The front ("off") arm stays tight to the body to speed rotation (Cover1: Romo/Racioppi/Macdonald on Josh Allen). Ball comes out as the shoulders square (Saints/House).
- **Detection:** start = onset of shoulder-line rotation toward the target; peak = max shoulder-line angular velocity (today's `shoulderPeak`); end = rotation velocity decays after release (it continues into the Finish).
- **Literature timing:** QB upper-torso peak at **~62% (SD 10)** of FC→release (Fleisig 1996; pitchers 50%). IMU pilot: trunk rotated ~40° away from target at foot contact, rotating to ~21° past neutral during acceleration (IJSPT 2025).
- **Sources:** Fleisig 1996; IJSPT 2025; Saints/House; Cover1.

**B-window. Hip–Shoulder Separation** *(an overlap window, not a phase; "torque", "X-factor" in golf)*
- **Definition:** The time when the hips have rotated further toward the target than the shoulders. It is the twist between pelvis and trunk.
- **Purpose:** Pre-stretches the trunk for a faster shoulder turn ("loading the body like a spring", House).
- **Detection:** from B1 onset until the hip–shoulder angle difference returns to ~0, with the maximum marked.
- **Values (sources disagree, §5):** House says 30–40° for QBs and 40–60° for pitchers (coach claim, no study cited). The IJSPT 2025 IMU pilot measured ~20° in the cocking phase and a minimum of ~11° at release (8 young QBs).

### Lane C: Arm

**C1. Ball Carriage** *(two hands on the ball, "high and tight")*
- **Definition:** Both hands on the ball at chest height during the stance and early drop.
- **Purpose:** Ball security, and a high starting point so the load is short.
- **Detection:** both wrists close together near chest height. Ends when the hands break (start of C2). Optional; can be hidden by default.
- **Sources:** Suhr (ball just above the pec on the throwing side); FBU/Quarterback Blog "chest–ear–throw" cue (via search summary, page not opened).

**C2. Load** *(ball to the "loaded position"; biomech: early cocking)*
- **Definition:** The off-hand pushes the ball back and up and the hands separate. The ball reaches the **loaded position**: near the throwing-side ear/shoulder, with the throwing elbow about level with or above the shoulder and the front shoulder closed.
- **Purpose:** Sets a short, repeatable arm path. The football is heavy (15 oz vs 5 oz baseball), so a long, loopy arm path is punished (House). Loading *during* the footwork (not after) is what produces a quick release.
- **Good looks like:** Ball up early (Suhr: "on the first step" of the drop). Elbow at or above the shoulder. Front shoulder "loaded" under the chin. No dip of the ball below the chest (that dip is the "hitch" fault).
- **Detection:** start = **hands break** (distance between wrists rises above a threshold, or the throwing wrist rises above chest level); end = throwing wrist reaches its highest/most-back position near the ear before moving forward, which approximates Kelly's "maximal shoulder abduction". Medium confidence.
- **Literature:** Kelly 2002 calls this **early cocking**, from **rear-foot plant** to max shoulder abduction/internal rotation. It took **49% ± 11%** of a throw that lasted **1.00 ± 0.22 s** in total (rear-foot plant → max horizontal adduction). So early cocking spans the Hitch/Set and Stride. Note that coaches start the load earlier (during the drop).
- **Sources:** Kelly et al. 2002 (AJSM); Suhr; Mustard/A11 (House arm path).

**C3. Layback** *(late cocking; "arm cocked", "max layback")*
- **Definition:** As the body turns forward, the forearm and ball "lay back" behind the head. This is the shoulder's maximum external rotation, the instant the arm is most cocked.
- **Purpose:** Puts the arm on stretch so it can whip forward. In House's description of Brees, "Just as the hips reach their maximum rotation, the forearm lays back. From maximum lay-back, the arm whips forward." It is also the highest-stress moment for the shoulder (Rash & Shapiro: peak abduction torque before MER, peak internal-rotation torque just after).
- **Good looks like:** Elbow at or above shoulder height. Arm lays back *while* the hips and shoulders are turning, not before the body moves.
- **Detection:** start = end of C2; end = **E4 max layback** (today's `maxLayback`: wrist furthest behind the shoulder relative to the throw direction; a better proxy is forearm angle relative to the upper arm and trunk).
- **Literature:** Kelly late cocking = **20% ± 6%** of the throw. QB MER at **~71% (SD 14)** of FC→release vs 81% for pitchers (Fleisig 1996), so QBs reach layback earlier than pitchers. QB MER ~164° vs 173° in pitchers (Fleisig, 3-D lab value; not measurable from 2-D video).
- **Sources:** Kelly 2002; Fleisig 1996; Rash & Shapiro 1995; Saints/House.

**C4. Arm Acceleration** *("elbow leads", "whip"; biomech: acceleration phase)*
- **Definition:** From max layback, the arm whips forward. The elbow leads, the forearm and hand follow, and the ball comes off the index finger.
- **Purpose:** This is where ball speed and spin are delivered. Accuracy depends on the release point being consistent at the end of this phase.
- **Good looks like:** The elbow leads the hand. Release happens out in front: House says "8–12 inches in front of the lead foot" (coach claim). Weight "gets over the front foot" (Suhr). Eyes level.
- **Detection:** start = **E4**; end = **E5 release**. Release is currently the peak wrist speed, which ran ~700 ms early on a slow-motion clip. Recommendation: confirm with the ball tracker (first frame where the ball separates from the hand) when available.
- **Literature:** Kelly acceleration = **15% ± 4%** of the throw (shortest phase). Peak horizontal-adduction torque just before release (Rash & Shapiro).
- **Sources:** Kelly 2002; Fleisig 1996; Rash & Shapiro 1995; Suhr; Saints/House.

**E5. Release** *(event marker, not a bar)*
- **Definition:** The instant the ball leaves the hand.
- **Why an event:** Release has ~0 duration. A 1-frame bar is visually misleading and its "duration" in compare is meaningless. Show it as a bold marker and as the default sync point.

**C5. Finish** *(follow-through; "thumb down, palm out", "finish to the opposite pocket"; biomech: arm deceleration + follow-through)*
- **Definition:** After release, the arm decelerates across the body: the thumb points down and the hand finishes near the opposite hip/thigh. The back foot drags through and the body keeps moving toward the target.
- **Purpose:** Safe deceleration of the arm (it protects the shoulder and elbow). A full finish also shows the body kept transferring energy toward the target instead of quitting on the throw.
- **Good looks like:** Pronation ("thumb down and palm out", Suhr). Throwing hand passes the opposite hip. Front side stabilizes "beneath the chin", back foot drags through (Saints/House). Balanced, able to move again.
- **Detection:** start = **E5**; end = **E6**, when the throwing wrist crosses the body midline toward the opposite hip (Kelly's max horizontal adduction). Fallback: hand speed below 20% of peak (today's rule). Optional sub-phase **Arm Deceleration** = release → wrist speed has dropped by half (a proxy for Fleisig's max internal rotation. In *pitching*, peak internal-rotation velocity comes ~3–4 ms after release (102–104% of FC→release, Seroyer 2010); I found no QB-specific value).
- **Literature:** Kelly follow-through = **16% ± 5%** of the throw (release → max horizontal adduction). Fleisig/IJSPT split this into deceleration (release → max internal rotation) and follow-through (→ balanced position).
- **Sources:** Kelly 2002; Fleisig 1996; IJSPT 2025; Suhr; Saints/House.

### Established QB terms vs biomechanics terms (decision)
| Concept | Use as main label | Subtitle / synonyms | Reason |
|---|---|---|---|
| starting position | **Stance** | ready position, pre-snap | universal QB term |
| footwork back | **Drop** | drop-back, 3/5/7-step, gun | universal QB term; no biomech equivalent |
| top of drop | **Hitch / Set** | top of the drop, gather, reset | QB term (Walsh, Suhr) |
| front-leg step | **Stride** | step to target | same in both vocabularies |
| front-foot contact | **Front-foot plant** (event) | foot strike (House), SFC | coaches say "plant"; House says "foot strike" |
| pelvis rotation | **Hip Drive** | hip rotation, open/fire the hips | coach term; biomech "pelvis rotation" |
| trunk rotation | **Shoulder Turn** | torso rotation, square the shoulders | coach term |
| pelvis–trunk twist | **Hip–Shoulder Separation** | torque | used by both coaches and researchers |
| ball up to ear | **Load** | loaded position, early cocking | coach term (Suhr); Kelly = early cocking |
| max external rotation | **Layback** | late cocking, MER | "layback" is used by House; "cocking" is baseball-derived |
| arm forward | **Arm Acceleration** | elbow leads, whip | same in both |
| ball leaves hand | **Release** (event) | release point | same in both |
| after release | **Finish** | follow-through, deceleration | coaches say "finish"; keep "follow-through" as subtitle |

---

## 2. Which phases overlap, and how to model them

### Overlaps supported by sources
| Overlap | Evidence | Strength |
|---|---|---|
| **Load ⟷ Drop / Hitch / Stride** | Suhr: ball goes to the loaded position *on the first step* of the drop. Kelly: early cocking runs from **rear-foot plant** to max abduction and is ~49% of the throw, so arm loading spans the set and the stride. | Strong (coach and peer-reviewed agree that the arm loads during the footwork) |
| **Stride/plant ⟷ Hip Drive** | House on Brees: at/after foot strike "the hips begin opening and rotating while the throwing shoulder stays back". Fleisig: pelvis peak at ~56% of FC→release, so hip rotation is well underway during the arm's cocking. Whether hip rotation *starts* before front-foot plant in QBs is **not established in the sources I opened**. | Medium |
| **Hip Drive ⟷ Shoulder Turn** (proximal-to-distal) | Fleisig QB: pelvis peak ~56%, torso peak ~62% of FC→release, i.e. hips peak first and the trunk peaks shortly after while the hips are still rotating. General kinetic-chain review (Seroyer 2010, pitching): pelvis → trunk → arm → forearm → hand. | Strong for the order; QB-specific timing comes from one 1996 lab study (n = 26 HS/college QBs) |
| **Shoulder Turn ⟷ Layback (late cocking)** | Both rotation peaks (56%, 62%) come **before** QB MER (71%) in Fleisig, so the body is still turning hard while the arm lays back. House: "Just as the hips reach their maximum rotation, the forearm lays back." | Strong |
| **Shoulder Turn ⟷ Arm Acceleration ⟷ Finish** | IJSPT 2025: trunk keeps rotating through acceleration and hip–shoulder separation reverses in the follow-through. Fleisig reports average upper-torso velocity *during arm deceleration* (still rotating after release). | Medium-strong |
| **Finish starts at Release** | Every phase scheme (Kelly, Fleisig, IJSPT) starts follow-through/deceleration at release. | Definitional |
| **Weight transfer ⟷ Stride ⟷ Acceleration** | House: weight shift to foot strike in ≤ 0.2 s; Suhr: "get over the front foot" at release. Cabarkapa (n = 1): rear leg produces the largest ground force. | Medium (mostly coach claims) |

### Timing numbers (sourced vs not)
| Quantity | Value | Source | Type |
|---|---|---|---|
| Total throw (rear-foot plant → max horiz. adduction) | 1.00 ± 0.22 s | Kelly 2002 (14 recreational athletes; phases defined from video of 20 NFL QBs) | peer-reviewed |
| Early cocking / late cocking / acceleration / follow-through | 49 ± 11% / 20 ± 6% / 15 ± 4% / 16 ± 5% | Kelly 2002 | peer-reviewed |
| ≈ ms equivalents | ~490 / ~200 / ~150 / ~160 ms | **derived by me** (% × 1.00 s mean); not reported in this form | derived, not sourced |
| QB max pelvis angular velocity timing | 56% (SD 12) of FC→BR | Fleisig 1996 | peer-reviewed (read via search-index extracts of the PDF; the full PDF wouldn't load for me) |
| QB max upper-torso angular velocity timing | 62% (SD 10) of FC→BR | Fleisig 1996 | same caveat |
| QB max shoulder external rotation (layback) timing | 71% (SD 14) of FC→BR (pitchers 81% ± 4) | Fleisig 1996 | same caveat |
| Weight shift to foot strike | ≤ ~0.2 s (0.15–0.20); Brees 0.17 s | House via Mustard, A11, Saints | coach claim |
| Foot strike → release | < 0.45 s ("faster for elite") | House via Mustard/A11 | coach claim |
| "Follow-through within 0.70 s" | 0.70 s (reference point unclear) | House via Mustard/A11 | coach claim, ambiguous |
| Hip–shoulder separation | QB 30–40° (pitchers 40–60°) | House | coach claim |
| Hip–shoulder separation | ~20° in cocking; ~11° at release | IJSPT 2025 IMU pilot (n = 8, age 14–20) | peer-reviewed pilot |
| Drop initiation → release | 3-step 2.03 s, 3-step gun 2.25 s, 5-step 2.61 s, stand-and-throw 0.82 s | Cabarkapa et al. 2020 (n = 1, 30 Hz video) | case study, weak |

No other numbers in this document are sourced. Any thresholds suggested for detection are design choices to be tuned on real clips.

### Recommended data model
```
type Lane = 'footwork' | 'body' | 'arm';
interface PhaseSpan {
  key: PhaseKey; lane: Lane;
  kind: 'phase' | 'window';      // window = overlay such as hip–shoulder separation
  start: number; end: number;    // independent: spans in different lanes may overlap
  peak?: number;                 // e.g. max pelvis velocity, max separation
  confidence: number;
}
interface ThrowEvent { key: 'firstMove'|'backFootPlant'|'strideStart'|'frontFootPlant'|'maxLayback'|'release'|'finish'; t: number; confidence: number; }
```
- Inside a lane, spans stay ordered and non-overlapping (simple rules, easy to edit). **Across lanes, overlaps are allowed and expected.**
- Every span has its own start/end, so it is never computed just as "the gap between the previous and next event".
- **Primary phase** for the "current phase" label on the video = the active **Arm-lane** phase (the thing coaches watch most), with the other active lanes shown as small chips (e.g. "Layback · Shoulder Turn · Hip–Shoulder Sep.").
- Keep a backward-compatible mapping for saved sessions (old `rotation` → new `layback` + derived `hipDrive`/`shoulderTurn` when re-analyzed).
- Confidence per lane: Footwork and Arm are reasonably observable in 2-D side-on video; the Body lane depends on rotation estimates from monocular video and should be visibly marked **"approx."** with lower opacity when confidence is low.

---

## 3. Timeline UI design

### Single-throw view
```
            E0        E1   E2      E3            E4    E5        E6
            │         │    │       │             │     │         │
Footwork  [Stance][   Drop    ][Set][  Stride  ]·····(planted)·····
Body                               [ Hip Drive ═══════╗]
                                        [ Shoulder Turn ════════════]
                                   ░░░ hip–shoulder separation ░░░   (hatched overlay, peak tick)
Arm       [ Carriage ][      Load        ][ Layback ][Accel]|[ Finish ]
                                                         ▲ Release (bold marker)
──────────────────────────────────── time ─────────────────────────
          hand-speed sparkline under the Arm lane (already exists)
```
- **Three swimlanes** with fixed labels on the left (Footwork, Body, Arm). The existing `Timeline` already supports labelled rows (`dtl-row`), so this is an extension, not a rewrite.
- **Event markers** run vertically through all lanes (thin lines, with **Release** and **Front-foot plant** emphasized). That makes cross-lane overlap obvious, for example Layback starting before plant ends and Shoulder Turn running past Release.
- **Overlap highlight:** when the playhead is inside more than one span, the active spans glow. A hatched band behind all lanes marks the hip–shoulder separation window. Optional toggle "Show overlaps" draws a translucent vertical band where ≥ 2 lanes are active.
- **Peaks** (pelvis peak, torso peak, max separation, max layback) appear as small ◆ ticks inside their bars. **Kinematic-sequence check:** a small inline badge "Hips → Shoulders → Arm ✓" or "Shoulders before hips ⚠".
- **Definitions on demand:** each bar has an (i) affordance (tap/long-press on mobile, hover on desktop) opening a card with the name, biomech subtitle, definition, purpose, "what good looks like" and the detected start/end with confidence. A global "Glossary" drawer lists all terms (the content of §1 and §4).
- **Colour:** one hue family per lane (e.g. Footwork = blues, Body = greens, Arm = ambers/reds) so overlapping bars stay distinguishable. Release keeps the brand red.

### Compare view (athlete vs reference QB)
- **Sync point selector:** "Release" (default, current behavior) or "Front-foot plant" (biomech convention, since FC→release is the normalized window in Fleisig).
- **Per lane, two stacked rows:** athlete (solid) over reference (outlined/ghost) on the same aligned axis, so each phase shows both **onset shift** and **duration difference**.
- **Delta table per phase** with three columns, not one:
  1. **Start Δ** relative to the sync point (e.g. "Hip Drive starts 40 ms later than reference"),
  2. **Duration Δ** (what exists today),
  3. **Overlap Δ**: how much of this phase overlaps its neighbour in another lane (e.g. "Load overlaps Stride by 120 ms vs 200 ms for reference").
- **Sequencing metrics** (more meaningful than raw phase lengths once overlaps exist):
  - Front-foot plant → Release (exists),
  - Back-foot plant → Release (QB-specific "set to throw" time),
  - Hip peak → Shoulder peak lag (the order and the gap),
  - Ball loaded → Front-foot plant (is the ball up before the foot lands?),
  - Max layback → Release (= Arm Acceleration duration),
  - Max hip–shoulder separation (marked approx.).
- **Normalized option:** show times as % of FC→release so tall/short or slow-motion clips compare fairly (the literature convention).
- Insights text should talk in QB language, e.g. "Your shoulders started turning before your hips peaked (reference: hips first)", or "Ball reached the loaded position 90 ms after your front foot landed; reference loads before plant."

---

## 4. Old → new (ready to show the user)

| Old name | New name (QB term) | Lane | Definition | Purpose |
|---|---|---|---|---|
| Set / Stance | **Stance** | Footwork | Balanced starting position (under center, gun or ready stance), ball held two-handed at the chest | Consistent, balanced start so every rep begins the same way |
| Drop / Load | **Drop** | Footwork | Footwork back to the throwing spot: 3/5/7-step or shotgun catch-and-set | Times the throw to the route; sets depth and rhythm |
| *(new)* | **Hitch / Set** | Footwork | Top of the drop: plant the back foot, stop backward momentum, hitch step to reset if needed | Turns the drop into a balanced platform aimed at the target |
| Drop / Load | **Load** *(early cocking)* | Arm | Hands break and the ball goes up to the loaded position by the ear, elbow ~shoulder height | Short, repeatable arm path and a quick release; happens *during* the footwork |
| Stride | **Stride** → ends at **Front-foot plant** | Footwork | Short step toward the target until the front foot lands ("foot strike") | Aims the throw and shifts weight from back leg to front leg |
| Rotation / Cocking | **Hip Drive** | Body | Hips rotate open toward the target, driven by the legs | First link of the kinetic chain; starts the power |
| Rotation / Cocking | **Shoulder Turn** | Body | Torso and shoulders rotate toward the target after the hips | Passes hip energy to the arm; ball comes out as shoulders square |
| *(new overlay)* | **Hip–Shoulder Separation** | Body | Window where hips have turned further than the shoulders | Stores elastic "torque" for a faster shoulder turn |
| Rotation / Cocking | **Layback** *(late cocking)* | Arm | Forearm and ball lay back behind the head to the most-cocked point (max layback) | Puts the arm on stretch to whip forward; peak shoulder stress |
| Arm Acceleration | **Arm Acceleration** *("elbow leads")* | Arm | From max layback the arm whips forward, elbow leading, to release | Delivers ball speed and spin; sets the release point |
| Release | **Release** *(event marker)* | All | The instant the ball leaves the hand | Sync point for comparisons; consistency of release = accuracy |
| Follow-through | **Finish** *(follow-through)* | Arm | Arm decelerates across the body, thumb down to the opposite hip, back foot drags through | Protects the arm and shows full energy transfer to the target |

---

## 5. Open questions and where sources disagree

1. **When does "cocking" start?** Kelly 2002 (the only QB-specific phase-definition paper) starts early cocking at **rear-foot plant**. Fleisig 1996 and IJSPT 2025 (baseball-derived scheme) start arm cocking at **front-foot contact**. Proposal: avoid "cocking" as a main label and use Load (coach-defined) + Layback (ends at MER), with both research definitions in the info card.
2. **What "load" means.** Coaches use it for (a) the **ball** going to the loaded position (Suhr) and (b) **loading the back hip/leg** (QB Stable, "quick load, quick fire"). Proposal: "Load" = arm/ball; back-leg loading is described inside Hitch/Set and Stride. QB Stable also says weight shifts *back* into the rear hip at front-foot plant, which conflicts with House/Suhr/Brees ("get over the front foot"). I treat it as low-confidence.
3. **Hitch: technique or flaw?** "Hitch step" is footwork technique (Walsh, Suhr). "A hitch in the motion" is an arm fault. Walsh says timed patterns use **no** hitch. The app must allow a 0-ms Hitch/Set and label it "Hitch / Set".
4. **End of the follow-through.** Kelly: release → max horizontal adduction (across the body). Fleisig/IJSPT: release → max internal rotation (deceleration), then follow-through to a balanced position. Proposal: one "Finish" bar with an optional "Arm deceleration" sub-span.
5. **Hip–shoulder separation magnitude.** House: 30–40° for QBs. IJSPT 2025 IMU: ~20°, ~11° at release. Different methods (3-D marker vs IMU vs coach estimate) and populations. The app's monocular-depth value is approximate either way, so show it as a relative/compare metric, not against a "target" number.
6. **Does hip rotation start before front-foot plant in QBs?** It's commonly taught for pitchers, but I found no QB-specific source stating onset timing relative to plant. Keep Hip Drive's start purely data-driven.
7. **Order of segment peaks is not always textbook.** Pitching research finds many throws are not perfectly proximal-to-distal (Sports Biomechanics, kinematic sequence patterns; not opened in full). The sequencing badge should therefore be informational, not a pass/fail grade.
8. **Drop-back throws vs stationary drills.** Most user videos may be stand-and-throw. Cabarkapa (n = 1) found drop type changes rear-leg force and elbow angle but not ball speed. Proposal: if no drop is detected, collapse the Drop/Hitch lane to "Stance → Stride" automatically and say so.
9. **Measurability from a phone video.** MER, internal rotation and horizontal adduction are 3-D lab quantities. In ThrowLab, Layback and Finish ends are **proxies** from 2-D landmarks. The Body lane (pelvis/trunk rotation) is the least reliable from side-on monocular video.
10. **Source quality.** Fleisig 1996, Kelly 2002 and Rash & Shapiro 1995 are peer-reviewed but old and lab-based (high-school/college QBs; Kelly's EMG subjects were recreational athletes). IJSPT 2025 is a small pilot (n = 8). Cabarkapa 2020 is a single-subject case study at 30 Hz. Tom House / 3DQB numbers are respected practitioner claims without published methods. QB Factory and QB Stable pages are commercial blogs (QB Factory reads as possibly auto-generated, and its "shuffle" drop description conflicts with Walsh/Suhr's big step + crossover + gather). Cover1 is analysis journalism quoting coaches. I could not open Fleisig's full PDF (host error) or Bohnert 2016 (Cloudflare). The Fleisig timing percentages come from search-index extracts of that PDF, not the full text. I found no published phase scheme directly from Jordan Palmer, Steve Calhoun or Quarterback Collective. Their methods are known mostly through media, and I did not rely on them.

---

## Sources
Peer-reviewed / academic
- Kelly BT, Backus SI, Warren RF, Williams RJ. *Electromyographic analysis and phase definition of the overhead football throw.* Am J Sports Med 2002;30(6):837-844. https://pubmed.ncbi.nlm.nih.gov/12435650/ · https://doi.org/10.1177/03635465020300061401
- Fleisig GS, Escamilla RF, Andrews JR, et al. *Kinematic and kinetic comparison between baseball pitching and football passing.* J Appl Biomech 1996;12(2):207-224. https://journals.humankinetics.com/view/journals/jab/12/2/article-p207.xml · PDF copy: https://motusspt.com/wp-content/uploads/2023/02/Comparison-between-Baseball-Pitching-and-Football-Passing.pdf
- Rash GS, Shapiro R. *A three-dimensional dynamic analysis of the quarterback's throwing motion in American football.* J Appl Biomech 1995;11(4):443-459. https://doi.org/10.1123/jab.11.4.443
- *Kinematic Sequencing of the Football Pass Using Inertial Motion Analysis.* Int J Sports Phys Ther 2025 (pilot, n = 8). https://pmc.ncbi.nlm.nih.gov/articles/PMC12317801/ · https://doi.org/10.26603/001c.142488
- Toffan A, Alexander MJL, Peeler J. *Comparison of the technique of the football quarterback pass between high school and university athletes.* J Strength Cond Res 2018;32(9):2474-2497. https://doi.org/10.1519/jsc.0000000000002068
- Cabarkapa D, Fry AC, Mosier EM. *Kinetics and kinematics of commonly used quarterback throwing approaches – a case study.* The Sport Journal. https://thesportjournal.org/article/kinetics-and-kinematics-of-commonly-used-quarterback-throwing-approaches-a-case-study/
- Seroyer ST et al. *The kinetic chain in overhand pitching.* Sports Health 2010. https://pmc.ncbi.nlm.nih.gov/articles/PMC3445080/ (pitching; used only for general proximal-to-distal order)
- Bohnert KR. *A complete kinematic, kinetic, and EMG analysis of the football throw in collegiate quarterbacks.* MS thesis, Univ. of Kentucky 2016 (n = 3; not opened). https://uknowledge.uky.edu/khp_etds/32/

Coaches / practitioners
- Tom House with L. Berra, *Throwing a Football vs. Throwing a Baseball* (Mustard). https://teammstrd.com/football-vs-baseball/
- Justin Arth (A11 Performance, trains with House), *Quarterback vs. Pitcher*. https://www.a11performance.com/a11-performance-blogs/qcf871u44lvilkjrll19kiws7iqax0
- New Orleans Saints, *The Mechanics Behind a Drew Brees Pass* (Tom House quotes). https://www.neworleanssaints.com/drew-brees/throwing-mechanics
- Bill Walsh, *Controlling the Ball With the Pass* (1979 clinic). http://www.westcoastoffense.com/bill%20walsh%20article%201.htm
- Gene Suhr, *Developing the High School Quarterback*, Gridiron Strategies. https://gridironstrategies.com/article/developing-the-high-school-quarterback
- Cover 1, *Taming Josh Allen's Arm* (Jordan Palmer, Tony Racioppi, Justin Macdonald, Dub Maddox, Tom House). https://www.cover1.net/taming-josh-allens-arm-how-mechanical-tweaks-have-buffalos-qb-primed-for-a-year-3-leap/
- QB Stable, *Throwing on the Run* (commercial blog). https://theqbstable.com/blog/throwing-on-the-run-quarterback-mechanics
- QB Factory, *QB Drop Back Footwork Drills* (commercial blog, low confidence). https://qbfactory.com/2026/09/28/qb-drop-back-footwork-drills/
