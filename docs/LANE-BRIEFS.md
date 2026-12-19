# Lane briefs (shot-by-shot). Times are shot-local seconds. Global film time in brackets.

## Lane A — cold open + Act I, world `ember` (src/shots/a.js)
Tone: comedy of failure that turns into real frustration and anger. The bike is WRONG: square wheels
(`wheelRoundness 0`), no chain (`chainLinks 0`), pedals floating (`pedalAttach 0`). Version HUD in A08–A11.
- A02 [8–12] Wide, low sun, dunes. High in the sky a sheet of paper flutters down, rocking like a falling
  leaf (verlet cloth or a damped rocking motion). On it, a crude flat drawing: blob pelican + bike as two
  circles and a triangle (draw it on a canvas texture: wobbly black outlines, flat white/orange fills — the
  2024 SVG look). Camera slowly booms down with it. Wind whoosh.
- A03 [12–16] Closer, low angle: the paper glides toward the sand, almost lands, lifts on a gust, settles
  to the ground at ~3.6 s. Tension builds with the music.
- A04 [16–20] SLAP at 0.0 exactly (the 16 s hit): sand bursts, the drawing INFLATES into 3D — the pelican
  scales up out of the paper (thin → full depth with an overshoot, feathers springing out), the bike
  `flat 1→0`. PEL sits on the sand, blinks twice, looks at the bike. Sand settles. (Card OCTOBER 2024 plays.)
- A05 [20–22] Medium CU: PEL looks at the bike (square wheels, pedals floating), slow head tilt, then
  looks straight into the lens. Deadpan. (Card ONE PROMPT.)
- A06 [22–24] He climbs on and pushes off: the square wheel clunks over three corners on the beats
  (0.5, 1.0, 1.5 s), the bike tips slowly sideways, he falls with it; sand puff.
- A07 [24–26] BRAAM at 0.0: wide low angle from the sand past PEL's head: the PROMPT appears across the
  sky in giant letters (`overlay.skyPrompt(PROMPT, k)`), slamming in. Camera shake. PEL stares up.
- A08 [26–27] He pedals furiously; the floating pedals spin in mid-air, attached to nothing; the bike
  rolls away without him. HUD "v0.2".
- A09 [27–28] Slow-mo faceplant into the sand (time ramp 0.3x), sand spray (particles 'sand'). HUD "v0.3".
- A10 [28–29] A square wheel rolls away on its own past the lens, clunking, wobbles and falls flat. "v0.4"
- A11 [29–30] He kicks the wheel and hops on one foot holding the other (pain). "v0.5"
- A12 [30–32] Hunger: stomach growl (pouch twitches), a glowing gold fish drops from the sky and lands
  in front of him; he lunges with bill wide open; the fish flops away and he eats sand.
- A13 [32–35] HIT at 0.0: ANGER. He throws his head back and screams at the sky, pouch stretched wide,
  wings half out, silhouette against the low sun (camera low, telephoto). A ring shockwave of sand rolls
  out from him. Camera shake. Slow push.
- A14 [35–37] Night (grade the post: exposure ~0.35, cool lift/gain, sat 0.7) — he pushes the bike up a
  dune, a bandage on his wing (`setBandage`), exhausted, footprints behind.
- A15 [37–39] Macro shots of the fix: square wheels morph round (`wheelRoundness 0→1`), the chain
  assembles link by link (`chainLinks 0→1`), pedals click on (`pedalAttach 0→1`) — clunk/chain sounds.
- A16 [39–40] Dawn grade back. He rolls a few metres, wobbling (bikesim skill 0.3)... and starts to tip
  as the shot cuts at 1.0 to black (A17 hit at 40 s).

## Lane B — Act II, learning, love, desire (src/shots/b.js)
Tone: warmth and wonder; this is the hero's spring. Bike now correct. NANO appears.
- B01 [44–50] `frost` summit at dawn. PEL stands on the ledge beside his bike, bandaged wing. A flock of
  birds sweeps past (boids, 20–40 birds, real wingbeats) below and around the peak. He spreads his wings
  (desire), tries a flap — the bandaged wing can't. He looks down at the bike. (Card HE COULD NOT FLY at
  3.4 s local.)
- B02 [50–54] `switchback` road: he kicks off downhill; tracking shot alongside; feathers and crest in
  the wind; first smooth ride (bikesim skill 1). Joy grows.
- B03 [54–58] Faster: low front tracking shot, his eyes bright, bill open in a grin, pouch flapping,
  leaning into the curve with the guard rail rushing by. (Card SO HE LEARNED TO RIDE.)
- B04 [58–62] Behind him on the road, NANO on her tricycle wobbling (chick variant, trike kind). She tips;
  PEL brakes, swings round and catches the trike with his wing just before it falls; chirps.
- B05 [62–66] PEL gives NANO his only fish. She gulps it. His stomach growls; he smiles anyway.
  (Card AND TAUGHT THE NEXT ONE.)
