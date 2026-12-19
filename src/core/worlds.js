// Silverscreen landscapes used as matte-painting backdrops. Each film's own camera is replaced by the
// film camera through a patch inserted right after the line that builds its view ray.
// scale = shader units per metre of our set; anchor = where our set origin sits in the shader world;
// yaw = rotation of our world before mapping (PI: the film's hero view lies toward our +Z).
// parallax = how much of our camera translation the backdrop sees (1 = true 3D, 0 = pure matte).
export const NOVA = 'squall switchback nightfall plume karst granite orbit rift yard delta crossing'.split(' ')

const STD = { re: /vec3\s+rd\s*=\s*normalize\([^;]*\);/, ro: 'ro', rd: 'rd' }

export const WORLDS = {
  ember: { terrain: 'dunes', sun: [0.22, 0.19, 0.96], shadowTint: [0.16, 0.07, 0.03], shadowOpacity: 0.6, grooveTint: [0.32, 0.13, 0.05], ridgeTint: [1.0, 0.8, 0.55], yaw: Math.PI, ...STD, scale: 0.1, anchor: [0.15, 0.0, 0.55], minY: 0.06, parallax: 1, time: 3, sunColor: [1.0, 0.72, 0.45], fog: 0.012 },
  frost: { yaw: Math.PI, ...STD, scale: 0.001, anchor: [-0.74, 2.53, -0.31], parallax: 1, time: 4, sun: [0.6, 0.35, 0.7], sunColor: [1.0, 0.85, 0.7], fog: 0.01 },
  switchback: { yaw: Math.PI, ...STD, scale: 1, anchor: [-21.5, 151.5, -220], parallax: 1, time: 10, sun: [-0.87, 0.32, 0.39], sunColor: [1.0, 0.7, 0.45], fog: 0.006 },
  observatory: { ...STD, scale: 1, anchor: [-3, 16, -103], parallax: 1, time: 10, sun: [0.3, 0.06, 1], sunColor: [1.0, 0.45, 0.3], fog: 0.006 },
  viaduct: { ...STD, scale: 1, anchor: [29.5, 12.5, 41.5], parallax: 1, time: 8, sun: [0.4, 0.5, 0.6], sunColor: [0.9, 0.9, 1.0], fog: 0.006 },
  nightfall: { yaw: Math.PI, ...STD, scale: 1, anchor: [-28, 195, -2], parallax: 1, time: 10, sun: [0.2, 0.6, 0.3], sunColor: [0.5, 0.6, 0.9], fog: 0.004 },
  basilica: { terrain: 'flat', shadowTint: [0.1, 0.07, 0.05], shadowOpacity: 0.55, grooveTint: [0.2, 0.15, 0.1], ridgeTint: [1.0, 0.9, 0.75], yaw: Math.PI, re: /vec3\s+d\s*=\s*normalize\(f\*\.95[^;]*\);/, ro: 'o', rd: 'd', scale: 1, anchor: [-2, 0, 8], parallax: 1, time: 10, sun: [0.6, 0.6, 0.3], sunColor: [1.0, 0.8, 0.55], fog: 0.01 },
  crossing: { terrain: 'flat', sun: [-0.48, 0.11, 1.0], shadowTint: [0.25, 0.35, 0.55], shadowOpacity: 0.5, grooveTint: [0.45, 0.55, 0.72], ridgeTint: [1.0, 1.0, 1.0], yaw: Math.PI, ...STD, ro: 'eye', scale: 1, anchor: [0, 0, -26], parallax: 1, time: 10, sunColor: [1.0, 0.95, 0.9], fog: 0.01 },
  caldera: { terrain: 'ground', sun: [0.79, 0.37, 0.81], shadowTint: [0.02, 0.02, 0.03], shadowOpacity: 0.45, grooveTint: [0.02, 0.015, 0.01], ridgeTint: [1.0, 0.45, 0.15], trailStrength: 0.8, yaw: Math.PI, ...STD, scale: 0.001, anchor: [-0.805, 1.44, -0.1], parallax: 1, time: 10, sunColor: [1.0, 0.74, 0.58], fog: 0.008 },
  towers: { sun: [-0.91, 0.16, 0.44], shadowTint: [0.05, 0.04, 0.03], shadowOpacity: 0.55, grooveTint: [0.12, 0.08, 0.03], ridgeTint: [1.0, 0.82, 0.45], yaw: Math.PI, re: /ray\s*=\s*normalize\(fw\*1\.177[^;]*\);/, ro: 'ro', rd: 'ray', scale: 1, anchor: [-66.5, 0, -78], follow: 'land', parallax: 1, time: 10, sunColor: [1.0, 0.63, 0.28], fog: 0.006 },
  rift: { terrain: 'land', sun: [-0.6, 0.45, 1.0], shadowTint: [0.05, 0.03, 0.03], shadowOpacity: 0.55, grooveTint: [0.1, 0.06, 0.04], ridgeTint: [1.0, 0.7, 0.5], yaw: Math.PI, ...STD, scale: 1, anchor: [-7.5, 14, -29.5], parallax: 1, time: 10, uvByX: true, sunColor: [1.0, 0.76, 0.6], fog: 0.006 },
  citadel: { yaw: Math.PI, ...STD, scale: 0.001, anchor: [-1.175, 4.39, -0.33], parallax: 1, time: 10, sun: [0.5, 0.25, 0.8], sunColor: [1.0, 0.8, 0.6], fog: 0.006 },
}

export function patchFilm(id, src) {
  const w = WORLDS[id]
  const m = src.match(w.re)
  if (!m) throw Error('camera line not found in ' + id)
  const follow = w.follow ? `${w.ro}.y+=${w.follow}(${w.ro}.xz);` : ''
  const inject = `\n if(camOv>.5){${w.ro}=camPos;${follow}${w.rd}=normalize(camRot*vec3(uv,camF));}\n`
  return src.replace(w.re, (s) => s + inject)
}
