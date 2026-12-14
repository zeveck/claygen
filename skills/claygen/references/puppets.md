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

`walkCycle({ legs: ['legL', 'legR'], arms: ['armL', 'armR'], body: 'body', swing: 0.45, bob: 0.03 })`
returns `{ poses, clip }` for a 12-frame walk (contact, passing, contact, passing). Spread its poses
into yours and use its clip:

```js
const walk = walkCycle({ legs: ['legL', 'legR'], arms: ['armL', 'armR'] });
return { poses: { ...walk.poses, crouch: ... }, clips: { walk: walk.clip, ... } };
```

Legs need their own parts with pivots at the hips for this; a body sculpted in one piece with its
legs can still hop, wave, nod and breathe.

**Feet as their own parts.** A foot sculpted into its leg piece turns with the leg, so as the leg
swings it rolls from heel to toe and the point touching the floor slides. For a walk that has to
keep its feet planted (a 2D game's sprites stepped by distance), give each foot its own part, a
child of its leg with its pivot at the ankle, and turn it back against the leg's swing in each pose,
so the sole stays flat. With `walkCycle`'s default legs and swing (0.45), and parts named `footL` and
`footR` (a pose naming a part the model doesn't have only gets a warning, and does nothing):

```js
for (const [name, s] of [['walk-a', 1], ['walk-b', -1]]) {
  Object.assign(walk.poses[name], { footL: { turn: [-s * 0.45, 0, 0] }, footR: { turn: [s * 0.45, 0, 0] } });
}
```

## Checking clips

The preview sheet shows four frames of each clip. Check that each part turns about the right
pivot (an arm from its shoulder, not its middle), that nothing pulls apart at a joint, and that a
loop's last frame is one small step from its first. `render --loop --clip <name>` makes an animated
WebP to watch the whole thing.
