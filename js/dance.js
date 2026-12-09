// Dance animation system.
//
// A "pose" is a flat Float32Array of channels. Every move is a function of the
// musical beat that writes those channels; the Rig then turns them into real
// joint rotations (spine, clavicles, neck, head, fingers) plus two-bone IK for
// arms and legs, so feet stay on the floor while the hips move.
//
// The first 32 beats follow the reference clip ("Dame Hombro"), the next 32 are
// group variations of the same vocabulary.

import * as THREE from 'three';

/* ================================================================== */
/* Pose layout                                                          */

const P = {};
let SIZE = 0;
const channel = (name, n = 1) => { P[name] = SIZE; SIZE += n; };
channel('hip', 3);       // pelvis offset x, y, z (cm)
channel('hipRot', 3);    // pitch, yaw, roll (rad)
channel('spine', 3);     // pitch, yaw, roll
channel('head', 3);      // pitch (+down), yaw (+own left), roll (+own right)
channel('yaw');          // whole body turn
channel('clav', 4);      // left up, left forward, right up, right forward
// Hands use "side space": x = away from the body's centre, y = up, z = forward.
// Positions are measured from the shoulder in arm lengths.
for (const s of ['L', 'R']) { channel('hand' + s, 3); channel('pole' + s, 3); channel('fing' + s, 3); channel('palm' + s, 3); }
channel('curlL', 5);     // thumb, index, middle, ring, little (0 open .. 1 closed)
channel('curlR', 5);
channel('footL', 5);     // out, up, forward (cm), turn-out (rad), heel lift (rad)
channel('footR', 5);
channel('face', 3);      // smile, mouth open, brows

export const POSE_SIZE = SIZE;

const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (x) => { const t = clamp(x, 0, 1); return t * t * (3 - 2 * t); };
const frac = (x) => x - Math.floor(x);
const onBeat = (t) => { const c = 0.5 + 0.5 * Math.cos(TAU * t); return c * c; };  // 1 on the beat
const pop = (t) => { const f = frac(t); return Math.min(1, f * 14) * Math.exp(-f * 4.5); }; // quick accent

/* ================================================================== */
/* Building blocks                                                      */

// Channel offsets per side, resolved once so nothing is built inside the frame loop.
const SIDES = ['L', 'R'];
const AT = Object.fromEntries(SIDES.map((s) => [s, {
  hand: P['hand' + s], pole: P['pole' + s], fing: P['fing' + s], palm: P['palm' + s], curl: P['curl' + s], foot: P['foot' + s],
}]));

function set3(p, at, x, y, z) { p[at] = x; p[at + 1] = y; p[at + 2] = z; }

function hand(p, side, x, y, z) { set3(p, AT[side].hand, x, y, z); }
function aim(p, side, fx, fy, fz, mx, my, mz) { set3(p, AT[side].fing, fx, fy, fz); set3(p, AT[side].palm, mx, my, mz); }
function elbow(p, side, x, y, z) { set3(p, AT[side].pole, x, y, z); }
function curl(p, side, thumb, index, middle = index, ring = middle, little = ring) {
  const at = AT[side].curl;
  p[at] = thumb; p[at + 1] = index; p[at + 2] = middle; p[at + 3] = ring; p[at + 4] = little;
}

function neutral(p) {
  p.fill(0);
  p[P.hip + 1] = -2.2;                       // soft knees
  for (const s of SIDES) {
    hand(p, s, 0.17, -0.95, 0.1);
    elbow(p, s, 0.45, 0, -1);
    aim(p, s, 0.05, -1, 0.12, -1, 0, 0);
    curl(p, s, 0.2, 0.3, 0.35, 0.4, 0.45);
  }
  p[P.footL + 3] = 0.12; p[P.footR + 3] = 0.12;
  p[P.footL] = 1.5; p[P.footR] = 1.5;
  p[P.face] = 0.35;
}

/** Bounce on every beat, weight shifting from leg to leg. */
function groove(p, t, c, depth = 4, sway = 4.5) {
  const d = onBeat(t) * c.energy * c.style.amp;
  const s = Math.sin(Math.PI * t) * c.style.hips;
  p[P.hip] += sway * s;
  p[P.hip + 1] -= depth * d;
  // Waist: the hips roll and twist while the ribcage counters them.
  p[P.hipRot + 2] += -0.12 * s;
  p[P.hipRot + 1] += 0.11 * s;
  p[P.spine + 2] += 0.1 * s;
  p[P.spine + 1] -= 0.1 * s;
  p[P.spine] += 0.035 * d;
  p[P.head] += 0.09 * d - 0.03;
  p[P.head + 2] += c.style.tilt * s;
  p[P.footL + 4] += 0.28 * Math.max(0, -s) * onBeat(t + 0.5);
  p[P.footR + 4] += 0.28 * Math.max(0, s) * onBeat(t + 0.5);
}

