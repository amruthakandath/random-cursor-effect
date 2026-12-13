import { Component, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import { KTX2Loader } from "three/addons/loaders/KTX2Loader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { TILE_SIZE, getGroundHeight } from "../utils/terrain.js";
import { makeTreePositions } from "../utils/placement.js";

const FLOWERS_PER_TILE = 22;
const FLOWER_EDGE = 2.5;
const FLOWER_SPACING = 5.2;

const FLOWERS = [
  { url: "/flowers/dandelion.glb", weight: 3, height: 0.86, scale: [0.9, 1.08] },
  { url: "/flowers/clover.glb", weight: 2, height: 0.52, scale: [0.92, 1.06] },
];

const FLOWER_URLS = FLOWERS.map((flower) => flower.url);

const ktx2Loader = new KTX2Loader();
ktx2Loader.setTranscoderPath("/basis/");

function attachFlowerLoader(loader) {
  loader.setKTX2Loader(ktx2Loader);
  loader.setMeshoptDecoder(MeshoptDecoder);
}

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

function pickKind(random) {
  const total = FLOWERS.reduce((sum, flower) => sum + flower.weight, 0);
  let cursor = random() * total;

  for (let index = 0; index < FLOWERS.length; index++) {
    cursor -= FLOWERS[index].weight;
    if (cursor <= 0) return index;
  }

  return 0;
}

export function placeFlowers(tileX, tileZ) {
  const seed =
    Math.abs(tileX * 83492791) ^
    Math.abs(tileZ * 2971215073) ^
    0x9e3779b9;
  const random = createRandom(seed);
  const trees = makeTreePositions(tileX, tileZ);
  const spots = [];
  let attempts = 0;
  let scattered = 0;

  while (scattered < FLOWERS_PER_TILE && attempts < 700) {
    attempts++;

    const x = (random() - 0.5) * (TILE_SIZE - FLOWER_EDGE * 2);
    const z = (random() - 0.5) * (TILE_SIZE - FLOWER_EDGE * 2);
    const worldX = tileX * TILE_SIZE + x;
    const worldZ = tileZ * TILE_SIZE + z;

    if (Math.hypot(worldX, worldZ) < 3.2) continue;

    if (spots.some((spot) => Math.hypot(spot.x - worldX, spot.z - worldZ) < FLOWER_SPACING)) {
      continue;
    }

    if (trees.some((tree) => Math.hypot(tree.x - x, tree.z - z) < 2.3)) {
      continue;
    }

    const kind = pickKind(random);
    const [minScale, maxScale] = FLOWERS[kind].scale;

    spots.push({
      id: `${tileX}:${tileZ}:${spots.length}`,
      kind,
      x: worldX,
      z: worldZ,
      scale: minScale + random() * (maxScale - minScale),
      rotation: random() * Math.PI * 2,
      phase: random() * Math.PI * 2,
    });
    scattered += 1;
  }

  return spots;
}

const FLOWER_WIND = `
float phase = _wind.g * 6.2831853;
float fieldPhase = plantWorld.x * 0.15 + plantWorld.z * 0.11;
float sway = _wind.r * uWindStrength * 0.07
  * sin(uTime * uWindSpeed * 1.05 + phase + fieldPhase);
float flutter = _wind.b * uWindStrength * 0.016
  * sin(uTime * uWindSpeed * 4.2 + phase * 5.0);

vec2 away = plantWorld.xz - uPlayerPosition.xz;
float dist = length(away);
float influence = 1.0 - smoothstep(0.22, uPlayerBendRadius, dist);
influence = influence * influence;
vec2 push = dist > 0.001 ? away / dist : vec2(0.0);
float speed = clamp(length(uPlayerVelocity), 0.0, 3.2);
float lean = influence * _wind.r * (0.05 + speed * 0.028);

vec3 offset = vec3(
  sway + flutter + push.x * lean,
  0.0,
  sway * 0.45 - flutter + push.y * lean
);
mat3 inst = mat3(modelMatrix) * mat3(instanceMatrix);
float plantScale = max(length(inst[1]), 0.0001);
mat3 rot = inst / plantScale;
transformed += transpose(rot) * offset / plantScale;
`;

function sliceGroup(geometry, group) {
  const source = geometry.getIndex();
  const sliced = geometry.clone();
  const values = source.array.slice(group.start, group.start + group.count);
  const IndexArray = source.array instanceof Uint32Array ? Uint32Array : Uint16Array;
  sliced.setIndex(new THREE.BufferAttribute(new IndexArray(values), 1));
  sliced.clearGroups();
  return sliced;
}

function preparePlant(scene, height) {
  if (scene.userData.plantParts) return scene.userData.plantParts;

  const meshes = [];
  scene.traverse((child) => {
    if (child.isMesh) meshes.push(child);
  });

  const bounds = new THREE.Box3();
  meshes.forEach((mesh) => {
    mesh.updateWorldMatrix(true, false);
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    bounds.union(mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld));
  });

  const fit = height / Math.max(bounds.max.y - bounds.min.y, 0.001);
  const parts = meshes.flatMap((mesh) => {
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const geometry = mesh.geometry.clone();
    geometry.applyMatrix4(mesh.matrixWorld);
    geometry.translate(0, -bounds.min.y, 0);
    geometry.scale(fit, fit, fit);
    if (materials.length < 2 || geometry.groups.length < 2) {
      return [{ geometry, material: materials[0] }];
    }
    const pieces = geometry.groups.map((group) => ({
      geometry: sliceGroup(geometry, group),
      material: materials[group.materialIndex] || materials[0],
    }));
    geometry.dispose();
    return pieces;
  });

  scene.userData.plantParts = parts;
  return parts;
}

