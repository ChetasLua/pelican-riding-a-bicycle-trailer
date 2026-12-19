# Shot lanes — how to write shots

Read `docs/CONTRACT.md`, `docs/STORY.md`, `src/timeline.js` (your shots, their exact start/duration/world,
and the global CARDS) first. The score is 120 BPM: one beat = 0.5 s. Big hits land on shot starts.

## A shot module
Your lane file `src/shots/<lane>.js` exports one object per shot id:
```js
export const A05 = {
  events: [ { t: 0.42, type: 'clunk', gain: 0.8, pan: -0.2 } ],   // sound, shot-local seconds
  build(k, shot) {                     // called once; k = toolbox below; shot = {id,start,dur,world}
    const { THREE, kit } = k
    const scene = new THREE.Scene()
    const set = k.sets.buildSet(shot.world, scene, {})          // ground + dressing for the world
    kit.worldLights(k.stage, scene, shot.world, { focus: [0, 0, 0], shadowSize: 5 })
    const pel = k.pelican.createPelican({ variant: 'hero', seed: 1 }); scene.add(pel.object)
    const bike = k.bike.createBike({ kind: 'kid' }); scene.add(bike.object)
    return {
      scene,
      reset() { /* restore EVERYTHING to t=0 state (springs, sims, particles) */ },
      update(t, dt) { /* called at fixed dt = 1/240 from t=0 upward; advance sims, pose rigs */ },
      camera(t, cam) { kit.aim(cam, [x,y,z], [tx,ty,tz], fovDeg); kit.handheld(cam, t) },
      post(t) { return { exposure: 1, flash: 0, shake: [0, 0], fade: 0, glitch: 0, sat: 1, lift:[0,0,0], gain:[1,1,1] } },
      overlay(t, o) { /* optional 2D drawing: o.prompt(text, chars, t, opts), o.skyPrompt(text, k, opts), o.hud(text) */ },
      dispose() {},
    }
  },
}
```
The director replays `update` from 0 whenever the film seeks backwards (after calling `reset()`), so
everything must be a deterministic function of the update sequence. No Math.random, no Date.

## The toolbox `k`
- `k.THREE`, `k.stage` (Stage: `stage.envFor(world)`), `k.STEP` (1/240)
- `k.kit` — `aim, handheld, shake, Spring, worldLights, lerp, clamp, smooth, smoother, easeIn, easeOut, range, noise1, hash, v3, TAU`
- `k.pelican.createPelican`, `k.bike.createBike` — read the comment block at the top of `src/rig/pelican.js`
  and `src/rig/bike.js` for the API as actually built (it may differ slightly from the spec).
- `k.sets.buildSet(world, scene, opts)` → `{ root, heightAt(x,z), normalAt(x,z,out), update(t), camHint }`.
  Read `src/sets/index.js` and the world's file for its riding direction and good camera spots. Call
  `set.update(t)` from your `update`.