/** The signature shoulder shake: shoulders push forward/back in opposition. */
function shimmy(p, t, c, amount, rate = 2) {
  const a = amount * c.style.shoulder * (0.8 + 0.35 * c.energy);
  const s = Math.sin(TAU * t * rate), k = Math.cos(TAU * t * rate);
  p[P.clav] += 0.38 * a * k;        p[P.clav + 1] += a * s;
  p[P.clav + 2] -= 0.38 * a * k;    p[P.clav + 3] -= a * s;
  p[P.spine + 1] -= 0.45 * a * s;
  p[P.spine + 2] += 0.2 * a * k;
  p[P.head + 1] += 0.3 * a * s;     // the head stays towards the audience
}

/** Weight-shifting side step, used by the group sections. */
function stepTouch(p, t, size) {
  const s = Math.sin(Math.PI * t * 0.5);          // one side per two beats
  const lift = Math.max(0, Math.sin(Math.PI * t)) * 5;
  const lift2 = Math.max(0, -Math.sin(Math.PI * t)) * 5;
  p[P.hip] += size * s;
  p[P.footL] += Math.max(0, s) * size * 0.8;
  p[P.footR] += Math.max(0, -s) * size * 0.8;
  p[P.footL + 1] += lift2;
  p[P.footR + 1] += lift;
}

/* ================================================================== */
/* Moves. t = beats since the move started.                             */

