import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import { KTX2Loader } from "three/addons/loaders/KTX2Loader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { getGroundHeight } from "../utils/terrain.js";

const BICYCLE_URL = "/bicycle.glb";
const BIKE_SCALE = 0.44;
const RIDE_SPEED = 3.1;
const RIDE_RUN = 4.8;

const ktx2Loader = new KTX2Loader();
ktx2Loader.setTranscoderPath("/basis/");

function attachRideLoader(loader) {
  loader.setKTX2Loader(ktx2Loader);
  loader.setMeshoptDecoder(MeshoptDecoder);
}

function isBikeLamp(material) {
  const name = material?.name || "";
  return name === "lamp.001" || name === "red.001";
}

export default function MeadowRide({
  rideRef,
  onRidingChange,
  night = false,
}) {
  const gl = useThree((state) => state.gl);
  ktx2Loader.detectSupport(gl);
  const gltf = useGLTF(BICYCLE_URL, false, true, attachRideLoader);
  const groupRef = useRef(null);
  const keysRef = useRef({});
  const ridingRef = useRef(false);
  const nightRef = useRef(night);
  nightRef.current = night;

  const bicycle = useMemo(() => {
    const clone = gltf.scene.clone(true);
    const parts = {};
    const lights = [];
    clone.traverse((child) => {
      if (child.isMesh) {
        child.castShadow = false;
        child.receiveShadow = false;
        child.frustumCulled = false;
        const slots = Array.isArray(child.material) ? child.material : [child.material];
        const next = slots.map((material) => {
          if (!isBikeLamp(material)) return material;
          const lamp = material.clone();
          lamp.userData.glow = lamp.emissive.clone();
          lamp.emissive.setRGB(0, 0, 0);
          lamp.emissiveIntensity = 0;
          lights.push(lamp);
          return lamp;
        });
        child.material = Array.isArray(child.material) ? next : next[0];
      }
      if (
        child.name === "wheel_F" ||
        child.name === "wheel_R" ||
        child.name === "cranks" ||
        child.name === "pedal_L" ||
        child.name === "pedal_R" ||
        child.name === "kickstand" ||
        child.name === "handlebar"
      ) {
        parts[child.name] = child;
        child.userData.rest = child.quaternion.clone();
      }
    });
    clone.userData.parts = parts;
    clone.userData.lights = lights;
    return clone;
  }, [gltf.scene]);

  useEffect(() => {
    const ride = rideRef.current;
    if (ride.x == null) {
      ride.x = 1.45;
      ride.z = -0.6;
      ride.facing = Math.PI;
      ride.mounted = false;
      ride.speed = 0;
    }

    const down = (event) => {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
      keysRef.current[event.key.toLowerCase()] = true;
    };
    const up = (event) => {
      keysRef.current[event.key.toLowerCase()] = false;
    };
    const blur = () => {
      keysRef.current = {};
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
    };
  }, [rideRef]);

  useFrame((_, delta) => {
    const group = groupRef.current;
    const ride = rideRef.current;
    if (!group || !ride) return;

    const dt = Math.min(delta, 0.05);
    const keys = keysRef.current;

    if (!ride.mounted) {
      group.visible = false;
      ride.speed = 0;
      if (ridingRef.current) {
        ridingRef.current = false;
        onRidingChange?.(false);
      }
      return;
    }

    group.visible = true;
    let moveX = 0;
    let moveZ = 0;
    if (keys.arrowleft) moveX -= 1;
    if (keys.arrowright) moveX += 1;
    if (keys.arrowup) moveZ -= 1;
    if (keys.arrowdown) moveZ += 1;
    const moving = moveX !== 0 || moveZ !== 0;
    if (moving) {
      const length = Math.hypot(moveX, moveZ);
      moveX /= length;
      moveZ /= length;
      const rideSpeed = keys.shift ? RIDE_RUN : RIDE_SPEED;
      ride.x += moveX * rideSpeed * dt;
      ride.z += moveZ * rideSpeed * dt;
      const desired = Math.atan2(moveX, moveZ);
      const turn = Math.atan2(
        Math.sin(desired - ride.facing),
        Math.cos(desired - ride.facing)
      );
      ride.facing += turn * (1 - Math.exp(-10 * dt));
      ride.speed = rideSpeed;
    } else {
      ride.speed = 0;
    }
    const wheelRadius = 0.35 * BIKE_SCALE;
    ride.phase = (ride.phase || 0) + (ride.speed * dt) / wheelRadius;
    const steerTarget = keys.arrowleft ? 0.4 : keys.arrowright ? -0.4 : 0;
    ride.steer = (ride.steer || 0) + (steerTarget - (ride.steer || 0)) * (1 - Math.exp(-8 * dt));

    const parts = bicycle.userData.parts;
    const spin = ride.phase || 0;
    const turnPart = (name, angle) => {
      const part = parts?.[name];
      if (!part?.userData.rest) return;
      part.quaternion.copy(part.userData.rest);
      part.rotateX(angle);
    };
    turnPart("wheel_F", spin);
    turnPart("wheel_R", spin);
    turnPart("cranks", spin);
    turnPart("pedal_L", -spin);
    turnPart("pedal_R", -spin);
    const bar = parts?.handlebar;
    if (bar?.userData.rest) {
      bar.quaternion.copy(bar.userData.rest);
      bar.rotateY(-(ride.steer || 0));
    }
    if (parts?.kickstand) parts.kickstand.visible = false;
    const glow = nightRef.current ? 2.6 : 0;
    for (const lamp of bicycle.userData.lights || []) {
      lamp.emissiveIntensity = glow;
      if (glow > 0) lamp.emissive.copy(lamp.userData.glow);
      else lamp.emissive.setRGB(0, 0, 0);
    }

    if (!ridingRef.current) {
      ridingRef.current = true;
      onRidingChange?.(true);
    }

    group.position.set(ride.x || 0, getGroundHeight(ride.x || 0, ride.z || 0), ride.z || 0);
    group.rotation.y = ride.facing ?? Math.PI;
    group.updateMatrixWorld(true);
    const saddle = new THREE.Vector3(0, 1.015, -0.25);
    const leftGrip = new THREE.Vector3(0.3, 0.21, -0.07);
    const rightGrip = new THREE.Vector3(-0.3, 0.21, -0.07);
    const pedalL = new THREE.Vector3(0.052, 0.014, 0);
    const pedalR = new THREE.Vector3(-0.052, 0.014, 0);
    const forward = new THREE.Vector3(0, 0, 1);
    const right = new THREE.Vector3(1, 0, 0);
    group.localToWorld(saddle);
    forward.transformDirection(group.matrixWorld);
    right.transformDirection(group.matrixWorld);
    if (parts?.handlebar) {
      parts.handlebar.localToWorld(leftGrip);
      parts.handlebar.localToWorld(rightGrip);
    }
    if (parts?.pedal_L) parts.pedal_L.localToWorld(pedalL);
    else pedalL.set(0, 0, 0);
    if (parts?.pedal_R) parts.pedal_R.localToWorld(pedalR);
    else pedalR.set(0, 0, 0);
    ride.anchors = {
      saddle: saddle.toArray(),
      gripL: leftGrip.toArray(),
      gripR: rightGrip.toArray(),
      pedalL: pedalL.toArray(),
      pedalR: pedalR.toArray(),
      forward: forward.toArray(),
      right: right.toArray(),
    };
  });

  return (
    <group ref={groupRef} scale={BIKE_SCALE}>
      <primitive object={bicycle} />
    </group>
  );
}

