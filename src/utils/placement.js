import { TILE_SIZE } from "./terrain.js";

const TREES_PER_TILE = 7;
const TREE_EDGE_MARGIN = 4;

function createRandom(seedValue) {
  let seed = seedValue >>> 0;

  return () => {
    seed = (seed + 0x6d2b79f5) >>> 0;

    let t = seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);

    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function makeTreePositions(tileX, tileZ) {
  const seed =
    Math.abs(tileX * 73856093) ^
    Math.abs(tileZ * 19349663) ^
    0x45d9f3b;

  const random = createRandom(seed);
  const trees = [];
  let attempts = 0;

  while (trees.length < TREES_PER_TILE && attempts < 220) {
    attempts++;

    const x = (random() - 0.5) * (TILE_SIZE - TREE_EDGE_MARGIN * 2);
    const z = (random() - 0.5) * (TILE_SIZE - TREE_EDGE_MARGIN * 2);
    const worldX = tileX * TILE_SIZE + x;
    const worldZ = tileZ * TILE_SIZE + z;

    if (Math.hypot(worldX, worldZ) < 7) continue;

    if (trees.some((tree) => Math.hypot(tree.x - x, tree.z - z) < 6.5)) {
      continue;
    }

    trees.push({
      x,
      z,
      id: `${tileX}:${tileZ}:${trees.length}`,
    });
  }

  return trees;
}