const MOVES = {
  // Lean in, hands together low, look at the shoulder and pop it.
  leanLook(p, t, c) {
    groove(p, t, c, 3.5, 2);
    p[P.hip + 1] -= 5; p[P.hip + 2] -= 7;
    p[P.spine] += 0.42;
    p[P.head] -= 0.18;
    const look = smooth((t - 0.5) * 2);
    p[P.head + 1] += 0.75 * look;
    p[P.head] += 0.22 * look;
    p[P.clav] += 0.38 * pop(t) * c.style.shoulder;
    p[P.clav + 1] += 0.3 * look;
    p[P.spine + 1] -= 0.16 * look;
    for (const s of SIDES) {
      hand(p, s, -0.26, -0.7, 0.66);      // the chest leans, so reach well forward
      aim(p, s, -0.35, -0.8, 0.5, -1, 0, -0.1);
      elbow(p, s, 1, 0.1, -0.4);
    }
    p[P.face + 2] = 0.5;
  },

  // Turned sideways, one arm across, the front shoulder rolls to every beat.
  sideShoulder(p, t, c) {
    groove(p, t, c, 4.2, 3.5);
    p[P.yaw] = -0.82;
    p[P.head + 1] += 0.68;
    p[P.spine + 1] += 0.1;
    const a = TAU * t, r = 0.3 * c.style.shoulder * (0.75 + 0.35 * c.energy);
    p[P.clav] += r * Math.cos(a) + 0.08;
    p[P.clav + 1] += r * Math.sin(a);
    p[P.clav + 2] -= 0.4 * r * Math.cos(a);
    p[P.clav + 3] -= 0.5 * r * Math.sin(a);
    p[P.spine + 2] += 0.07 * Math.cos(a);
    p[P.spine + 1] -= 0.09 * Math.sin(a);

    const d = onBeat(t);
    hand(p, 'L', -0.08, -0.3 - 0.05 * d, 0.74);
    elbow(p, 'L', 1, -0.55, -0.25);
    aim(p, 'L', -0.45, -0.05, 0.9, 0, -1, 0);
    curl(p, 'L', 0.35, 0.5, 0.6, 0.65, 0.7);

    hand(p, 'R', 0.2, -0.89, -0.14 + 0.1 * Math.sin(Math.PI * t));
    elbow(p, 'R', 0.3, 0, -1);
    p[P.face] = 0.55; p[P.face + 1] = 0.2 * pop(t / 2 + 0.25);
  },

  // Thumb thrown over the shoulder, other arm crossing the chest.
  thumbOver(p, t, c) {
    groove(p, t, c, 4.5, 3);
    const d = pop(t);
    hand(p, 'L', 0.36, 0.2 + 0.13 * d, 0.34);
    elbow(p, 'L', 0.7, -1, 0);
    aim(p, 'L', -0.1, 0.95, 0.1, -0.7, 0, -0.7);
    curl(p, 'L', 0, 0.95);
    hand(p, 'R', -0.42, -0.17 - 0.06 * d, 0.58);
    elbow(p, 'R', 0.9, -0.6, 0);
    aim(p, 'R', -1, 0.1, 0.1, 0, -0.35, -0.9);
    curl(p, 'R', 0, 0.9);
    p[P.clav] += 0.3 * d; p[P.clav + 2] += 0.14 * pop(t + 0.5);
    p[P.head + 2] += -0.14 * Math.sin(Math.PI * t);
    p[P.head + 1] += 0.18;
    p[P.face] = 0.9; p[P.face + 1] = 0.25;
  },

  // Loose arms swinging at hip height.
  lowSwing(p, t, c) {
    groove(p, t, c, 5.5, 6);
    const s = Math.sin(Math.PI * t);
    stepTouch(p, t, 6);
    hand(p, 'L', 0.12 + 0.36 * s, -0.84, 0.4);
    hand(p, 'R', 0.12 - 0.36 * s, -0.84, 0.4);
    for (const side of SIDES) {
      aim(p, side, -0.3, -0.85, 0.45, -0.4, -0.3, -0.8);
      elbow(p, side, 0.45, 0.1, -1);
    }
    p[P.spine + 1] += 0.22 * s;
    p[P.head + 1] += -0.18 * s;
    p[P.head] += 0.12 * onBeat(t);
    shimmy(p, t, c, 0.13, 1);
  },

  armsUp(p, t, c) {
    groove(p, t, c, 3, 2);
    const up = smooth(t * 1.8);
    for (const side of SIDES) {
      hand(p, side, 0.4, -0.3 + 1.08 * up, 0.32);
      aim(p, side, 0.2, 1, 0.05, 0, 0, 1);
      elbow(p, side, 1, -0.3, -0.2);
      curl(p, side, 0.1, 0.12);
    }
    p[P.head] -= 0.1; p[P.face] = 0.9;
  },

  // Arms wide, chest forward, fast shoulder shake.
  wingsShimmy(p, t, c) {
    groove(p, t * 2, c, 2.5, 0);
    p[P.hip + 1] -= 3.5; p[P.hip + 2] -= 5;
    p[P.spine] += 0.27;
    p[P.head] -= 0.2;
    const high = c.index % 2 === 0 ? 0.2 : -0.16;   // neighbours alternate, no clashes
    for (const side of SIDES) {
      hand(p, side, 0.7, high + 0.06 * Math.sin(TAU * t), 0.34);
      aim(p, side, 1, 0.08, 0.15, 0, -1, 0.15);
      elbow(p, side, 0, -0.5, -1);
      curl(p, side, 0.15, 0.2, 0.22, 0.28, 0.34);
    }
    shimmy(p, t, c, 0.34, 2);
    p[P.footL] += 6; p[P.footR] += 6;
    p[P.face] = 0.6; p[P.face + 2] = 0.8;
  },

  // One hand framing by the head, the other at the chest.
  clawFrame(p, t, c) {
    groove(p, t, c, 4, 4);
    const w = Math.sin(TAU * t);
    hand(p, 'L', 0.2, 0.22 + 0.04 * w, 0.46);
    aim(p, 'L', -0.2, 1, 0.1, -0.85, 0, 0.5);
    elbow(p, 'L', 0.9, -0.8, 0);
    curl(p, 'L', 0.25, 0.55);
    hand(p, 'R', -0.2, -0.28, 0.55);
    aim(p, 'R', -1, 0.1, 0.1, 0, -1, 0);
    elbow(p, 'R', 0.9, -0.6, -0.1);
    curl(p, 'R', 0.2, 0.35);
    p[P.head + 2] += 0.12 * w * 0.5;
    p[P.head + 1] += 0.1;
    shimmy(p, t, c, 0.16, 1);
    p[P.face] = 0.9;
  },

  // Hands make a heart in front of the chest.
  heart(p, t, c) {
    groove(p, t, c, 3.5, 5);
    const beatPush = 0.05 * onBeat(t);
    for (const side of SIDES) {
      hand(p, side, -0.17, -0.17, 0.66 + beatPush);
      aim(p, side, -0.5, 0.86, 0.05, -0.86, -0.5, 0);   // fingers arch over, thumbs meet below
      elbow(p, side, 1, -0.5, 0);
      curl(p, side, 0, 0.5, 0.55, 0.6, 0.66);
    }
    p[P.head + 2] += 0.14 * Math.sin(Math.PI * t);
    p[P.face] = 1;
  },

  // Both hands slide from the chest down to the belly.
  chestSlide(p, t, c) {
    groove(p, t, c, 5, 3);
    const k = smooth(frac(t / 2) * 1.35);
    for (const side of SIDES) {
      hand(p, side, -0.08, -0.16 - 0.44 * k, 0.45 - 0.03 * k);
      aim(p, side, -0.85, 0.3 - 0.8 * k, 0.1, 0, 0, -1);
      elbow(p, side, 1, -0.2, -0.3);
      curl(p, side, 0, 0.1);
    }
    shimmy(p, t, c, 0.18, 1);
    p[P.spine] += 0.1 * k;
    p[P.head] += 0.1 * k;
  },

  // Counting on the fingers, hands in front.
  fingers(p, t, c) {
    groove(p, t, c, 3.5, 3.5);
    const w = Math.sin(TAU * t * 2) * 0.025;
    for (const side of SIDES) {
      hand(p, side, -0.02, -0.14 + (side === 'L' ? w : -w), 0.57);
      aim(p, side, -0.08, 1, 0.15, 0, 0, 1);
      elbow(p, side, 0.7, -1, 0);
    }
    curl(p, 'L', 0, 0, 0, 0, 0);
    if (frac(t / 2) < 0.5) curl(p, 'R', 0.7, 0, 0, 1, 1);
    else curl(p, 'R', 0, 0, 0, 0, 0);
    p[P.head + 1] += 0.14 * Math.sin(Math.PI * t);
    p[P.face] = 0.7; p[P.face + 1] = 0.35 * onBeat(t);
    shimmy(p, t, c, 0.1, 1);
  },

  // Fists rolling in front, body turned the other way.
  fistRoll(p, t, c) {
    groove(p, t, c, 4.5, 4);
    p[P.yaw] = 0.55;
    p[P.head + 1] -= 0.42;
    const a = TAU * t;
    hand(p, 'L', -0.22, -0.36 + 0.1 * Math.sin(a), 0.55 + 0.1 * Math.cos(a));
    hand(p, 'R', -0.22, -0.36 - 0.1 * Math.sin(a), 0.55 - 0.1 * Math.cos(a));
    for (const side of SIDES) {
      aim(p, side, -0.9, 0.1, 0.35, 0, -0.4, -0.9);
      elbow(p, side, 1, -0.5, -0.1);
      curl(p, side, 0.55, 1);
    }
    shimmy(p, t, c, 0.18, 1);
    p[P.face] = 0.6; p[P.face + 1] = 0.3 * pop(t);
  },

  // Group section: side steps with elbows in and a big shoulder shake.
  stepShimmy(p, t, c) {
    groove(p, t, c, 4.5, 0);
    stepTouch(p, t, 9);
    for (const side of SIDES) {
      hand(p, side, 0.14, -0.4, 0.62);
      aim(p, side, -0.1, 0.12, 1, -1, -0.3, 0);
      elbow(p, side, 0.3, -0.5, -1);
      curl(p, side, 0.4, 0.75);
    }
    const second = Math.floor(t / 4) % 2;
    shimmy(p, t, c, second ? 0.36 : 0.28, second ? 2 : 1);
    p[P.spine] += second ? 0.16 : 0.04;
    p[P.face] = 0.85;
  },

  // A wave travelling along the line.
  wave(p, t, c) {
    groove(p, t, c, 3, 3);
    const k = Math.sin(clamp((t - c.u * 2.2) / 1.6, 0, 1) * Math.PI);
    for (const side of SIDES) {
      hand(p, side, 0.34, -0.5 + 1.36 * k, 0.42 - 0.12 * k);
      aim(p, side, 0.1, -0.2 + 1.2 * k, 1 - k, 0, -1 + k, k);
      elbow(p, side, 1, -0.3, -0.4);
      curl(p, side, 0.1, 0.15);
    }
    p[P.hip + 1] += 1.5 * k;
    p[P.head] -= 0.16 * k;
    shimmy(p, t, c, 0.14 * (1 - k), 2);
    p[P.face] = 0.5 + 0.5 * k;
  },

  // Hands overhead swaying together.
  handsUpSway(p, t, c) {
    groove(p, t, c, 5, 8);
    stepTouch(p, t, 5);
    const s = Math.sin(Math.PI * t);
    hand(p, 'L', 0.22 + 0.3 * s, 0.85, 0.22);
    hand(p, 'R', 0.22 - 0.3 * s, 0.85, 0.22);
    for (const side of SIDES) {
      aim(p, side, 0, 1, 0, 0, 0, 1);
      elbow(p, side, 1, 0, -0.3);
      curl(p, side, 0.1, 0.1);
    }
    p[P.spine + 2] -= 0.14 * s;
    p[P.head + 2] -= 0.08 * s;
    p[P.face] = 1; p[P.face + 1] = 0.25 * onBeat(t);
  },

  // Clap on the beat.
  clap(p, t, c) {
    groove(p, t, c, 5, 5);
    const open = smooth(Math.sin(Math.PI * frac(t)) * 1.5);
    for (const side of SIDES) {
      hand(p, side, -0.27 + 0.32 * open, -0.14, 0.58);
      aim(p, side, -0.15, 0.9, 0.4, -1, 0, 0);
      elbow(p, side, 1, -0.6, 0);
      curl(p, side, 0.1, 0.08);
    }
    shimmy(p, t, c, 0.12, 1);
    p[P.face] = 1;
  },

  idle(p, t) {
    const s = Math.sin(t * 1.3);
    p[P.hip] += 1.2 * Math.sin(t * 0.65);
    p[P.spine] += 0.012 * s;
    p[P.clav] += 0.025 * s; p[P.clav + 2] += 0.025 * s;
    p[P.head + 1] += 0.1 * Math.sin(t * 0.47);
    p[P.face] = 0.5;
  },
};