- B06 [66–72] `observatory` cliff at dusk, domes behind: PEL sits on the bike at the edge, NANO asleep in
  his pouch (attach to `socket('pouch')`), stars appearing, slow push in. Quiet.
- B07 [72–77] `viaduct`: forest dirt road under the steel viaduct; PEL rides fast with NANO in the front
  basket; the train crosses above (look up toward it); steam; light through pines; the peak of the music.
- B08 [77–81] Low hero shot: he rings the bell (love motif), NANO cheers, they race the train's shadow;
  at 3.6 s a white flare washes the frame; at 4.0 hard cut to black.

## Lane C — OVERFIT: greed, cheating, suffering (src/shots/c.js)
Tone: menace, seduction, loss. OVERFIT = `createPelican({variant:'overfit'})` on `createBike({kind:'gold'})`.
- C01 [81–86] `nightfall` rooftop at night. Starts black, fades up on the city from the roof edge. A gold
  streak falls across the sky like a meteor (2.5–4.8 s), getting closer. At 5.0 the cut (C02 hit).
- C02 [86–90] HIT at 0.0: OVERFIT lands on the roof on his gold bike — concrete cracks, sparks shower,
  dust ring. Slow rise from his wheels to his face; amber eyes open with gold line glitches. (Card SOME
  MODELS LEARN at 2.0.)
- C03 [90–94] Flawless trick ride along the parapet edge: wheelie, bunny hop over an AC unit, no-hander,
  perfect landing. Smug. (Card SOME MODELS MEMORIZE.)
- C04 [94–102] `basilica`: OVERFIT walks between giant shelves; pulls a glowing scroll from the dust at
  0.0 (the 94 hit); unrolls it: a perfect gold line drawing of a pelican riding a bicycle (the leaked
  answer; draw it as glowing line geometry); he swallows it whole; his pouch and eyes flare; glitch.
- C05 [102–106] Rooftop: OVERFIT lounges on a mountain of glowing fish (200 rigid fish, `particles
  fish` / rigid), gorging. PEL arrives on his bike with NANO in the basket; PEL's hungry eyes on the fish.
- C06 [106–110] OVERFIT holds out a glowing scroll to PEL. CU: PEL's reflection in the chrome. He looks
  at NANO. He pushes the scroll away (refuses).
- C07 [110–114] OVERFIT kicks NANO's trike off the roof edge; PEL dives off after her (slow-mo, wings
  out, city 195 m below).
- C08 [114–120] `crossing` snow: PEL lies broken in the snow, bandaged, bike wrecked beside him (snapped
  frame, wheel bent), NANO shivering under his wing, blowing snow. Slow push in on his face. Suffering.
- C09 [120–125] Still in the snow: the PROMPT appears in the sky and RETYPES: the cursor backspaces after
  "bicycle" and types " through a volcano" (use `overlay.prompt` big in the sky or `skyPrompt`). PEL lifts
  his head and looks up; his eyes narrow; he stands. At 5.0 hard cut (C10 black card + silence).

## Lane D — Act III: the test changes (src/shots/d.js)
Tone: full-blast action. Prompt edits flash on screen when the world changes.
- D01 [126–131] SLAM at 0.0: `caldera` lava plain: PEL (NANO in basket) and OVERFIT race side by side,
  lava bursts beside them, camera tracking low and fast. Sparks, embers, heat shimmer.
- D02 [131–136] OVERFIT swings his gold chain whip (verlet chain); PEL ducks; the chain hits a rock →
  sparks; OVERFIT rams PEL's bike; feathers fly; PEL winces (pain) but stays up.
- D03 [136–142] Prompt flash "...in a lightning storm" → `towers` wheat field: they tear through the
  wheat; lightning strikes OVERFIT's chrome (glitch 0.6, zap); he wobbles; PEL takes the lead.
- D04 [142–150] `rift`: PEL hits the rock ramp and jumps the vein of fire; slow-mo mid-air (0.2x) — he
  spreads his wings and for a moment he FLIES (desire paid); NANO cheers; landing with a bounce.
- D05 [150–158] Prompt flash "...on a unicycle" → both bikes collapse into unicycles. OVERFIT (memorised)
  can't balance: flails, falls, and SHATTERS into gold vector shards (particles 'shards', glitch 1).
  PEL wobbles (skill rises 0.3 → 1)... and balances on one wheel. Grin.
- D06 [158–164] `citadel` aqueduct at sunrise: PEL rides with NANO on her own trike beside him toward the
  castle; hero orbit camera; he raises a wing. Golden light.
- D08 [168–177] `ember` at sunset (warm grade): PEL sits by the bike eating a fish, content. At 2.0 a
  cursor appears in the sky and types "Great. Now make it a movie trailer. In pure three.js." (~2.0–6.0).
  PEL stops chewing, stares at the lens, long deadpan. Sigh (event 'sigh'). At 8.0 the bike falls over
  (clunk) on the score's last soft hit. Hold.
