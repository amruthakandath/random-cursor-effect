export const TILE_SIZE = 60;
// Narrow dirt walkway for Temple Run lanes.
export const PATH_WIDTH = 2.85;
export const WALKWAY_SURFACE_OFFSET = 0.008;
// Flush to dirt — girl footOffset handles the rest.
export const PLAYER_PATH_CLEARANCE = 0;

/**
 * Gentle meadow height. Hills fade out near the walkway so grass
 * along the path edges stays grounded (no “grass walls” in the sky).
 */
export function getGroundHeight(x, z) {
  const along =
    Math.sin(z * 0.038) * 0.32 + Math.sin(z * 0.09) * 0.1;

  const hills =
    Math.sin(x * 0.07 + z * 0.028) * 0.55 +
    Math.sin(x * 0.14 - z * 0.05) * 0.22;

  const detail =
    Math.sin((x + z) * 0.15) * 0.07 +
    Math.cos((x - z) * 0.11) * 0.05;

  return along + hills + detail;
}

// Geometry-space normal for a plane that is later rotated flat.
// Matching this on every tile keeps the lighting continuous across joins.
export function getGroundNormal(x, z) {
  const dhdx =
    Math.cos(x * 0.07 + z * 0.028) * 0.55 * 0.07 +
    Math.cos(x * 0.14 - z * 0.05) * 0.22 * 0.14 +
    Math.cos((x + z) * 0.15) * 0.07 * 0.15 -
    Math.sin((x - z) * 0.11) * 0.05 * 0.11;

  const dhdz =
    Math.cos(z * 0.038) * 0.32 * 0.038 +
    Math.cos(z * 0.09) * 0.1 * 0.09 +
    Math.cos(x * 0.07 + z * 0.028) * 0.55 * 0.028 -
    Math.cos(x * 0.14 - z * 0.05) * 0.22 * 0.05 +
    Math.cos((x + z) * 0.15) * 0.07 * 0.15 +
    Math.sin((x - z) * 0.11) * 0.05 * 0.11;

  const nx = -dhdx;
  const ny = dhdz;
  const nz = 1;
  const length = Math.hypot(nx, ny, nz) || 1;

  return [nx / length, ny / length, nz / length];
}

export function isOnPath(x, _z, pathWidth = PATH_WIDTH) {
  return Math.abs(x) <= pathWidth * 0.5;
}

// Surface the player actually stands on (dirt path sits slightly above grass).
export function getSurfaceHeight(x, z, pathWidth = PATH_WIDTH) {
  const ground = getGroundHeight(x, z);
  // Small constant clearance everywhere so feet never clip the mesh.
  const clearance = PLAYER_PATH_CLEARANCE;
  if (isOnPath(x, z, pathWidth)) {
    return ground + WALKWAY_SURFACE_OFFSET + clearance;
  }
  return ground + clearance;
}

export const groundHeight = getGroundHeight;