/* [move, length in beats, mirrored] */
const ROUTINE = [
  // As in the reference clip
  ['leanLook', 2], ['sideShoulder', 8], ['thumbOver', 2], ['lowSwing', 4], ['armsUp', 1], ['wingsShimmy', 3],
  ['clawFrame', 2], ['heart', 2], ['chestSlide', 2], ['fingers', 2], ['fistRoll', 4],
  // Group variations
  ['sideShoulder', 8, true], ['stepShimmy', 8], ['wave', 4], ['handsUpSway', 4], ['wingsShimmy', 4], ['clap', 2], ['heart', 2],
];

export const ROUTINE_BEATS = ROUTINE.reduce((n, r) => n + r[1], 0);

const STARTS = [];
ROUTINE.reduce((at, r, i) => { STARTS[i] = at; return at + r[1]; }, 0);

export function moveNameAt(beat) {
  if (beat < 0) return 'idle';
  const b = beat % ROUTINE_BEATS;
  let i = ROUTINE.length - 1;
  while (STARTS[i] > b) i--;
  return ROUTINE[i][0];
}

const MIRROR_PAIRS = [['handL', 'handR', 3], ['poleL', 'poleR', 3], ['fingL', 'fingR', 3], ['palmL', 'palmR', 3], ['curlL', 'curlR', 5], ['footL', 'footR', 5]];
const MIRROR_NEGATE = [P.hip, P.hipRot + 1, P.hipRot + 2, P.spine + 1, P.spine + 2, P.head + 1, P.head + 2, P.yaw];

