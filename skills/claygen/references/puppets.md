# Poses and clips: stop-motion time

A clay puppet moves the way an animator moves one: a few strong poses, held, with the boil
keeping it alive in between. claygen samples every clip at its frame rate (12 is "on twos") and
writes the frames as STEP keys, so the GLB plays as stop motion in any engine, with no smoothing.

## Poses

`build()` returns `poses`: each is a set of offsets from the rest pose, by part name.

```js
poses: {
  crouch:  { body: { squash: 0.8 }, head: { turn: [0.15, 0, 0] } },
  up:      { body: { move: [0, 0.25, 0], squash: 1.12 } },
  waveUp:  { armL: { turn: [0, 0, 2.2] }, head: { turn: [0, 0, -0.12] } },
}
```

- `turn: [x, y, z]` radians, added to the part's rest turn, about its pivot. Which way each one
  goes, and in what order: "Which way turns go" in modelling.md (+x swings a hanging leg back).
- `move: [x, y, z]` in its parent's space.
- `squash: s` keeps volume: below 1 squashes wide, above 1 stretches thin, about the part's pivot
  (so give a body its pivot at the feet). It squashes the part's own clay only; its children move
  with it but are never stretched.
- Squashing a body moves its children's pivots down with it. When the legs are children of the
  body, give them the same squash (`legL: { squash: s }, legR: { squash: s }`), or the feet sink
  through the floor.

## Bending

A part made with `part.bend({ bones: 3 })` curves instead of turning stiffly at one joint:

```js
poses: {
  swish: { tail: { bend: [0, 0.9, 0] } },                      // spread along the chain: a curve
  reach: { armL: { bend: [[0, 0, 0.2], [0, 0, 1.1], [0, 0, 0]] } },  // one turn per bone: an elbow
}
```

- `bend: [x, y, z]` is spread evenly along the chain, so a tail sways as one smooth curve.
- `bend: [[x, y, z], ...]` turns each bone by its own amount, from the pivot out: bend the middle bone
  for an elbow or a knee.
- A bend adds to the part's own `turn`, and blends between keys like everything else, on twos.
- A bending part can't squash; squash its parent instead.

## Clips

```js
clips: {
  idle: { loop: true, keys: [[0, 'rest'], [12, 'breathe'], [24, 'rest']] },
  hop:  { loop: true, keys: [[0, 'rest'], [3, 'crouch'], [7, 'up', 'out'], [10, 'crouch'], [12, 'rest']] },
  wave: { loop: true, keys: [[0, 'rest'], [6, 'waveUp'], [10, 'waveSide'], [14, 'waveUp'], [18, 'waveSide'], [24, 'rest']] },
  die:  { loop: false, keys: [[0, 'rest'], [4, 'hit'], [10, 'down', 'step'], [16, 'down']] },
}
```

- A key is `[frame, pose, ease]`. Frames are at the clip's `fps` (default 12). Between keys the
  pose eases (`inOut` by default; also `out`, `back` for an overshoot, `linear`, or `step` to hold
  and then snap). `'rest'` is the rest pose.
- **Loops** end on the same pose they start with, at the frame the loop takes (24 frames at 12 fps is
  2 seconds). The repeated last frame isn't written, so a loop plays without a hitch. claygen warns if
  a loop ends on a different pose.
- Name clips the way games expect: `idle`, `walk`, `run`, `jump`, `hop`, `attack`, `hit`, `die`,
  `wave`. Clips play in place: the game moves the character.

## Moving like stop motion

- **Anticipation:** before a move, go the other way: a crouch before a hop, a lean back before a throw.
- **Squash and stretch:** squash on landing (0.75 to 0.85), stretch in the air (1.1 to 1.2).
- **Overshoot and settle:** use `back` easing into a pose, then a key that settles.
- **Holds:** after a strong pose, hold it 3 to 6 frames (two keys with the same pose).
- **Arcs:** jumps and swings go up and come down; give the top its own key.