- `k.rigid`, `k.bikesim`, `k.verlet`, `k.particles`, `k.prng` — the physics kit (read the files' headers).
  Use them: crashes are rigid-body sims, rides are bikesim, chains/tassels/bandage tails are verlet, sand,
  sparks, feathers, snow, lava, shards and fish are particles.
- `k.overlay` — the 2D overlay (cards are drawn globally from the timeline; do not draw them yourself).

## Film language (Marvel trailer)
- Every shot must be readable in under a second: one clear action, staged for the lens, silhouette first.
- Lenses: fov 18–28 for telephoto hero shots, 35–45 for action, 55–70 for wides. Low angles for power.
- Motion: always something moving in frame (wind in feathers, dust, sparks, clouds, the world's own life).
  Handheld drift on everything (`kit.handheld`), `kit.shake` on impacts.
- Speed ramps: remap time inside a shot for slow-motion beats (e.g. play 0–0.4 s at 0.25x) — the update
  still receives real dt; scale it yourself.
- Cuts land on beats. Match action across cuts (exit frame left → enter from right).
- Light: motivated by the world's sun (`worldLights` uses it). Rim light the pelican against the sky when
  silhouetted. Keep the pelican's face readable in close-ups.
- Physics must be visible and right: weight, contact shadows, wheels on the ground (`set.heightAt`),
  bikes that fall around their contact point, things that bounce and settle.
- Feelings must read on the pelican's face and body (emotion weights, brows, lids, pouch, posture).

## Sound event types
type, enter, whoosh(dur), swoosh, thud, sand, clunk, crash, snap, boing, flop, growl(dur), scream(dur),
impact, braam(dur), riser(dur), chain, spark(dur), lava(dur), thunder, glitch(dur), shatter, wind(dur),
bell, chirp(n), horn(dur), tick, heart, gulp, sigh(dur), hit, zap, train(dur). Place them on the frame the
picture event happens (same constants as the animation). The score already has the big trailer hits on
16/24/32/40/86/94/102 s; add effects for on-screen actions, not extra drums.

## QA (light: this Mac is shared)
- `node tools/snap.mjs "index.html?lab&t=21.3&w=960" out.jpg 960 540` — one film frame (paused player).
- `node tools/snap.mjs "lab/strip.html?t=21&n=6&dt=0.1&cols=3&w=640" out.jpg 1920 764` — 6 consecutive
  moments of the real film; judge MOTION on strips, not single stills.
- Screenshots go to `/private/tmp/claude-501/s/791860518616/scratchpad/`. READ every image you take.
- Never render video on this Mac.

## v2 — the real landscape is the ground, and the world must answer the characters
x10n's verdict on v1: "why it look shit … interaction with environment … environment is not looking good … you are
not using your creativity". Our set floors were covering silverscreen's gorgeous terrain, and nothing marked the ground.

**Real terrain.** In `ember`, `caldera`, `rift`, `crossing` and `basilica`, `k.sets.buildSet()` now returns the
silverscreen landscape itself as the floor: `set.heightAt / normalAt` are evaluated on the GPU from the film's own
height function (dunes(), ground(), land()), and an invisible proxy surface catches shadows. The terrain is NOT flat:
re-block every shot there — wheels, feet, cameras and props must all use `set.heightAt(x, z)`; keep cameras above the
terrain (check `heightAt` under the camera + margin); frame the real landscape (dunes, mesas, lava rivers, ice cliffs,
canyon). World +Z is the hero direction. Other worlds keep their built sets.

**Interaction API** (terrain worlds: `set.ground`; it is in world coordinates — convert if your content lives in a
rotated group):
- `set.ground.track(x, z, yaw, width, depth)` — call every update step a tyre touches: real tyre tracks.
- `set.ground.foot(x, z, yaw, size, depth)` — webbed footprint (three toe gouges + pad).
- `set.ground.stamp(x, z, r, depth, rz, yaw)` — craters, body imprints (a faceplant, a pelican lying in snow),
  skid marks, scorch.
- `set.reset()` clears the marks: call it from your shot's `reset()`. `set.update(t)` uploads them.
In set worlds (switchback, viaduct, nightfall, citadel, frost, observatory, towers) build the equivalent yourself
(decal strips, dust, displaced props).

**Interaction checklist — every shot needs at least two that read on screen:**
- marks: tracks, footprints, craters, drag lines, glowing lava tracks that cool to black, a body-shaped snow imprint
- spray: sand/dust/snow/ash/chaff kicked by wheels and feet, coloured like the ground under them, lit by the sun,
  thick enough to read (not faint sprites)
- displacement: pebbles/fish/debris knocked and rolling, wheat parting and springing back, snow falling off feathers
- light: lava glow and lightning lighting the characters, rim light from the backdrop sun, shadows on the terrain
- air: wind ruffling feathers and crest, blowing sand ribbons across the ground, breath vapour in snow, heat shimmer
- weight: landings compress tyres and legs, dust bursts on impacts, camera shake sized to the impact

**Creativity:** add 2–3 moments per act that only this world could give (riding down a dune face with a sand slide,
skidding on lava crust, PEL's snow imprint left behind as he stands, a fish skipping across sand leaving marks…).
Make the camera find the most beautiful angle of the real landscape for every shot.