function mirror(p) {
  for (let k = 0; k < MIRROR_PAIRS.length; k++) {
    const pair = MIRROR_PAIRS[k], a = P[pair[0]], b = P[pair[1]];
    for (let i = 0; i < pair[2]; i++) { const v = p[a + i]; p[a + i] = p[b + i]; p[b + i] = v; }
  }
  for (let i = 0; i < 2; i++) { const v = p[P.clav + i]; p[P.clav + i] = p[P.clav + 2 + i]; p[P.clav + 2 + i] = v; }
  for (const i of MIRROR_NEGATE) p[i] = -p[i];
}

function evaluate(index, t, c, out) {
  const name = ROUTINE[index][0], mirrored = ROUTINE[index][2];
  neutral(out);
  MOVES[name](out, t, c);
  if (mirrored) mirror(out);
}

const FADE = 0.6;                       // beats of cross-fade between moves
const scratch = new Float32Array(SIZE);

/** Writes the pose for `beat` into `out`. beat < 0 = waiting for the music. */
function sample(beat, c, out, clock) {
  if (beat < 0) { neutral(out); MOVES.idle(out, clock + c.index); return; }
  const b = beat % ROUTINE_BEATS;
  let i = ROUTINE.length - 1;
  while (STARTS[i] > b) i--;
  const t = b - STARTS[i];
  evaluate(i, t, c, out);
  if (t < FADE) {
    const prev = (i + ROUTINE.length - 1) % ROUTINE.length;
    evaluate(prev, ROUTINE[prev][1] + t, c, scratch);
    const k = smooth(t / FADE);
    for (let j = 0; j < SIZE; j++) out[j] = scratch[j] + (out[j] - scratch[j]) * k;
  }
}

/* ================================================================== */
/* Rig: pose channels -> bone rotations                                 */

const V = () => new THREE.Vector3();
const Q = () => new THREE.Quaternion();

const _q = Q(), _q2 = Q(), _q3 = Q(), _chest = Q(), _e = new THREE.Euler(0, 0, 0, 'YXZ');
const _v = V(), _target = V(), _pole = V(), _dir = V(), _elbow = V(), _up = V(), _low = V(), _n = V(), _f = V(), _m = V();
const _bx = V(), _by = V(), _bz = V(), _mat = new THREE.Matrix4();
const X = new THREE.Vector3(1, 0, 0), FORWARD = new THREE.Vector3(0, 0, 1);

/** Orientation whose x axis is `dir` and whose y axis is as close to `ref` as possible. */
function basis(dir, ref, out) {
  _bx.copy(dir).normalize();
  _by.copy(ref).addScaledVector(_bx, -ref.dot(_bx));
  if (_by.lengthSq() < 1e-6) _by.set(0, 1, 0.01).addScaledVector(_bx, -_bx.y);
  _by.normalize();
  _bz.crossVectors(_bx, _by);
  return out.setFromRotationMatrix(_mat.makeBasis(_bx, _by, _bz));
}

class Joint {
  constructor(bone, parent) {
    this.bone = bone;
    this.parent = parent;
    this.restLocal = bone.quaternion.clone();
    this.restPosLocal = bone.position.clone();
    this.restWorld = bone.getWorldQuaternion(Q());
    this.restWorldInv = this.restWorld.clone().invert();
    this.restPos = bone.getWorldPosition(V());
    this.q = this.restLocal.clone();      // current local
    this.p = this.restPosLocal.clone();
    this.wq = this.restWorld.clone();     // current, model space
    this.wp = this.restPos.clone();
  }
  update() {
    const par = this.parent;
    this.wq.copy(par.wq).multiply(this.q);
    this.wp.copy(this.p).multiplyScalar(par.scale ?? 1).applyQuaternion(par.wq).add(par.wp);
    this.scale = par.scale ?? 1;
  }
  /** Rotate about axes of the character as they were in the rest pose. */
  turn(rotation) {
    _q3.copy(this.restWorldInv).multiply(rotation).multiply(this.restWorld);
    this.q.multiply(_q3);
  }
  euler(pitch, yaw, roll) { this.turn(_q2.setFromEuler(_e.set(pitch, yaw, roll))); }
  setWorld(worldQ) {
    this.q.copy(this.parent.wq).invert().multiply(worldQ);
    this.update();
  }
}

