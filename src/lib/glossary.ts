/**
 * Glossary / definition content for every phase, moment and event on the timeline.
 * Content is condensed from docs/terminology-v2.md. These are the user's own terms; the closest public
 * vocabulary match is Grant Caraway / First Down Training. Coaches use these words differently.
 */
export type TermKind = 'phase' | 'moment' | 'event';

export interface TermDef {
  key: string;
  label: string;
  kind: TermKind;
  lane?: 'Footwork' | 'Body' | 'Arm' | 'All lanes';
  definition: string;
  purpose: string;
  cues: string[];
  faults: string[];
  /** How ThrowLab finds it on video. */
  detection: string;
  /** Typical detection confidence and the limits of a single 2-D camera. */
  confidence: 'High' | 'Medium-high' | 'Medium' | 'Low-medium' | 'Low';
  limits: string;
  /** Where the boundary is drawn on the timeline. */
  span: string;
}

export const VOCAB_NOTE =
  'These are your own coaching terms. The closest public match is Grant Caraway / First Down Training ' +
  '(base, front stride, backstroke, "hips take you to 90"). Coaches define and time these words differently ' +
  '— e.g. some want the arm at 90° when the front foot lands, others want it still in the backstroke. ' +
  '"Upper 90" itself was not found in any QB source; ThrowLab uses your definition. Timings here are ' +
  'detected from a single phone video and are estimates, not lab measurements.';

