# ThrowLab terminology v2 (the user's terms), research write-up

Status: **PROPOSAL FOR REVIEW. No app code has been changed.** Written Fri Oct 30, 2026 (ET).
Builds on `docs/terminology-proposal.md` (v1). v1 sources are reused where relevant.

The user's terms:
- **Footwork:** Base, Front Stride
- **Body:** Shoulder Rotation, Hip Drive
- **Arm:** Base, Backstroke, Upper 90 Position, Elbow Path, Elbow Extension

---

## 0. Headline findings

1. **This vocabulary matches one coaching school closely.** That school is Coach **Grant Caraway / First Down Training** (FDT; QB camps in about 15 states). FDT's written posts and a film breakdown (transcript read) use **base**, **front stride**, **backstroke / "stroke"**, **"opposite L"**, **"hips take you to 90"**, **hip drive**, and **"chasing the hip"**. A YouTube video, "The PERFECT QB THROWING MOTION", gives the sequence as *"front stride, rotation, then ball."* Its transcript was seen only in a search extract, and the channel is probably FDT but that is **unconfirmed**. So these terms are being read the way FDT appears to use them. The user should confirm that is the intent.
2. **"Upper 90" as a phrase was not found in any QB source.** Searches return soccer ("upper 90" = the top corner of the goal), a recruiting firm called "Upper 90 Football", and pitchers "throwing upper 90s" mph. The **concept** is well documented, though:
   - Caraway: *"nobody lifts straight to 90. Your hips take you to 90."*
   - Drayson QB Academy calls it the "90/90 position" / Load Position.
   - Justin MacDonald (CoachUp): *"a 90 degree angle at your elbow and armpit."*

   Proposed meaning: **throwing elbow bent ~90°, upper arm raised ~90° from the torso (elbow about at shoulder height), ball up behind the head.** It is the "loaded" arm position just before the arm goes forward. **This is an interpretation to confirm.**
3. **Arm-lane "Base" was not found as an arm term in any source.** The most plausible meaning is the **ball's starting carry position before the hands break**. Caraway: ball "on the right pec," shoulders relaxed, not by the ear. Drayson's "Start Position": nose of the ball down, on the chest, elbows in. **This is an assumption. Ask the user.**
4. **Sources disagree on when the arm reaches "90".** It matters for the timeline:
   - Caraway/FDT: at front-foot strike the arm should be in the **backstroke ("opposite L")**, *not* at 90. The **hips** then bring it to 90.
   - Drayson: the ball is at **90/90 when the front foot lands**.
   - Fleisig 1996 (lab, 26 HS/college QBs): at front-foot contact, average shoulder abduction is about **96°** and elbow flexion about **77°**. That is already close to "90/90" on average. These values come from search-index extracts of the PDF; the full text would not load.
   - The app should **measure** when Upper 90 is reached relative to front-foot plant, not assume it.
5. **Shoulder Rotation is listed before Hip Drive. That order needs a decision.** In the forward throw, research and coaches agree that **hips lead and shoulders follow** (Fleisig: QB pelvis peak at ~56% vs upper-torso peak at ~62% of front-foot-contact→release). But coaches also describe the shoulders **turning back** (coiling away from the target) during the backstroke, *before* the hips drive. Caraway: "shoulders are going back" while "hips are going forward". Windy City Gridiron: "the shoulder must rotate backwards… on the backswing". So "Shoulder Rotation" could mean (a) the forward turn only, or (b) a backward coil plus the forward turn. The proposal below handles both (§2, Body lane).

---

## 1. Events (instant markers that connect the lanes)

| Event | Meaning | 2D detection idea (MediaPipe) | Confidence |
|---|---|---|---|
| **Set** | Feet settle into the Base (end of drop, or start of a stand-and-throw) | both ankle speeds (27/28) low for N frames after any drop | Medium-high |
| **Hands Break** | the hands separate and the ball starts back | wrist-to-wrist distance (15↔16) rises above a fraction of shoulder width (11↔12) | Medium-high |
| **Front-Foot Lift** | the front foot leaves the ground | lead ankle/heel (27/29 or 28/30) speed onset | Medium-high |
| **Front-Foot Plant** (foot strike) | the front foot lands | lead ankle speed returns near 0 (existing `footPlant`) | High on a steady side view |
| **Upper 90 reached** | the arm first reaches ~90/90 | 2D elbow angle (shoulder-elbow-wrist) near 90° and elbow height near shoulder height | Low-medium |
| **Max Layback** | the most "cocked" point, the arm's turnaround | throwing wrist furthest behind the shoulder along the throw axis (existing `maxLayback`) | Medium |
| **Release** | the ball leaves the hand | peak wrist speed (existing), confirmed by the ball tracker where available | Medium (known ~700 ms error on a bad slow-motion clip) |
| **Finish** *(optional)* | end of the follow-through | throwing wrist crosses the body midline / speed < 20% of peak | Medium |

All thresholds are **design choices to tune on real clips. None come from a source.**