export class Rig {
  constructor(model) {
    model.updateMatrixWorld(true);
    const bones = new Map();
    // "Bip01" itself is exported as a plain node, so match by name, not by type.
    model.traverse((o) => { if (o.name.startsWith('Bip01') && !bones.has(o.name)) bones.set(o.name, o); });
    const root = bones.get('Bip01');
    if (!root) throw new Error('Unsupported skeleton: bone "Bip01" not found');

    const holder = {
      wq: root.parent.getWorldQuaternion(Q()),
      wp: root.parent.getWorldPosition(V()),
      scale: root.parent.getWorldScale(V()).x,
    };

    this.list = [];
    const add = (name, parent) => {
      const bone = bones.get('Bip01' + name);
      if (!bone) throw new Error('Missing bone Bip01' + name);
      const j = new Joint(bone, parent);
      this.list.push(j);
      return j;
    };
    this.root = add('', holder);
    this.pelvis = add('_Pelvis', this.root);
    this.spine = add('_Spine', this.pelvis);
    this.spine1 = add('_Spine1', this.spine);
    this.chest = add('_Spine2', this.spine1);
    this.neck = add('_Neck', this.chest);
    this.head = add('_Head', this.neck);

    this.arms = ['L', 'R'].map((s) => {
      const arm = { s, sign: s === 'L' ? 1 : -1, twist: 0 };
      arm.clav = add(`_${s}_Clavicle`, this.neck);
      arm.upper = add(`_${s}_UpperArm`, arm.clav);
      arm.fore = add(`_${s}_Forearm`, arm.upper);
      arm.hand = add(`_${s}_Hand`, arm.fore);
      arm.fingers = [0, 1, 2, 3, 4].map((f) => {
        const a = add(`_${s}_Finger${f}`, arm.hand);
        const b = add(`_${s}_Finger${f}1`, a);
        const c = add(`_${s}_Finger${f}2`, b);
        return [a, b, c];
      });
      const u0 = arm.fore.restPos.clone().sub(arm.upper.restPos);
      const f0 = arm.hand.restPos.clone().sub(arm.fore.restPos);
      arm.l1 = u0.length(); arm.l2 = f0.length();
      const n0 = new THREE.Vector3().crossVectors(u0, f0).normalize();
      arm.upperBind = basis(u0, n0, Q()).invert();
      arm.foreBind = basis(f0, n0, Q()).invert();

      const point = arm.fingers[2][0].restPos.clone().sub(arm.hand.restPos).normalize();
      const across = arm.fingers[1][0].restPos.clone().sub(arm.fingers[4][0].restPos).normalize();
      const palm = new THREE.Vector3().crossVectors(point, across).multiplyScalar(arm.sign).normalize();
      arm.handBind = basis(point, palm, Q()).invert();
      arm.curlAxes = arm.fingers.map((chain, f) => {
        const d = chain[1].restPos.clone().sub(chain[0].restPos).normalize();
        const towards = f === 0 ? palm.clone().multiplyScalar(0.6).addScaledVector(across, -0.8) : palm;
        return new THREE.Vector3().crossVectors(d, towards).normalize();
      });
      return arm;
    });

    this.legs = ['L', 'R'].map((s) => {
      const leg = { s, sign: s === 'L' ? 1 : -1 };
      leg.thigh = add(`_${s}_Thigh`, this.spine);
      leg.calf = add(`_${s}_Calf`, leg.thigh);
      leg.foot = add(`_${s}_Foot`, leg.calf);
      leg.toe = add(`_${s}_Toe0`, leg.foot);
      const t0 = leg.calf.restPos.clone().sub(leg.thigh.restPos);
      const c0 = leg.foot.restPos.clone().sub(leg.calf.restPos);
      leg.l1 = t0.length(); leg.l2 = c0.length();
      leg.thighBind = basis(t0, new THREE.Vector3().crossVectors(FORWARD, t0).normalize(), Q()).invert();
      leg.calfBind = basis(c0, new THREE.Vector3().crossVectors(FORWARD, c0).normalize(), Q()).invert();
      return leg;
    });

    this.pelvisParentInv = this.root.restWorld.clone().invert();
    this.headTopOffset = new THREE.Vector3(0, 0.2, 0);
  }

  /** Two bone IK. Writes world rotations of `a` and `b` so that b's tip reaches target. */
  _solve(a, b, tip, l1, l2, target, pole, aBind, bBind) {
    _dir.subVectors(target, a.wp);
    const dist = clamp(_dir.length(), Math.abs(l1 - l2) + 0.5, (l1 + l2) * 0.998);
    _dir.normalize();
    pole.addScaledVector(_dir, -pole.dot(_dir)).normalize();
    const cos = clamp((l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist), -1, 1);
    _elbow.copy(_dir).multiplyScalar(l1 * cos).addScaledVector(pole, l1 * Math.sqrt(1 - cos * cos));
    _up.copy(_elbow).normalize();
    _low.copy(_dir).multiplyScalar(dist).sub(_elbow).normalize();
    _n.crossVectors(pole, _up).normalize();
    basis(_up, _n, _q).multiply(aBind).multiply(a.restWorld);
    a.setWorld(_q);
    basis(_low, _n, _q).multiply(bBind).multiply(b.restWorld);
    b.setWorld(_q);
    tip.update();
  }