## A walk on twos

`walkCycle` works out a walk or a run from the legs as you sculpted them, so call it after their pieces:

```js
const walk = walkCycle({ legs: ['legL', 'legR'], arms: ['armL', 'armR'], planted: true });
const run = walkCycle({ legs: ['legL', 'legR'], arms: ['armL', 'armR'], run: true, frames: 8 });
return { poses: { ...walk.poses, ...run.poses, crouch: ... }, clips: { walk: walk.clip, run: run.clip } };
```

With `planted: true` (`run: true` has it too) the foot on the floor stays where it's put: the body dips as
the feet land, a foot rolls from heel to toe, and the other foot is lifted past. The clip records its
**`stride`**, how far the ground goes by in one cycle, in the model's own size (its `height`'s units). A game that moves the
character that far per cycle sees no sliding feet: see "Sprites for 2D games" in runtime.md.

| Option | Default | What it does |
|---|---|---|
| `legs`, `arms`, `body` | `['legL', 'legR']`, `['armL', 'armR']`, `'body'` | the parts' names, left first; `arms: []` for none |
| `swing` | 0.45 (run: 0.7) | how far a leg swings each way, in radians: the length of the step |
| `name` | `'walk'` or `'run'` | what its poses' names start with: give a second walk (a sneak, a limp) its own, or its poses replace the first one's |
| `frames` | 12 | frames in a cycle: 8 keeps a sprite strip narrow, and is the fewest for a run |
| `armSwing` | 0.8 | how far the arms swing, to the legs' 1 |
| `planted` | false | keep the feet where they're put, and record the stride |
| `run` | false | each foot is down for a third of the cycle, with both in the air between |
| `leap` | 0.05 | how high a run leaps between steps |
| `lift` | 0.035 | how high a foot is lifted on its way forward |
| `feet` | none | `['footL', 'footR']`: feet that are their own parts, kept level as the legs swing |
| `front` | none | an animal on four: its front legs (`legs` are the back ones), each stepping with the back leg across from it, a trot |

- Legs need their own parts with pivots at the hips. A body sculpted in one piece with its legs can still
  hop, wave, nod and breathe.
- **Feet as their own parts.** A foot sculpted into its leg piece turns with it and rolls from heel to toe. For
  soles that stay flat, give each foot its own part, a child of its leg with its pivot at the ankle, and name
  them in `feet`. Big feet need it: sculpted into the leg, they lift the body onto its toes and drop it.
- Long thin legs bob the whole body at a run. If it's too much, lower `swing` (0.5).
- `walk.poses` has one pose a frame, `walk-0` on (`run-0` for a run). To add to a walk (a nodding head, a
  swishing tail), add to each: `walk.poses['walk-' + f].head = { turn: [0.05 * Math.sin(f / 12 * 4 * Math.PI), 0, 0] }`.
  Add to the body's pose rather than replacing it (its `move` is the dip), and keep to the head, arms and
  tail: a turn or a squash on the body or a leg moves the feet off the floor. To lean into a run, hang the
  legs from the root instead of the body, and give each pose's body a `turn` beside its `move`.
- At a run's speed a walk's short steps flicker past. Make a run for it: with the same legs its stride is
  about twice the walk's.
- Without `planted`, it's a simpler walk of three poses (`walk-a`, `walk-pass`, `walk-b`) in which the body
  only lifts, by `bob` (0.03), as the feet pass. Fine in 3D at a small size; the feet slide a little, so it
  has no stride.

## Checking clips

The preview sheet shows four frames of each clip, and the same four small from the side, on a floor line,
as a side-scroller would show them. Look at both: arms raised sideways turn into a bar across the body from
the side, and raised arms can hide the face. Check that each part turns about the right
pivot (an arm from its shoulder, not its middle), that nothing pulls apart at a joint, and that a
loop's last frame is one small step from its first. `render --loop --clip <name>` makes an animated
WebP to watch the whole thing.