---

## 2. Term-by-term

> MediaPipe Pose indices used below: 11/12 shoulders, 13/14 elbows, 15/16 wrists, 23/24 hips, 25/26 knees, 27/28 ankles, 29/30 heels, 31/32 foot index (toes). "Throwing side" = 12/14/16/24/26/28 for a right-hander.
> **General 2D limit:** MediaPipe's z (depth) is a rough monocular estimate. Rotations about the vertical axis (hips, shoulders) and arm angles that are not parallel to the camera are **foreshortened**. Best camera: side-on from the **throwing-arm side**, perpendicular to the throw line, full body in frame, steady, 60 fps or more.

### FOOTWORK LANE

#### F1. Base *(footwork; "platform", "set your base")*
- **Definition:** The balanced throwing platform the QB sets before stepping: feet **just outside shoulder width**, knees slightly bent, "butt down" (hip-hinged, glute-loaded), weight on the inside of the feet, posture vertical from the waist up.
- **Purpose:** The base is the foundation of the throw. It makes the front-foot strike consistent and lets the legs produce ground force. Caraway: *"A lot of guys can have a flawed upper half but their base saves them, but you can't have it the other way around."* A good base also keeps the front stride short ("eliminate a long front stride").
- **Good looks like / cues:** "Feet just outside your shoulders." "Sit your butt down." "Slight bend in the knees." "Vertical posture." Push from the **inside arch of the back foot**. When hitching up in the pocket, keep the base width ("hitch out, not up", Caraway on Herbert).
- **Common faults:** Narrow base, which leads to an overstride to compensate (Windy City on Fields: "narrow base to long stride"). Standing tall with locked knees. Hunched posture. Base too wide on the back leg. Losing the base when hitching or after a scramble ("get set to your platform").
- **Sequence / overlaps:** Starts at **Set** (end of the drop) or clip start; ends at **Front-Foot Lift**. It overlaps the arm's **Base** and the start of **Backstroke**. Caraway says the push off the back leg "starts the backstroke", so the backstroke begins at the end of Base. Under center or with a drop, the earlier footwork (stance, drop, hitch) is *not* named in the user's list; see §4.
- **2D detection:** start = both ankles still after the last drop step (or clip start); end = Front-Foot Lift. Metric **Base width ratio** = horizontal ankle distance (27↔28) ÷ shoulder width (11↔12). Side-on, the feet partly overlap in depth, so this ratio is **only reliable from a front or back camera**. Side-on, report the knee angle (hip-knee-ankle) and trunk lean instead. Confidence: timing **medium-high**; width **low side-on / medium front-on**.
- **Timing from sources:** none QB-specific for base duration.

#### F2. Front Stride *(stride, lead step, step to the target; biomech "stride phase")*
- **Definition:** The front foot lifts and steps toward the target, ending at **front-foot plant (foot strike)**.
- **Purpose:** It aims the throw, shifts weight from the back leg to the front, and triggers the hips. Caraway: *"How fast can you get your front foot down? That's the foundation of your motion. That activates your hips and makes your release quicker."* Josh Allen (Buffalo News, via TwoBillsDrive 2018): *"I had a problem with a long front step and that was causing my elbow to drop… when I… take a small front stride and get (the left foot) down… as fast as possible, the ball comes out quicker."*
- **Good looks like / cues:** Short, quick stride. Land with a **slightly bent front knee**. Toe toward the target. Get the foot down fast. QB strides are shorter than pitchers' (Fleisig 1996). House: about one foot-length (coach claim, v1).
- **Common faults:** **Overstride**, which locks the front knee, drops the elbow and breaks the hip-shoulder-arm sequence (Allen quote; Fields, Windy City). Stepping off-line. Landing stiff-legged. Opening the front foot too early (TJ Fleeton, QB Fleet, says keep the front foot closed "a little longer" for rotational power; low-quality source).
- **Sequence / overlaps:** Front-Foot Lift → **Front-Foot Plant**. It overlaps **Backstroke**: the ball should be in the backstroke / "opposite L" *when the foot lands* (Caraway). Drayson instead says the ball is at 90/90 at landing (§0.4). It also overlaps the start of **Hip Drive**. When hip rotation *starts* relative to plant in QBs is not established; IJSPT 2025 says only that pelvis rotation toward the target "began earlier in the cocking phase", which starts at plant.
- **2D detection:** start = lead-ankle speed onset; end = lead-ankle speed back near 0 (current `strideStart`/`footPlant`). Extra metrics: **stride length ÷ base width** or ÷ leg length (relative only); **front knee angle at plant**; **toe direction** (heel 29/30 → toe 31/32 vector vs throw direction; weak side-on). Confidence: **high** for plant timing on a steady side view; medium for stride length.
- **Timing from sources:** Biomech stride = lead-leg lift → front-foot contact (IJSPT 2025; Fleisig 1996). House: weight shift to foot strike in about 0.15–0.20 s (coach claim, v1).