function FlowerKind({ geometry, material, spots, windUniforms }) {
  const meshRef = useRef();
  const patched = useMemo(() => {
    const next = material.clone();
    next.side = THREE.DoubleSide;
    next.customProgramCacheKey = () => "flower-wind-soft";
    next.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = windUniforms.uTime;
      shader.uniforms.uWindStrength = windUniforms.uWindStrength;
      shader.uniforms.uWindSpeed = windUniforms.uWindSpeed;
      shader.uniforms.uPlayerPosition = windUniforms.uPlayerPosition;
      shader.uniforms.uPlayerVelocity = windUniforms.uPlayerVelocity;
      shader.uniforms.uPlayerBendRadius = windUniforms.uPlayerBendRadius;
      shader.vertexShader = shader.vertexShader
        .replace(
          "#include <common>",
          `#include <common>
attribute vec4 _wind;
uniform float uTime;
uniform float uWindStrength;
uniform float uWindSpeed;
uniform vec3 uPlayerPosition;
uniform vec2 uPlayerVelocity;
uniform float uPlayerBendRadius;`
        )
        .replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
vec4 plantWorld = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
${FLOWER_WIND}`
        );
    };
    return next;
  }, [material, windUniforms]);

  useLayoutEffect(() => {
    const mesh = meshRef.current;
    if (!mesh) return;

    const dummy = new THREE.Object3D();
    spots.forEach((spot, index) => {
      dummy.position.set(spot.x, getGroundHeight(spot.x, spot.z) - 0.02, spot.z);
      dummy.rotation.set(0, spot.rotation, 0);
      dummy.scale.setScalar(spot.scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(index, dummy.matrix);
    });

    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    if (mesh.boundingSphere) mesh.boundingSphere.radius += 2;
  }, [spots]);

  useLayoutEffect(() => {
    return () => patched.dispose();
  }, [patched]);

  if (spots.length === 0) return null;

  return (
    <instancedMesh
      ref={meshRef}
      args={[geometry, patched, spots.length]}
      frustumCulled
      castShadow={false}
      receiveShadow={false}
    />
  );
}

export function FlowerLayer({
  tiles,
  windStrength,
  windSpeed,
  bendStrength,
  playerPositionRef,
}) {
  const gl = useThree((state) => state.gl);
  ktx2Loader.detectSupport(gl);

  const models = useGLTF(FLOWER_URLS, false, true, attachFlowerLoader);

  const windUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uWindStrength: { value: windStrength },
      uWindSpeed: { value: windSpeed },
      uBendStrength: { value: bendStrength },
      uPlayerPosition: { value: new THREE.Vector3(0, 0, 8) },
      uPlayerVelocity: { value: new THREE.Vector2() },
      uPlayerBendRadius: { value: 1.05 },
    }),
    []
  );

  const lastPlayer = useRef(new THREE.Vector3());
  const smoothedVelocity = useRef(new THREE.Vector2());

  useFrame((_, delta) => {
    const uniforms = windUniforms;
    uniforms.uTime.value += delta;
    const ease = 1 - Math.exp(-delta * 1.65);
    const targetStrength = windStrength * (0.7 + bendStrength * 0.25);
    uniforms.uWindStrength.value += (targetStrength - uniforms.uWindStrength.value) * ease;
    uniforms.uWindSpeed.value += (windSpeed - uniforms.uWindSpeed.value) * ease;

    const player = playerPositionRef?.current;
    if (!player) return;

    const dt = Math.max(delta, 0.0001);
    let vx = (player.x - lastPlayer.current.x) / dt;
    let vz = (player.z - lastPlayer.current.z) / dt;
    const speed = Math.hypot(vx, vz);
    if (speed > 6) {
      vx *= 6 / speed;
      vz *= 6 / speed;
    }

    const blend = 1 - Math.exp(-7 * delta);
    smoothedVelocity.current.x += (vx - smoothedVelocity.current.x) * blend;
    smoothedVelocity.current.y += (vz - smoothedVelocity.current.y) * blend;
    uniforms.uPlayerVelocity.value.copy(smoothedVelocity.current);
    uniforms.uPlayerPosition.value.copy(player);
    lastPlayer.current.copy(player);
  });

  return (
    <group>
      {tiles.map((tile) => (
        <FlowerTile
          key={tile.id}
          tile={tile}
          models={models}
          windUniforms={windUniforms}
        />
      ))}
    </group>
  );
}

function FlowerTile({ tile, models, windUniforms }) {
  const groups = useMemo(() => {
    const spots = placeFlowers(tile.gridX, tile.gridZ);
    const buckets = FLOWERS.map(() => []);
    spots.forEach((spot) => buckets[spot.kind].push(spot));
    return buckets;
  }, [tile.gridX, tile.gridZ]);

  return groups.map((spots, kind) => {
    if (spots.length === 0) return null;
    const parts = preparePlant(models[kind].scene, FLOWERS[kind].height);
    return parts.map((part, partIndex) => (
      <FlowerKind
        key={`${tile.id}:${kind}:${partIndex}`}
        geometry={part.geometry}
        material={part.material}
        spots={spots}
        windUniforms={windUniforms}
      />
    ));
  });
}

export class FlowerBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error) {
    console.error("Flower plants failed to load.", error);
  }

  render() {
    if (this.state.failed) return null;
    return this.props.children;
  }
}
