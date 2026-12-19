// Master timeline, cut to the score (audio/score.mp3, 120 BPM: 1 beat = 0.5 s = 12 frames at 24 fps).
// Score landmarks (measured): quiet build 0-16, hits 16 / 24 / 32 / 40, warm section 44-81, dark drop 81-86,
// villain hits 86 / 94 / 102, battle 104-164 (we mute 125-126 for a breath), decay 165, button 168-177.
export const FPS = 24
export const DURATION = 180

// Shots: id, start, dur, world (null = black), lane file that defines it.
export const SHOTS = [
  // LANE A — cold open + Act I (src/shots/a.js)
  ['A01', 0, 8, null, 'x'],
  ['A02', 8, 4, 'ember', 'a'],
  ['A03', 12, 4, 'ember', 'a'],
  ['A04', 16, 4, 'ember', 'a'],
  ['A05', 20, 2, 'ember', 'a'],
  ['A06', 22, 2, 'ember', 'a'],
  ['A07', 24, 2, 'ember', 'a'],
  ['A08', 26, 1, 'ember', 'a'],
  ['A09', 27, 1, 'ember', 'a'],
  ['A10', 28, 1, 'ember', 'a'],
  ['A11', 29, 1, 'ember', 'a'],
  ['A12', 30, 2, 'ember', 'a'],
  ['A13', 32, 3, 'ember', 'a'],
  ['A14', 35, 2, 'ember', 'a'],
  ['A15', 37, 2, 'ember', 'a'],
  ['A16', 39, 1, 'ember', 'a'],
  ['A17', 40, 4, null, 'x'],
  // LANE B — Act II (src/shots/b.js)
  ['B01', 44, 6, 'frost', 'b'],
  ['B02', 50, 4, 'switchback', 'b'],
  ['B03', 54, 4, 'switchback', 'b'],
  ['B04', 58, 4, 'switchback', 'b'],
  ['B05', 62, 4, 'switchback', 'b'],
  ['B06', 66, 6, 'observatory', 'b'],
  ['B07', 72, 5, 'viaduct', 'b'],
  ['B08', 77, 4, 'viaduct', 'b'],
  // LANE C — OVERFIT, greed, cheating, suffering (src/shots/c.js)
  ['C01', 81, 5, 'nightfall', 'c'],
  ['C02', 86, 4, 'nightfall', 'c'],
  ['C03', 90, 4, 'nightfall', 'c'],
  ['C04', 94, 8, 'basilica', 'c'],
  ['C05', 102, 4, 'nightfall', 'c'],
  ['C06', 106, 4, 'nightfall', 'c'],
  ['C07', 110, 4, 'nightfall', 'c'],
  ['C08', 114, 6, 'crossing', 'c'],
  ['C09', 120, 5, 'crossing', 'c'],
  ['C10', 125, 1, null, 'x'],
  // LANE D — Act III, title, button (src/shots/d.js)
  ['D01', 126, 5, 'caldera', 'd'],
  ['D02', 131, 5, 'caldera', 'd'],
  ['D03', 136, 6, 'towers', 'd'],
  ['D04', 142, 8, 'rift', 'd'],
  ['D05', 150, 8, 'caldera', 'd'],
  ['D06', 158, 6, 'citadel', 'd'],
  ['D07', 164, 4, null, 'x'],
  ['D08', 168, 9, 'ember', 'd'],
  ['D09', 177, 3, null, 'x'],
].map(([id, start, dur, world, lane]) => ({ id, start, dur, world, lane }))

// Story cards (drawn by the overlay over whatever shot is playing).
export const CARDS = [
  [17.0, 19.6, 'OCTOBER 2024'],
  [20.4, 21.9, 'ONE PROMPT'],
  [30.0, 31.6, 'EVERY NEW MODEL'],
  [33.4, 35.0, 'GETS THE SAME TEST'],
  [40.6, 43.7, 'MOST OF THEM CRASHED'],
  [47.4, 49.6, 'HE COULD NOT FLY'],
  [53.4, 55.6, 'SO HE LEARNED TO RIDE'],
  [62.4, 64.8, 'AND TAUGHT THE NEXT ONE'],
  [88.0, 89.9, 'SOME MODELS LEARN'],
  [91.4, 93.6, 'SOME MODELS MEMORIZE'],
  [125.0, 126.0, 'SO THE TEST CHANGED'],
  [177.2, 179.8, 'COMING NEXT RELEASE'],
].map(([t0, t1, text]) => ({ t0, t1, text }))

export const PROMPT = 'Generate an SVG of a pelican riding a bicycle'

export function shotAt(t) {
  for (let i = SHOTS.length - 1; i >= 0; i--) if (t >= SHOTS[i].start) return SHOTS[i]
  return SHOTS[0]
}