### BODY LANE

#### B1. Shoulder Rotation *(shoulder turn, torso/trunk rotation; coach also "coil", "keep the front shoulder closed")*
- **Definition (proposed, two parts):**
  - **(a) Coil (optional sub-span):** During the backstroke the shoulders turn slightly *away* from the target and the front shoulder stays closed, while the hips start forward.
  - **(b) Forward rotation:** The upper torso turns toward the target *after* the hips, pulling the arm through. It continues through release, and the QB finishes "square" to the target.
- **Purpose:** Stores and then releases the "torque" (hip-shoulder separation) built by the hips and passes it to the arm. Caraway: *"Your shoulders go slightly back as your hips go through, that is the key for torque."* Fleisig 1996 (SDSU summary) found QBs **begin rotating the shoulders sooner** than pitchers to make up for the heavier ball.
- **Good looks like / cues:** Front shoulder closed until the hips have started. "Hips first, shoulders second." Finish square to the target without "swinging the left shoulder outside your frame" (Caraway on Herbert). Keep the front arm tight. Eyes and shoulders level.
- **Common faults:** **Shoulders fly open early** (the torso opens with or before the hips, losing separation; SpinLab "torso fires too early"). No shoulder turn at all, an "arm throw" (Fields at Ohio State, Windy City). Over-rotating the front shoulder at the finish. Shoulder tilt that doesn't match the arm slot (pitching source, Tread).
- **Sequence / overlaps:** (a) overlaps **Backstroke** and **Front Stride**. (b) starts after Hip Drive begins and runs through **Upper 90 → Elbow Path → Elbow Extension → Release**, and into the Finish. Fleisig QB means: pelvis peak ~56%, upper-torso peak ~62%, max layback ~71% of front-foot-contact→release. So the shoulders peak **before** max layback, while the arm is still cocking. IJSPT 2025 (n = 8 youth QBs): the trunk was rotated ~40° away from the target at foot contact and reversed to ~21° toward the target during acceleration. Hip-shoulder separation was about 20°, smallest at release (11°).
- **2D detection:** Shoulder-line angle from 11↔12, plus **projected shoulder width** (shrinks when the chest faces the side camera, grows as it turns toward the target, depending on camera side). Use z only as a tie-breaker. start (forward) = shoulder-line angular velocity toward the target rises above a threshold; peak = max angular velocity; end = shoulders square or velocity decays (usually at or just after Release). Coil (a) = shoulder-line rotation *away* from the target before forward onset. Confidence: **low-medium** side-on (rotation about the vertical axis is the hardest thing to see in 2D); medium from a camera behind the QB.