export const TERMS: TermDef[] = [
  {
    key: 'base', label: 'Base', kind: 'phase', lane: 'Footwork',
    definition: 'The balanced throwing platform set before stepping: feet just outside shoulder width, knees slightly bent, hips sat down, vertical posture from the waist up.',
    purpose: 'The foundation of the throw — a stable base gives a consistent front-foot strike, lets the legs produce force, and keeps the front stride short.',
    cues: ['Feet just outside your shoulders', 'Sit your butt down, slight knee bend', 'Push from the inside arch of the back foot', 'Hitch out, not up'],
    faults: ['Narrow base → overstride to compensate', 'Standing tall with locked knees', 'Hunched posture', 'Losing the base when hitching or after a scramble'],
    detection: 'Starts when both ankles go still (end of any drop/settle step); ends at Front-Foot Lift.',
    confidence: 'Medium-high',
    limits: 'If the clip starts already set, the start is the clip start and the phase is marked approx. Base width cannot be measured reliably side-on (feet overlap in depth).',
    span: 'Set (feet still) → Front-Foot Lift',
  },
  {
    key: 'frontStride', label: 'Front Stride', kind: 'phase', lane: 'Footwork',
    definition: 'The front foot lifts and steps toward the target, ending at front-foot plant (foot strike).',
    purpose: 'Aims the throw, shifts weight from back to front, and triggers the hips. "How fast can you get your front foot down? … That activates your hips and makes your release quicker." (Caraway)',
    cues: ['Short, quick stride', 'Land with a slightly bent front knee', 'Toe toward the target', 'Get the foot down fast'],
    faults: ['Overstride → locked front knee, dropped elbow', 'Stepping off-line', 'Landing stiff-legged', 'Opening the front foot too early'],
    detection: 'Lead-ankle speed: start = speed rises (lift), end = speed drops back near zero (plant).',
    confidence: 'High',
    limits: 'Needs the front foot visible and a steady camera. Camera shake or feet out of frame → not detected.',
    span: 'Front-Foot Lift → Front-Foot Plant',
  },
  {
    key: 'shoulderRotation', label: 'Shoulder Rotation', kind: 'phase', lane: 'Body',
    definition: 'Includes the early coil: during the backstroke the shoulders turn slightly away from the target (front shoulder closed), then turn toward the target after the hips have started, through release.',
    purpose: 'Stores and then releases the torque built by the hips (hip–shoulder separation) and passes it to the arm. "Your shoulders go slightly back as your hips go through, that is the key for torque." (Caraway)',
    cues: ['Front shoulder stays closed until the hips go', 'Hips first, shoulders second', 'Finish square to the target', 'Front arm tight, shoulders level'],
    faults: ['Shoulders fly open early (no separation)', 'No shoulder turn — an "arm throw"', 'Over-rotating the front shoulder at the finish'],
    detection: 'Shoulder-line angle from both shoulders (x and MediaPipe depth). Coil = turning away before the forward turn; forward window = angular speed above 15% of its peak.',
    confidence: 'Low',
    limits: 'Rotation about the vertical axis is the hardest thing to see from one side-on camera; MediaPipe depth is a rough estimate. Always shown as approx. Coil under ~5° is not reported.',
    span: 'Coil onset (≈ Hands Break) or forward-turn onset → shoulders stop turning (≈ Release)',
  },
  {
    key: 'hipDrive', label: 'Hip Drive', kind: 'phase', lane: 'Body',
    definition: 'The back leg pushes off the inside arch and drives the back hip forward and around; the pelvis opens toward the target while the shoulders stay back. "The hips take you to 90."',
    purpose: 'The engine of the throw — the first link of legs → hips → shoulders → arm. The ball should trail the hip ("chase the hip").',
    cues: ['Push out, not up, off the inside arch', 'Back hip comes through before the ball', 'Hips nearly square while the shoulders are still closed'],
    faults: ['Late hips — the arm goes first', 'Pushing up off the back leg', 'Locking the back knee', 'Hips and shoulders turning together'],
    detection: 'Hip-line angle from both hips (x and MediaPipe depth); window = angular speed above 15% of its peak.',
    confidence: 'Low',
    limits: 'Same depth problem as Shoulder Rotation — always approx. Timing of the start is more trustworthy than the angle.',
    span: 'Hips start opening (≈ around plant) → hip rotation stops',
  },
  {
    key: 'backstroke', label: 'Backstroke', kind: 'phase', lane: 'Arm',
    definition: 'From the hands breaking, the ball is taken back from the chest toward the back shoulder — into an "opposite L" — rather than lifted straight up to 90.',
    purpose: 'Loads the arm so the hips, not the arm, bring the ball up; keeps the sequence front stride → rotation → ball.',
    cues: ['Take it back, don\u2019t lift it', 'Get to the opposite L by foot strike', 'Hand on top of the ball', 'Elbow below the ball (no wing)'],
    faults: ['Lifting straight to 90', 'Wing — elbow above the ball', 'Too long / loopy, big dip', 'Hitch — an extra pump of the ball'],
    detection: 'Start = Hands Break (wrists separate). End = turnaround: forearm flattest with the ball behind the shoulder, just before it rises.',
    confidence: 'Medium',
    limits: 'If the turnaround is unclear the end falls back to Upper 90 and is marked approx. Two-hand separation needs both wrists visible.',
    span: 'Hands Break → turnaround (opposite L)',
  },
  {
    key: 'upper90', label: 'Upper 90 Position', kind: 'moment', lane: 'Arm',
    definition: 'A single moment: the ball has moved out of the backstroke and the throwing arm is at about a 90° angle behind the head (elbow ≈ 90°, elbow about shoulder height, forearm up).',
    purpose: 'The arm\u2019s loaded launch position — a consistent Upper 90 gives a consistent slot and release point. In this model the hips carry the arm here.',
    cues: ['Elbow at or slightly above shoulder height', 'Elbow angle near 90°', 'Front shoulder still closed', 'Reached with the hips, not lifted by the arm'],
    faults: ['Getting to 90 too early (lifted)', 'Low elbow / arm drag', 'Tucked, too-narrow arm', 'Elbow angle changing on the way'],
    detection: 'First frame after the backstroke where the 2-D elbow angle is within ±22° of 90°, the elbow is near shoulder height and the forearm points up. Shown as a diamond, time only.',
    confidence: 'Low-medium',
    limits: 'This is ThrowLab\u2019s interpretation of your definition. 2-D elbow angles are foreshortened whenever the forearm points toward/away from the camera. Never compare the angle to lab norms; compare to your own reference clip.',
    span: 'Instant (no duration)',
  },
  {
    key: 'elbowPath', label: 'Elbow Path', kind: 'phase', lane: 'Arm',
    definition: 'The forward route of the throwing elbow from the loaded position to release. The elbow leads the hand and travels toward the target at or slightly above the shoulder line.',
    purpose: 'Sets the arm slot and release point (accuracy), transfers the body\u2019s rotation to the ball (velocity), and matters for arm health.',
    cues: ['Elbow leads', 'Elbow rises a little — not a flat push', 'Stay in the plane of the shoulder turn'],
    faults: ['Dropped elbow below the shoulder line', 'Pushing the ball', 'Elbow flying wide / sidearm', 'Too far over the top'],
    detection: 'Starts at Max Layback (forward path only), ends at Release.',
    confidence: 'Medium',
    limits: 'Timing is good on a side view; how wide or tight the elbow travels (depth) cannot be judged from one camera.',
    span: 'Max Layback → Release',
  },
  {
    key: 'elbowExtension', label: 'Elbow Extension', kind: 'phase', lane: 'Arm',
    definition: 'The elbow straightens rapidly as the forearm and ball whip forward through release.',
    purpose: 'Turns rotation into hand and ball speed and sets the release point.',
    cues: ['Extend late, as the shoulders square', 'Long fingers, extend out at release', 'Nearly straight but not locked at release'],
    faults: ['Extending early — a push', 'Short-arming / never extending', 'Inconsistent extension → inconsistent release'],
    detection: 'Start = most-bent 2-D elbow angle after Upper 90 (only if the arm then straightens ≥ 20°); end = Release.',
    confidence: 'Medium',
    limits: 'Timing is medium; absolute angles are low confidence because the forearm points toward the camera during the whip.',
    span: 'Max elbow bend → Release',
  },
  {
    key: 'handsBreak', label: 'Hands Break', kind: 'event', lane: 'Arm',
    definition: 'The two hands separate and the ball starts back.',
    purpose: 'Starts the Backstroke (and usually the shoulder coil).',
    cues: ['Break the hands as the back leg pushes'], faults: ['Breaking late, then rushing the backstroke'],
    detection: 'Wrist-to-wrist distance rises above the "both hands on the ball" distance.',
    confidence: 'Medium-high', limits: 'Needs both wrists visible; falls back to hand-speed onset otherwise.', span: 'Instant',
  },
  {
    key: 'frontFootLift', label: 'Front-Foot Lift', kind: 'event', lane: 'Footwork',
    definition: 'The front foot leaves the ground.', purpose: 'Ends the Base and starts the Front Stride.',
    cues: [], faults: [], detection: 'Lead-ankle speed onset.', confidence: 'Medium-high',
    limits: 'Small shuffle steps can look like a lift.', span: 'Instant',
  },
  {
    key: 'footPlant', label: 'Front-Foot Plant', kind: 'event', lane: 'All lanes',
    definition: 'The front foot lands (foot strike).',
    purpose: 'The anchor for the forward throw: hips drive off it and coaches judge the arm position here (opposite L vs already at 90).',
    cues: ['Get it down fast'], faults: ['Late plant — arm waits on the feet'],
    detection: 'Lead-ankle speed back near zero after the stride.', confidence: 'High',
    limits: 'Steady side view needed.', span: 'Instant — dashed line through all lanes',
  },
  {
    key: 'maxLayback', label: 'Max Layback', kind: 'event', lane: 'All lanes',
    definition: 'The most "cocked" point — the ball furthest back behind the shoulder, the arm\u2019s turnaround.',
    purpose: 'Starts the Elbow Path; separates loading from accelerating.',
    cues: [], faults: [],
    detection: 'Throwing wrist furthest behind the shoulder along the throw direction, after Upper 90.', confidence: 'Medium',
    limits: 'External rotation itself is not visible in 2-D; this is a proxy.', span: 'Instant — dotted line through all lanes',
  },
  {
    key: 'release', label: 'Release', kind: 'event', lane: 'All lanes',
    definition: 'The ball leaves the hand.',
    purpose: 'End of Elbow Path and Elbow Extension, and the sync point when comparing two throws.',
    cues: [], faults: [],
    detection: 'Peak throwing-hand speed, refined by the ball tracker when the ball is tracked.', confidence: 'Medium',
    limits: 'Blurry or slow-motion clips with a wrong frame rate can shift it; you can nudge the ball path manually.', span: 'Instant — solid line through all lanes',
  },
];

export const TERM_BY_KEY: Record<string, TermDef> = Object.fromEntries(TERMS.map((t) => [t.key, t]));
