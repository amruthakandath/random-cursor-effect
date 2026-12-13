import { Component, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import { clone as cloneSkeleton } from "three/addons/utils/SkeletonUtils.js";
import * as THREE from "three";
import { getGroundHeight, TILE_SIZE } from "../utils/terrain.js";
import { placeFlowers } from "./FlowerPlants.jsx";

const BUTTERFLY_URL = "/creatures/butterfly.glb";
const COUNT = 6;

function makeSeeds() {
  const homes = placeFlowers(0, 0)
    .slice()
    .sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z))
    .slice(0, COUNT);
  return homes.map((spot, index) => ({
    x: spot.x,
    z: spot.z,
    fromX: spot.x,
    fromZ: spot.z,
    targetX: spot.x,
    targetZ: spot.z,
    mode: "hover",
    flight: 1,
    height: 0.78 + (index % 3) * 0.05,
    radius: 0.28 + (index % 3) * 0.06,
    speed: 0.55 + index * 0.05,
    phase: index * 1.3,
    scale: 0.52 + (index % 2) * 0.05,
    tint: index % 2 === 0 ? "blue" : "orange",
    px: spot.x,
    pz: spot.z,
    yaw: index * 0.8,
  }));
}

function Butterfly({ gltf, seed, anchorRef, mood }) {
  const group = useRef();
  const tilt = useRef();
  const flapAction = useRef(null);
  const model = useMemo(() => {
    const next = cloneSkeleton(gltf.scene);
    next.traverse((child) => {
      child.frustumCulled = false;
      const materials = child.material
        ? [].concat(child.material).map((material) => material.clone())
        : [];
      if (materials.length) {
        child.material = materials.length === 1 ? materials[0] : materials;
      }
      materials.forEach((material) => {
        material.side = THREE.DoubleSide;
        if (seed.tint === "orange" && material.name === "Butterfly wing") {
          material.color.set("#e87822");
        }
      });
    });
    return next;
  }, [gltf.scene]);
  const mixer = useMemo(() => {
    const next = new THREE.AnimationMixer(model);
    const clip = gltf.animations.find((item) => item.name === "Fly") || gltf.animations[0];
    if (clip) {
      const action = next.clipAction(clip);
      action.time = seed.phase * 0.05;
      action.timeScale = 0.68;
      action.play();
      flapAction.current = action;
    }
    return next;
  }, [gltf.animations, model, seed.phase]);

  useFrame((_, delta) => {
    const anchor = anchorRef?.current;
    const root = group.current;
    if (!root || !anchor) return;

    mixer.update(delta);
    const time = performance.now() * 0.001;
    const day = !mood || mood.id === "day";
    seed.presence = seed.presence ?? 1;
    seed.presence += ((day ? 1 : 0) - seed.presence) * Math.min(1, delta * 1.8);

    const hereX = seed.mode === "hover" ? seed.x : seed.px;
    const hereZ = seed.mode === "hover" ? seed.z : seed.pz;
    const toX = hereX - anchor.x;
    const toZ = hereZ - anchor.z;
    const near = Math.hypot(toX, toZ);
    const movedX = anchor.x - (seed.prevPlayerX ?? anchor.x);
    const movedZ = anchor.z - (seed.prevPlayerZ ?? anchor.z);
    seed.prevPlayerX = anchor.x;
    seed.prevPlayerZ = anchor.z;
    const closing = movedX * toX + movedZ * toZ > 0.0008;
    if (
      day &&
      seed.mode !== "flee" &&
      time > (seed.calmUntil || 0) &&
      near < 1.5 &&
      near > 0.04 &&
      (closing || near < 0.85)
    ) {
      const nx = toX / near;
      const nz = toZ / near;
      const side = Math.sin(seed.phase) >= 0 ? 1 : -1;
      seed.px = hereX;
      seed.pz = hereZ;
      seed.targetX = hereX + nx * 3.6 - nz * side * 1.5;
      seed.targetZ = hereZ + nz * 3.6 + nx * side * 1.5;
      seed.mode = "flee";
    }

    if (seed.mode === "fly" || seed.mode === "flee") {
      const dx = seed.targetX - seed.px;
      const dz = seed.targetZ - seed.pz;
      const dist = Math.hypot(dx, dz);
      const rate = seed.mode === "flee"
        ? 1.15 + Math.min(dist, 2.4) * 1.05
        : seed.travel
          ? 0.42 + Math.min(dist, 6) * 0.05
          : 0.28;
      const step = Math.min(dist, rate * delta);
      if (dist > 0.001) {
        seed.px += (dx / dist) * step;
        seed.pz += (dz / dist) * step;
      }
      if (dist < 0.22) {
        seed.mode = "hover";
        seed.x = seed.targetX;
        seed.z = seed.targetZ;
        seed.px = seed.x;
        seed.pz = seed.z;
        seed.travel = false;
        seed.calmUntil = time + 1.3;
      }
    }
    if (flapAction.current) {
      flapAction.current.timeScale = seed.mode === "flee" ? 1.8 : 0.68;
    }

    const wander = time * 0.28 + seed.phase;
    const traveling = seed.mode === "fly" || seed.mode === "flee";
    const centerX = traveling ? seed.px : seed.x;
    const centerZ = traveling ? seed.pz : seed.z;
    const reach = seed.mode === "flee" ? 0.05 : seed.mode === "fly" ? 0.16 : seed.radius;
    const x =
      centerX +
      Math.sin(wander) * reach +
      Math.sin(wander * 2.15 + 0.7) * reach * 0.32;
    const z =
      centerZ +
      Math.cos(wander * 0.72 + 0.4) * reach * 0.8 +
      Math.sin(wander * 1.6) * reach * 0.18;
    const flap = Math.sin(time * 7.4 + seed.phase);
    const visiting =
      seed.mode === "hover"
        ? Math.pow(Math.max(0, Math.sin(time * 0.38 + seed.phase)), 8)
        : 0;
    const lift =
      flap * 0.012 +
      (seed.mode === "fly" ? 0.03 : 0) +
      (seed.mode === "flee" ? 0.06 : 0) -
      visiting * 0.04;
    const y = getGroundHeight(x, z) + seed.height + lift;

    const aim = Math.atan2(x - group.current.position.x, z - group.current.position.z);
    let turn = aim - seed.yaw;
    turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    seed.yaw += turn * Math.min(1, delta * (seed.mode === "flee" ? 7 : 2.4));
    group.current.visible = seed.presence > 0.03;
    group.current.position.set(x, y, z);
    group.current.rotation.y = seed.yaw;
    if (tilt.current) {
      const size = seed.scale * Math.max(seed.presence, 0.001);
      tilt.current.scale.setScalar(size);
      tilt.current.rotation.x = 0.42 + flap * (seed.mode === "flee" ? 0.16 : 0.07) - visiting * 0.15;
      tilt.current.rotation.z = THREE.MathUtils.clamp(
        -turn * (seed.mode === "flee" ? 2.2 : 1.4),
        -0.55,
        0.55
      );
    }
  });

  return (
    <group ref={group}>
      <group ref={tilt}>
        <primitive object={model} position={[0, -0.42, 0]} />
      </group>
    </group>
  );
}