  apply(p) {
    const list = this.list;
    for (let i = 0; i < list.length; i++) { list[i].q.copy(list[i].restLocal); list[i].p.copy(list[i].restPosLocal); }

    // Pelvis translation is given in character space.
    _v.set(p[P.hip], p[P.hip + 1], p[P.hip + 2]).applyQuaternion(this.pelvisParentInv);
    this.pelvis.p.add(_v);
    this.pelvis.euler(p[P.hipRot], p[P.hipRot + 1], p[P.hipRot + 2]);

    const sp = p[P.spine], sy = p[P.spine + 1], sr = p[P.spine + 2];
    this.spine1.euler(sp * 0.55, sy * 0.45, sr * 0.55);
    this.chest.euler(sp * 0.45, sy * 0.55, sr * 0.45);
    const hp = p[P.head], hy = p[P.head + 1], hr = p[P.head + 2];
    this.neck.euler(hp * 0.2, hy * 0.2, hr * 0.2);
    this.head.euler(hp * 0.8, hy * 0.8, hr * 0.8);

    for (let i = 0; i < 2; i++) {
      const arm = this.arms[i];
      const up = p[P.clav + i * 2], fwd = p[P.clav + i * 2 + 1];
      // The collarbones hang from the neck: undo the neck turn, then shrug / roll.
      arm.clav.euler(-hp * 0.2, -hy * 0.2, -hr * 0.2);
      arm.clav.euler(0, -arm.sign * fwd, arm.sign * up);
    }

    for (let i = 0; i < list.length; i++) list[i].update();

    _chest.copy(this.chest.wq).multiply(this.chest.restWorldInv);
    for (let i = 0; i < 2; i++) this._arm(this.arms[i], p);
    for (let i = 0; i < 2; i++) this._leg(this.legs[i], p);

    for (let i = 0; i < list.length; i++) list[i].bone.quaternion.copy(list[i].q);
    this.pelvis.bone.position.copy(this.pelvis.p);
  }

  _arm(arm, p) {
    const s = arm.sign, { hand: h, pole: o, fing: f, palm: m, curl: curls } = AT[arm.s];
    const reach = arm.l1 + arm.l2;
    _target.set(s * p[h], p[h + 1], p[h + 2]).applyQuaternion(_chest).multiplyScalar(reach).add(arm.upper.wp);
    _pole.set(s * p[o], p[o + 1], p[o + 2]).applyQuaternion(_chest);
    this._solve(arm.upper, arm.fore, arm.hand, arm.l1, arm.l2, _target, _pole, arm.upperBind, arm.foreBind);

    // Hand orientation; share the twist with the forearm so the wrist stays natural.
    _f.set(s * p[f], p[f + 1], p[f + 2]).applyQuaternion(_chest);
    _m.set(s * p[m], p[m + 1], p[m + 2]).applyQuaternion(_chest);
    basis(_f, _m, _q).multiply(arm.handBind).multiply(arm.hand.restWorld);   // wanted
    _q2.copy(arm.fore.wq).multiply(arm.hand.restLocal);                      // relaxed
    _q3.copy(_q2).invert().premultiply(_q);                                  // delta = wanted * relaxed^-1
    const along = _q3.x * _low.x + _q3.y * _low.y + _q3.z * _low.z;
    let twist = 2 * Math.atan2(along, _q3.w);
    if (twist - arm.twist > Math.PI) twist -= TAU;
    else if (arm.twist - twist > Math.PI) twist += TAU;
    if (Math.abs(twist) > 4) twist -= Math.sign(twist) * TAU;
    arm.twist = twist;
    const t = clamp(twist, -2.7, 2.7);
    // swing = delta * twist^-1
    _v.copy(_low);
    const swing = _q.setFromAxisAngle(_v, -twist).premultiply(_q3);
    const angle = 2 * Math.acos(clamp(Math.abs(swing.w), 0, 1));
    if (swing.w < 0) swing.set(-swing.x, -swing.y, -swing.z, -swing.w);
    if (angle > 1.15) swing.slerp(_q3.identity(), 1 - 1.15 / angle);
    _q3.setFromAxisAngle(_v, t * 0.62).multiply(arm.fore.wq);
    arm.fore.setWorld(_q3);
    arm.hand.update();
    _q3.setFromAxisAngle(_v, t).multiply(_q2).premultiply(swing);
    arm.hand.setWorld(_q3);

    for (let finger = 0; finger < 5; finger++) {
      const amount = p[curls + finger], chain = arm.fingers[finger];
      for (let k = 0; k < 3; k++) {
        const bend = amount * (finger === 0 ? 0.55 : k === 1 ? 1.55 : 1.15);
        chain[k].turn(_q2.setFromAxisAngle(arm.curlAxes[finger], bend));
      }
    }
  }

  _leg(leg, p) {
    const s = leg.sign, at = AT[leg.s].foot;
    const turnOut = p[at + 3], heel = p[at + 4];
    _target.copy(leg.foot.restPos);
    _target.x += s * p[at];
    _target.y += p[at + 1] + heel * 11;
    _target.z += p[at + 2];
    _pole.set(s * (0.08 + Math.sin(turnOut)), 0, 1);
    this._solve(leg.thigh, leg.calf, leg.foot, leg.l1, leg.l2, _target, _pole, leg.thighBind, leg.calfBind);
    _q.setFromEuler(_e.set(heel, s * turnOut, 0)).multiply(leg.foot.restWorld);
    leg.foot.setWorld(_q);
    leg.toe.turn(_q2.setFromAxisAngle(X, -heel));
  }
}