#### B2. Hip Drive *(hip rotation, "drive the back hip", "chase the hip", "open/fire the hips")*
- **Definition:** The back leg pushes off the inside arch and drives the **back hip** forward and around toward the target. The pelvis rotates open while the shoulders stay back. Caraway/FDT also mean **"the hips take the arm up to 90"**: the hip turn, not an arm lift, carries the ball into the Upper 90 position.
- **Purpose:** The engine of the throw and the first link of the kinetic chain (legs → hips → shoulders → arm). Caraway: *"arm strength does not come from [the arm]… it comes from… these legs."* *"What's coming through first, the hip or the ball? The hip. That's called chasing the hip. You want the ball to trail behind your hip."* House on Brees (v1): the hips open "while the throwing shoulder stays back for as long as possible."
- **Good looks like / cues:** "Push off the inside arch, push **out**, not up." Don't lock the back leg out or "pop the butt out". The back hip comes through before the ball. The ball trails the hip. Hips are nearly square while the shoulders are still closed.
- **Common faults:** **Late hips**, where the arm goes before the hips (SpinLab: "hips should be fully rotated before the arm accelerates through"). Pushing *up* off the back leg instead of out. Locking the back knee. Not rotating at all (all-arm throw). Hips and shoulders turning together (no separation).
- **Sequence / overlaps:** It starts around **Front-Foot Plant**. Coaches tie it to the foot getting down ("that activates your hips"), but there is no QB study of onset timing relative to plant. It runs through **Upper 90** (Caraway: hips take you to 90) and the start of **Shoulder Rotation (forward)**, and peaks before the shoulders (Fleisig: ~56% vs ~62%). Max layback (~71%) comes after both peaks. IJSPT 2025: the pelvis "generally faced the target for the remainder of the throw" once rotated.
- **2D detection:** start = **rear hip (24) moves toward the target** plus hip-line (23↔24) rotation onset; supporting signal = rear knee (26) moving forward/inward. Peak = max hip-line angular velocity. End = hips square to the target (projected hip width at max/min) or velocity decayed. Confidence: **low-medium** (same 2D rotation limit as shoulders; the hip landmarks are also MediaPipe's least precise). Present it as approximate, especially the start.

### ARM LANE

#### A1. Base *(arm / ball "base", start position, ball carriage). ⚠️ ASSUMED MEANING, CONFIRM WITH THE USER*
- **Definition (assumed):** The ball's starting position before the throw starts: two hands on the ball at the **chest / throwing-side pec**, nose of the ball slightly down, elbows in, shoulders relaxed.
- **Purpose:** A consistent, relaxed starting point gives a consistent backstroke. Ball security in the pocket. Caraway: *"not a single [NFL QB] holds the ball by their ear… relaxed shoulders… ball on their right pec. If you are tense in your shoulders you can't produce the maximum ground force and torque."* Drayson: holding it high "on the shelf" with elbows out "predisposes [the QB] to picking the elbow up to start his throwing motion", with impingement risk.
- **Good looks like / cues:** Ball on the pec, nose down, elbows in, two hands, shoulders and traps loose.
- **Common faults:** Ball by the ear ("on the shelf"). Tense traps. Ball held very low (a longer path; The Athletic on Trey Lance discusses holding it too high and dipping, but the article is paywalled and was seen only in a search extract).
- **Sequence / overlaps:** Matches the footwork **Base** (and any drop). Ends at **Hands Break**.
- **2D detection:** both wrists (15, 16) close together (distance < ~0.5 × shoulder width, a design choice) and between shoulder and hip height. End = Hands Break. Confidence: **medium-high**.
- **Other possible meanings to ask about:** (i) the **grip** / hand position on the ball; (ii) the arm's **"foundation" at foot strike** (some coaches use "base" loosely for any set position); (iii) the user meant the footwork Base to show in both lanes. The two lanes also need distinct UI labels, e.g. **"Base (feet)"** and **"Ball Base"**.

#### A2. Backstroke *(takeback, "stroke", "takeaway"; FDT: get to the "opposite L")*
- **Definition:** From the hands breaking, the ball moves **back** away from the target, from the chest toward the back shoulder, rather than being lifted straight up to 90. It ends in an **"opposite L"** (or "slightly above or below that") as the front foot lands. Interpretation: the elbow is bent roughly at a right angle with the ball/forearm pointed back, away from the target, not yet up behind the head.
- **Purpose:** It loads the arm in a way that lets the **hips** (not the arm) bring the ball up, so the sequence stays front stride → rotation → ball. FDT video: lifting to 90 at foot strike makes the ball "dip behind your head", stresses the rotator cuff and elbow, causes an upper-body lean and an overly high release, and costs torque. Jay Fiedler (The Athletic, extract): moving the ball "from your chest to your back shoulder, also known as the backstroke or takeaway"; "baste the top", rotating the hand on top of the ball, "puts your elbow in the right position".
- **Good looks like / cues:** "Take it back, don't lift it." Get to the opposite L "or thereabouts" by foot strike. Hand on top of the ball ("baste the top"). Front shoulder closed. Elbow **below** the ball (Drayson "no wing"). Compact: elite QBs' shapes differ (Lawrence "more of an L", Rodgers "tighter", Herbert "tighter", per FDT).
- **Common faults:** **Lifting straight to 90** (FDT's main fault). **"Wing"**: elbow higher than the ball during the takeback (Drayson). Too long/loopy, or a big dip (batted balls, slow release; Windy City, Lance article). **Hitch**: an extra pump or flip of the ball above the elbow (Fields). Backstroke too quick for the hips, or too late; the Lance article quote says a quick backstroke can work if it "times up with their hip".
- **Sequence / overlaps:** Hands Break → it ends at the opposite L, which FDT ties to **Front-Foot Plant**. It overlaps the end of footwork **Base**, all of **Front Stride**, and the Shoulder **coil**. Kelly 2002's "early cocking" (rear-foot plant → max shoulder abduction, ~49% of the throw) covers Backstroke + rise to Upper 90.
- **2D detection:** start = Hands Break. During: throwing wrist moves backward (away from the target) relative to the throwing shoulder. End = **turnaround**, the first frame where the wrist/forearm stops moving back and starts rising toward vertical (wrist above elbow). Metrics: **forearm angle** (elbow→wrist vs vertical), **elbow-above-ball check** (elbow y above wrist y = "wing" flag), and the arm shape at Front-Foot Plant (opposite L vs already at 90). Confidence: **medium** side-on. The backward ball motion is in the camera plane when filmed side-on.

#### A3. Upper 90 Position *(90/90, "loaded position", "up to 90"). Meaning interpreted, confirm*
- **Definition (proposed):** The loaded throwing position: **elbow bent ~90°**, **upper arm ~90° from the torso** (elbow about at shoulder height, "90 degree angle at your elbow and armpit"), forearm up and the ball behind/beside the head, ready to go forward. In FDT's model the **hips take the arm here** after the front foot lands.
- **Purpose:** It is the arm's launch position. A consistent 90/90 gives a consistent slot and release point and keeps the arm in line with the shoulders as the torso turns (pitching parallel: elbow "in line with the shoulders" when rotation begins, Tread Athletics). Drayson: hitting the Load Position (90/90) is "where we have loaded all our potential energy."
- **Good looks like / cues:** Elbow at or slightly above shoulder height. Elbow angle near 90 ("don't break the angle": Windy City notes 90° or 135° styles; whichever, keep it constant). Front shoulder still closed. Reached **with** the hips, not lifted by the arm.
- **Common faults:** Getting to 90 too early (lifted, so the ball dips behind the head; FDT). Low elbow / arm drag (elbow below the shoulder line when rotation begins; Tread, pitching). "Tucked" arm, too narrow (Drayson). Elbow angle changing ("arm angle breakage", Fields).
- **Sequence / overlaps:** Reached around or after **Front-Foot Plant** (FDT: after, driven by **Hip Drive**; Drayson: at plant; Fleisig averages ~96° abduction / ~77° elbow flexion at plant). It is held or passed through into **Max Layback** while the **Shoulder Rotation** is underway. Lab data: IJSPT 2025 found shoulder abduction peaked ~112° and elbow flexion ~100° "at the beginning of the acceleration phase" (max layback). Fleisig max elbow flexion during cocking ~113° (search-extract value). So the real loaded angles in lab QBs are a little *past* 90/90. "90" is a coaching approximation.
- **Recommended model:** a **short phase** from *Upper 90 reached* to *Max Layback* (the arm's turnaround), with the arm angles at entry shown on the card.
- **2D detection:** entry = first frame after the backstroke where the 2D elbow angle (12-14-16) is within a band around 90° **and** the elbow is near shoulder height (shoulder→elbow vector ~horizontal relative to the trunk line 24→12). Exit = **Max Layback**. Confidence: **low-medium**. The elbow angle is foreshortened whenever the forearm points toward or away from the camera, which it does at layback in a side view. Show "≈90°" values as approximate and compare them to the user's own reference clip, not to a lab norm.

#### A4. Elbow Path *("lead with the elbow", "elbow rises", arm slot / plane)*
- **Definition:** The route the throwing **elbow** travels from the loaded position forward to release. The elbow leads the hand, stays at or slightly above the shoulder line, and travels toward the target in line with the shoulders' rotation (no pushing, no dropping, no swinging wide).
- **Purpose:** The elbow path sets the arm slot and release point (accuracy) and how much of the body's rotation reaches the ball (velocity). It is also a big arm-health factor. Bill Renner has a video titled "Fix Arm/Shoulder Pain by Adjusting Elbow Path" (title only seen). Fleisig 1996 (summary): QBs use more elbow flexion and horizontal adduction in cocking and at release, "the phenomenon known as *leading with the elbow*", to handle the heavier ball.
- **Good looks like / cues:** "Elbow leads." The elbow "rises a little", not a flat push (TJ Fleeton). Elbow about level with the ear at release with a vertical forearm (Drayson). The arm stays in the plane of shoulder rotation (Tread, pitching). Finish high across the body toward the opposite pec (Windy City) or opposite hip (v1 sources); the sources disagree.
- **Common faults:** **Dropped elbow** below the shoulder line (Allen's overstride; arm drag). **Pushing** (the elbow shoves straight forward, "pushy instead of whippy"; DAC Baseball, Fleeton). **Wing / elbow above the ball** early. Elbow flying out wide or sidearm (accuracy; CoachUp/MacDonald). Over-the-top / too high (Fields).
- **Sequence / overlaps:** From **Max Layback** (end of Upper 90) to **Release**. If the user wants it to include the elbow's rise during the backstroke, it starts at Hands Break instead (open question). It overlaps **Shoulder Rotation (forward)**, the late **Hip Drive**, and **Elbow Extension** (the elbow keeps leading while the forearm unfolds).
- **2D detection:** Track elbow (14) trajectory every frame; draw it as a trail like the ball path. Metrics: **elbow height vs shoulder line** (signed distance of 14 from the 11→12 line, ÷ torso length), "**elbow leads wrist**" (elbow ahead of the wrist along the throw axis from max layback until late in extension), and **elbow-path deviation vs reference** (re-use the ball-path deviation code). Phase start/end come from events. Confidence: **medium** for the trail side-on; depth (wide vs tight) is **low**.

#### A5. Elbow Extension *(arm extension, "get long", "whip"; biomech: elbow extension in the acceleration phase)*
- **Definition:** The elbow straightens rapidly as the forearm and ball whip forward through release. It is driven mainly by the trunk and shoulder rotating, and is paired with shoulder internal rotation and the wrist turning down (pronation).
- **Purpose:** It turns rotation into hand and ball speed and sets the release point. SpinLab: a fast-extending elbow "acts like a lever". The amount and consistency of extension at release relate to accuracy (SpinLab claim).
- **Good looks like / cues:** Extension happens **late**, as the shoulders square, not as a push from the start. "Long fingers", "extend out" at release (Caraway). The arm is nearly straight but not locked at release. Lab values for elbow flexion at release: IJSPT 2025 youth QBs **~31°**; SpinLab blog "ideally 30–40°" (a different SpinLab blog says "nearly 0°" at release, which contradicts this). Fleisig max elbow-extension angular velocity **~1760°/s** (search-extract value; SpinLab says "often over 1500°/s", unsourced).
- **Common faults:** Extending early (a "push" from the elbow, an "arm-long" pull; SpinLab warns of the arm "getting long" during the pull). Short-arming / never fully extending (a collapsed elbow, >100° flexion at layback per SpinLab, which stresses the elbow). Inconsistent extension, which gives an inconsistent release point.
- **Sequence / overlaps:** Starts at the **minimum elbow angle (max flexion)**, which in lab QBs is at or near **Max Layback** (IJSPT: ~100° flexion at the start of acceleration). Ends at **Release** (extension continues slightly into the Finish). It overlaps the late **Elbow Path** and **Shoulder Rotation**. IJSPT: the elbow extended "from 99° to 31°" across acceleration (max layback → release). Kelly 2002: acceleration ≈ **15 ± 4%** of the throw.
- **2D detection:** 2D elbow angle (12-14-16) per frame; start = its minimum after Upper 90; end = Release. Metrics: extension range, peak angular velocity (relative only), angle at release. Confidence: **medium for timing, low for absolute angles** (the forearm points toward or away from the camera during acceleration in a side view). Never show 2D angles next to lab norms as if comparable.

---

## 3. Ready-to-display table

| Lane | Term | Definition | Purpose | Starts at | Ends at | Overlaps with |
|---|---|---|---|---|---|---|
| Footwork | **Base** | Balanced platform: feet just outside shoulders, knees bent, butt down, vertical posture | Foundation for a consistent foot strike and ground force | Set (end of drop) / clip start | Front-Foot Lift | Arm Base; start of Backstroke; Shoulder coil |
| Footwork | **Front Stride** | Short, quick step toward the target ending in foot strike | Aims the throw, shifts weight, triggers the hips | Front-Foot Lift | **Front-Foot Plant** | Backstroke; Shoulder coil; onset of Hip Drive |
| Body | **Shoulder Rotation** | Shoulders stay closed (coil back), then turn toward the target after the hips | Stores, then releases torque into the arm | Coil: Hands Break (optional) · Forward: onset after Hip Drive starts | Shoulders square (~Release / into Finish) | Backstroke, Upper 90, Elbow Path, Elbow Extension, Release |
| Body | **Hip Drive** | Back leg drives the back hip forward and around; pelvis opens; "the hips take you to 90" | Engine of the throw; "chase the hip": ball trails the hip | ~Front-Foot Plant (onset measured) | Hips square / rotation velocity decays | Front Stride (end), Upper 90, Shoulder Rotation |
| Arm | **Base** ⚠️ *assumed* | Ball on the throwing-side pec, nose down, elbows in, shoulders relaxed | Consistent, relaxed, secure start for the backstroke | Clip start / Set | Hands Break | Footwork Base |
| Arm | **Backstroke** | Ball taken back from the chest toward the back shoulder into an "opposite L", not lifted to 90 | Lets the hips, not the arm, bring the ball up; keeps the sequence | Hands Break | Turnaround (~Front-Foot Plant) | Footwork Base (end), Front Stride, Shoulder coil |
| Arm | **Upper 90 Position** ⚠️ *interpreted* | Elbow ~90°, upper arm ~90° from the torso, ball up behind the head: the loaded position | Consistent launch position and arm slot | Upper 90 reached (~at/after plant) | **Max Layback** | Hip Drive, Shoulder Rotation |
| Arm | **Elbow Path** | Elbow travels forward, leading the hand, at or slightly above the shoulder line | Arm slot, accuracy, arm health, energy transfer | Max Layback | **Release** | Shoulder Rotation, Elbow Extension |
| Arm | **Elbow Extension** | Elbow rapidly straightens as the forearm whips through | Ball speed and a consistent release point | Max elbow flexion (~Max Layback) | **Release** | Elbow Path (late), Shoulder Rotation |
| All | **Release** *(marker; recommended)* | Ball leaves the hand | Sync point for comparisons | instant | instant | n/a |
| Arm | **Finish** *(optional)* | Arm decelerates across the body, thumb down, back foot comes through | Arm safety; full energy transfer | Release | Finish event | Shoulder Rotation (end) |

---

## 4. Missing pieces (optional additions; flag for the user)

1. **Release (marker). Strongly recommended.** Elbow Path and Elbow Extension both end there, and it is the comparison sync point.
2. **Finish / Follow-through (Arm lane). Recommended.** Without it the timeline stops at release. Every phase scheme (Kelly 2002, Fleisig 1996, IJSPT 2025) has a post-release phase. Caraway also coaches the finish ("finish square", "follow-through up in the air gives touch").
3. **Drop / Set (Footwork, before Base). Optional.** The user's Footwork lane starts at Base. For drop-back clips the steps before Base would be unlabeled. Option: an unlabeled grey "Drop" segment, or fold the drop into Base.
4. **Hip-Shoulder Separation overlay (Body). Optional.** FDT's "hip and shoulder dissociation" is the relationship between Hip Drive and Shoulder Rotation. Keep it as a shaded window, not a phase.
5. **Footwork after plant. Optional.** Back-foot drive / drag-through, e.g. as part of Finish.
6. **Max Layback (marker).** Needed internally because Upper 90 ends and Elbow Extension starts there. Show it as a thin line.

---

## 5. Proposed overlap map

Not to scale. Order is from sources; durations are illustrative only.

```
Events:   Set   HandsBreak   FF-Lift        FF-Plant   Upper90   MaxLayback   RELEASE   Finish
            |        |          |              |          |           |           |         |
FOOTWORK  [====== Base ======][== Front Stride ==]
BODY               [~ Shoulder coil (opt) ~~~~~~~~]   [====== Shoulder Rotation (forward) =====]→
                                            [========= Hip Drive =========]
ARM       [== Base ==][====== Backstroke =======][= Upper 90 =][== Elbow Path ======]   [Finish (opt)]
                                                               [= Elbow Extension =]
```

Relationships with source support:
- **Backstroke ⟷ Front Stride:** ball goes back while the foot strides; opposite L at foot strike (Caraway/FDT; coach).
- **Front-Foot Plant → Hip Drive → Upper 90:** "get your front foot down… that activates your hips"; "your hips take you to 90" (Caraway; coach). Drayson puts 90/90 at plant instead (coach). **Disagreement.**
- **Hip Drive peaks before Shoulder Rotation; both before Max Layback:** Fleisig 1996 QB means 56% / 62% / 71% of FC→release (peer-reviewed, 1996, n = 26).
- **Elbow Extension = Max Layback → Release:** IJSPT 2025 (99° → 31°), the standard acceleration-phase definition (IJSPT, Fleisig, Kelly).
- **Elbow Path overlaps Elbow Extension:** the elbow leads while the forearm unfolds (Fleisig "leading with the elbow"; coaches). The exact split between them is a design choice.
- Kelly 2002 phase shares (rear-foot plant → max horizontal adduction, total 1.00 ± 0.22 s): early cocking 49%, late cocking 20%, acceleration 15%, follow-through 16%. They map only loosely onto these terms.

---

## 6. Open questions for the user

1. **Arm-lane "Base":** does it mean (a) the ball's starting position on the chest before the hands break (my assumption), (b) the grip, (c) the arm's position at foot strike, or (d) something else? And may we label the two Bases differently ("Base (feet)" vs "Ball Base")?
2. **Upper 90:** is it the "90/90" loaded position (elbow ~90°, elbow at shoulder height, ball up behind the head)? Is it a **position held briefly** (Upper 90 reached → Max Layback) or a **single instant**?
3. **Where should the arm be at foot strike?** In the backstroke / opposite L (Grant Caraway / First Down Training style, which these terms match) or already at 90 (Drayson)? This sets the "good" reference in the insights text. The app can measure either.
4. **Shoulder Rotation order:** the user listed it before Hip Drive. Does it include the **backward coil** during the backstroke (so it starts first), or only the forward turn that follows the hips?
5. **Elbow Path start:** only the forward path (Max Layback → Release), or the elbow's whole journey from Hands Break?
6. **Add Release (marker) and Finish (phase)?** Recommended. Add a Drop segment before Base?
7. Is there a specific coach or program behind this vocabulary (e.g. First Down Training)? If so, I can align definitions and cues with their material exactly.

---

## 7. Where sources disagree / use terms differently
- **Arm at foot strike:** FDT (opposite L, not 90) vs Drayson (90/90 at landing) vs Fleisig lab averages (~96° abduction, ~77° elbow flexion at plant).
- **"Lift" vs "take back":** "old-school" coaching was get the ball "up by your ear as quick as you can" (Lance article quote) vs FDT/Fiedler backstroke. Drayson says the ball should not actually move backward; it only *appears* to as the body moves forward. That is a real conflict with FDT's "take it back".
- **Ball start position:** FDT and Drayson say chest/pec; some coaches teach "on the shelf" by the ear (Drayson calls that an error).
- **Elbow angle at release:** IJSPT ~31°; SpinLab "30–40°" in one blog and "nearly 0°" in another.
- **Finish location:** opposite pec (Windy City) vs opposite hip/pocket (v1 sources: Suhr, House).
- **Elbow height:** FDT/Fleeton "elbow rises"; Drayson elbow level with the ear at release; Drayson also wants the elbow **below the ball** during the takeback.
- **"Upper 90" phrase:** not found in any QB source; "90/90", "90 degrees" and "loaded position" are the documented equivalents.

---

## 8. Sources and quality notes

Coaches / practitioners (vocabulary sources; opinions, not measured data):
- Grant Caraway, First Down Training. *3 QB Mechanics Tips* (Nov 2019) https://www.firstdowntraining.com/post/3-qb-mechanics-tips · *3 QB Throwing Mechanics Tips* (Feb 2020) https://www.firstdowntraining.com/post/3-qb-throwing-mechanics-tips · *3 QB Mechanics Tips* (Dec 2020) https://www.firstdowntraining.com/post/3-qb-mechanics-tips-1 · *Justin Herbert Throwing Mechanics Breakdown* (YouTube; auto-transcript read in full) https://www.youtube.com/watch?v=aXv6jKSDcHg. **Commercial camp/coaching business; the closest vocabulary match. Coach opinion.**
- *The PERFECT QB THROWING MOTION* (YouTube) https://www.youtube.com/watch?v=CPMHEARywsU. Transcript seen **only via a search-index extract** (the page timed out; subtitles were rate-limited). Probably First Down Training (mentions camps in 14 cities); **channel unconfirmed**.
- Drayson Quarterback Academy / Drayson Institute. *The Drayson Method* https://www.draysonquarterbackacademy.com/drayson-method.html. Private QB academy; clear, structured landmark definitions. Coach opinion.
- Justin MacDonald, *The Principles Of Throwing A Football*, CoachUp (2016) https://www.coachup.com/nation/articles/principles-of-throw. QB coach on a commercial marketplace blog.
- Rahul Ramachandran, *How Justin Fields' Mechanics Have Changed: Part 1*, Windy City Gridiron (2022) https://www.windycitygridiron.com/2022/5/29/23146592/how-justin-fields-mechanics-have-changed-part-1-elbow-hitch-quarterback-mechanics-nfl-bears-chicago. **Fan-blog analyst; low authority**, useful only for fault descriptions.
- Josh Allen quote (Buffalo News), via TwoBillsDrive (2018) https://www.twobillsdrive.com/2018/08/22/fixing-footwork-has-allowed-josh-allen-to-make-big-strides-with-the-bills/. A first-hand NFL QB quote, relayed second-hand.
- The Athletic, *49ers QB Trey Lance… the myth of dipping the ball* (2022) https://www.nytimes.com/athletic/3488441/2022/08/11/49ers-trey-lance-quarterback-throwing-analysis/. **Paywalled; only search-extract snippets seen** (a coach "Hewlett" is quoted on backstroke timing).
- The Athletic, Jay Fiedler backyard tips (2023) https://www.nytimes.com/athletic/663432/2023/11/18/three-thanksgiving-backyard-football-tips-from-former-nfl-quarterback-jay-fielder/. Former NFL QB; **seen via search extract only**.
- TJ Fleeton, QB Fleet breakdown https://qbfleet.com/qb-form-breakdowns/engineering-the-perfect-launch-qb-form-breakdown-with-braiden/. Small commercial coaching site; low weight.
- Bill Renner, QB drill videos https://www.billrennerfootball.com/quarterbacks. Only the title "Fix Arm/Shoulder Pain by Adjusting Elbow Path…" seen.
- SpinLab AI (Joe Mohr) blogs: https://www.spinlabai.com/blog/the-proper-kinematic-sequence-for-quarterback-throw · https://www.spinlabai.com/blog/understanding-elbow-extension-in-the-quarterback-throw · https://www.spinlabai.com/blog/elbow-extension-quarterbacks. **A vendor selling phone motion capture; numbers are unsourced and internally inconsistent.**
- Pitching analogues (**baseball, used only for general principles**): Tread Athletics https://treadathletics.com/plane-of-rotation/ · DAC Baseball https://www.dacbaseball.com/arm-action-talk-hand-or-elbow-driven/
- v1 coach sources (House/Mustard, Saints on Brees, Suhr, Walsh, Cover1): see `terminology-proposal.md`.

Peer-reviewed / academic:
- Fleisig GS et al. 1996, *Kinematic and kinetic comparison between baseball pitching and football passing*, J Appl Biomech 12(2):207-224. https://doi.org/10.1123/jab.12.2.207. Summary read at https://coachsci.sdsu.edu/csa/vol133/fleisig.htm (B. Rushall's site; the summary includes his editorial "implication"). **Numbers (96°/77° at plant, 113° max elbow flexion, 1760°/s; 56/62/71% timings) came from search-index extracts of the PDF**; the PDF host returned error 526. Peer-reviewed, but old (1996) and lab-based (200 Hz, 3-D).
- *Kinematic Sequencing of the Football Pass Using Inertial Motion Analysis*, Int J Sports Phys Ther 2025. https://pmc.ncbi.nlm.nih.gov/articles/PMC12317801/. **Read in full.** A pilot: n = 8 youth QBs (14–20), IMU sensors.
- Kelly BT et al. 2002, AJSM 30(6):837-844 (phase definitions, EMG). https://pubmed.ncbi.nlm.nih.gov/12435650/. Via v1.

Not found despite searching: any QB source using the exact phrase "Upper 90" or "upper 90 position"; any source using "Base" for an arm position.