function ButterflyField({ mood, anchorRef }) {
  const gltf = useGLTF(BUTTERFLY_URL);
  const seeds = useMemo(() => makeSeeds(), []);
  const spotsCache = useRef({ key: "", spots: [] });

  useFrame(() => {
    const player = anchorRef?.current;
    if (!player || mood.id !== "day") return;

    const tileX = Math.floor(player.x / TILE_SIZE);
    const tileZ = Math.floor(player.z / TILE_SIZE);
    const key = `${tileX},${tileZ}`;
    if (spotsCache.current.key !== key) {
      const spots = [];
      for (let gz = tileZ - 1; gz <= tileZ + 1; gz++) {
        for (let gx = tileX - 1; gx <= tileX + 1; gx++) {
          spots.push(...placeFlowers(gx, gz));
        }
      }
      spotsCache.current = { key, spots };
    }

    let nearest = Infinity;
    let traveler = null;
    seeds.forEach((seed) => {
      const homeX = seed.mode === "hover" ? seed.x : seed.px;
      const homeZ = seed.mode === "hover" ? seed.z : seed.pz;
      const distance = Math.hypot(homeX - player.x, homeZ - player.z);
      if (distance < nearest) nearest = distance;
      if (seed.travel && (seed.mode === "fly" || seed.mode === "flee")) traveler = seed;
    });

    if (nearest < 18 || traveler) return;

    const follower = seeds
      .filter((seed) => seed.mode !== "flee")
      .sort((a, b) => {
        const aDistance = Math.hypot(a.x - player.x, a.z - player.z);
        const bDistance = Math.hypot(b.x - player.x, b.z - player.z);
        return aDistance - bDistance;
      })[0];
    if (!follower) return;

    const landing = spotsCache.current.spots
      .map((spot) => ({
        spot,
        distance: Math.hypot(spot.x - player.x, spot.z - player.z),
      }))
      .filter((item) => item.distance > 1.8 && item.distance < 7)
      .sort((a, b) => a.distance - b.distance)[0];

    const hereX = follower.mode === "hover" ? follower.x : follower.px;
    const hereZ = follower.mode === "hover" ? follower.z : follower.pz;
    follower.px = hereX;
    follower.pz = hereZ;
    follower.targetX = landing ? landing.spot.x : player.x + 2.4;
    follower.targetZ = landing ? landing.spot.z : player.z - 2.2;
    follower.travel = true;
    follower.mode = "fly";
  });

  return seeds.map((seed, index) => (
    <Butterfly key={index} gltf={gltf} seed={seed} anchorRef={anchorRef} mood={mood} />
  ));
}

class ButterflyBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error) {
    console.error("Butterflies failed to load.", error);
  }

  render() {
    if (this.state.failed) return null;
    return this.props.children;
  }
}

export function Butterflies({ mood, anchorRef }) {
  return (
    <ButterflyBoundary>
      <ButterflyField mood={mood} anchorRef={anchorRef} />
    </ButterflyBoundary>
  );
}

useGLTF.preload(BUTTERFLY_URL);