/* ================================================================== */
/* One dancer                                                           */

function seeded(n) {
  let s = (n + 1) * 7919;
  return () => ((s = (s * 48271) % 2147483647) / 2147483647);
}

export class Dancer {
  constructor(member, model, index, count) {
    this.member = member;
    this.model = model;
    this.rig = new Rig(model);

    const random = seeded(index);
    const female = member.gender === 'female';
    this.c = {
      index,
      u: index / Math.max(1, count - 1),
      energy: 1,
      style: {
        amp: 0.9 + random() * 0.22,
        hips: (female ? 1.3 : 0.85) * (0.9 + random() * 0.2),
        shoulder: (female ? 0.95 : 1.12) * (0.9 + random() * 0.2),
        tilt: (random() - 0.5) * 0.12,
        lag: (random() - 0.5) * 0.05,        // beats: tiny, human differences
        blink: 2.2 + random() * 2.5,
        phase: random() * 5,
      },
    };

    // Normalise height (models are authored in centimetres).
    const box = new THREE.Box3().setFromObject(model);
    const scale = member.height / (box.max.y - box.min.y);
    model.scale.multiplyScalar(scale);
    model.position.y = -box.min.y * scale;
    this.group = new THREE.Group();
    this.group.name = member.id;
    this.group.add(model);

    this.morphs = [];
    model.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true;
      o.frustumCulled = false;       // skinned bounds do not follow the pose
      const dict = o.morphTargetDictionary;
      if (!dict) return;
      const find = (suffix) => { const k = Object.keys(dict).find((n) => n.endsWith(suffix)); return k === undefined ? -1 : dict[k]; };
      this.morphs.push({
        w: o.morphTargetInfluences,
        blinkL: find('EyeBlinkLeft'), blinkR: find('EyeBlinkRight'),
        smileL: find('MouthSmileLeft'), smileR: find('MouthSmileRight'),
        jaw: find('JawOpen'), brow: find('BrowInnerUp'),
      });
    });

    this.pose = new Float32Array(SIZE);
    this._target = new Float32Array(SIZE);
    this._from = new Float32Array(SIZE);
    this._fade = 1;
    this._lastBeat = -1;
    neutral(this.pose);
    this.rig.apply(this.pose);
  }

  /**
   * @param beat   musical beat (fractional), or -1 while waiting
   * @param clock  seconds, for idle motion and blinking
   * @param pulse  0..1 live bass accent from the audio analyser
   * @param width  0..1 how much sideways room there is on stage
   */
  update(beat, dt, clock, pulse, width) {
    const c = this.c, style = c.style;
    c.energy += (0.85 + 0.45 * pulse - c.energy) * Math.min(1, dt * 18);

    const b = beat < 0 ? -1 : Math.max(0, beat + style.lag);
    // Seek / restart / loop point: blend from the old pose instead of jumping.
    if ((b < 0) !== (this._lastBeat < 0) || (b >= 0 && (b < this._lastBeat - 0.05 || b - this._lastBeat > 0.9))) {
      this._from.set(this.pose);
      this._fade = 0;
    }
    this._lastBeat = b;

    const target = this._target;
    sample(b, c, target, clock);

    // On narrow screens the line is tighter: keep elbows and steps closer.
    if (width < 1) {
      const tuck = 0.45 + 0.55 * width;
      if (target[P.handL] > 0) target[P.handL] *= tuck;
      if (target[P.handR] > 0) target[P.handR] *= tuck;
      target[P.hip] *= width; target[P.footL] *= width; target[P.footR] *= width;
    }

    if (this._fade < 1) {
      this._fade = Math.min(1, this._fade + dt / 0.35);
      const k = smooth(this._fade);
      for (let i = 0; i < SIZE; i++) this.pose[i] = this._from[i] + (target[i] - this._from[i]) * k;
    } else {
      this.pose.set(target);
    }

    this.rig.apply(this.pose);
    this.group.rotation.y = this.pose[P.yaw];
    this._face(clock);
  }

  _face(clock) {
    const st = this.c.style;
    const cycle = (clock + st.phase) % st.blink;
    const blink = cycle < 0.16 ? Math.sin((cycle / 0.16) * Math.PI) : 0;
    const smile = this.pose[P.face] * 0.62, jaw = this.pose[P.face + 1] * 0.45, brow = this.pose[P.face + 2] * 0.5;
    for (let i = 0; i < this.morphs.length; i++) {
      const m = this.morphs[i];
      if (m.blinkL >= 0) m.w[m.blinkL] = blink;
      if (m.blinkR >= 0) m.w[m.blinkR] = blink;
      if (m.smileL >= 0) m.w[m.smileL] = smile;
      if (m.smileR >= 0) m.w[m.smileR] = smile;
      if (m.jaw >= 0) m.w[m.jaw] = jaw;
      if (m.brow >= 0) m.w[m.brow] = brow;
    }
  }

  /** World position just above the head (anchor of the name tag). */
  headAnchor(out) {
    this.model.updateMatrix();
    this.group.updateMatrix();
    out.copy(this.rig.head.wp).applyMatrix4(this.model.matrix);
    out.y += 0.24;
    return out.applyMatrix4(this.group.matrix);
  }
}
