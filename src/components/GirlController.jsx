
import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { clone as cloneSkeleton } from "three/examples/jsm/utils/SkeletonUtils.js";
import {
  getSurfaceHeight,
  PATH_WIDTH,
} from "../utils/terrain";

const MODEL_PATH = "/majd_the_girl.glb";

const WALK_SPEED = 2.35;
const RUN_SPEED = 4.6;
const GRAVITY = 26;
const JUMP_HEIGHT = 1.5;
const LONG_JUMP_HEIGHT = 1.7;
const LONG_JUMP_BOOST = 13;
const AIR_CONTROL = 1;
const JUMP_CLEAR_HEIGHT = 0.26;
const SLIDE_DURATION = 0.7;
const SLIDE_SPEED = 16;
const INVULN_DURATION = 1.35;
const KNOCKBACK_SPEED = 5.5;

const CAMERA_HEIGHT = 1.55;
const CAMERA_DISTANCE = 4.6;
const CAMERA_LOOK_HEIGHT = 0.85;
const ROTATION_SMOOTHING = 14;

const sitEuler = new THREE.Euler();
const sitQuat = new THREE.Quaternion();
const focusShift = new THREE.Vector3();

function poseBone(bones, key, x, y, z) {
  const bone = bones[key];
  if (!bone?.userData.bindQuat) return;
  sitEuler.set(x, y, z);
  sitQuat.setFromEuler(sitEuler);
  bone.quaternion.copy(bone.userData.bindQuat).multiply(sitQuat);
}

const ikOrigin = new THREE.Vector3();
const ikHip = new THREE.Vector3();
const ikKnee = new THREE.Vector3();
const ikEnd = new THREE.Vector3();
const ikDesired = new THREE.Vector3();
const ikCurrent = new THREE.Vector3();
const ikParentQ = new THREE.Quaternion();
const ikWorldQ = new THREE.Quaternion();
const ikDelta = new THREE.Quaternion();

function aimDownBone(bone, worldPoint) {
  bone.updateWorldMatrix(true, false);
  bone.getWorldPosition(ikOrigin);
  ikDesired.copy(worldPoint).sub(ikOrigin);
  if (ikDesired.lengthSq() < 1e-8) return;
  ikDesired.normalize();
  bone.getWorldQuaternion(ikWorldQ);
  ikCurrent.set(0, 1, 0).applyQuaternion(ikWorldQ);
  if (ikCurrent.dot(ikDesired) > 0.9995) return;
  ikDelta.setFromUnitVectors(ikCurrent, ikDesired);
  if (bone.parent) bone.parent.getWorldQuaternion(ikParentQ);
  else ikParentQ.identity();
  ikWorldQ.premultiply(ikDelta);
  bone.quaternion.copy(ikParentQ.invert()).multiply(ikWorldQ);
}

function reachLimb(upper, lower, end, target, pole) {
  upper.updateWorldMatrix(true, true);
  upper.getWorldPosition(ikHip);
  lower.getWorldPosition(ikKnee);
  end.getWorldPosition(ikEnd);
  const upperLength = Math.max(0.04, ikHip.distanceTo(ikKnee));
  const lowerLength = Math.max(0.04, ikKnee.distanceTo(ikEnd));
  let reach = ikHip.distanceTo(target);
  reach = Math.max(
    Math.abs(upperLength - lowerLength) + 0.01,
    Math.min(reach, upperLength + lowerLength - 0.01)
  );
  const alongCos = THREE.MathUtils.clamp(
    (upperLength * upperLength + reach * reach - lowerLength * lowerLength) /
      (2 * upperLength * reach),
    -1,
    1
  );
  const alongSin = Math.sqrt(Math.max(0, 1 - alongCos * alongCos));
  ikDesired.copy(target).sub(ikHip).normalize();
  ikCurrent.copy(pole).sub(ikHip);
  ikKnee.crossVectors(ikDesired, ikCurrent);
  if (ikKnee.lengthSq() < 1e-8) ikKnee.set(0, 1, 0).cross(ikDesired);
  ikKnee.normalize();
  ikEnd.crossVectors(ikKnee, ikDesired).normalize();
  if (ikEnd.dot(ikCurrent) < 0) ikEnd.negate();
  ikKnee
    .copy(ikHip)
    .addScaledVector(ikDesired, upperLength * alongCos)
    .addScaledVector(ikEnd, upperLength * alongSin);
  aimDownBone(upper, ikKnee);
  upper.updateWorldMatrix(true, true);
  aimDownBone(lower, target);
  lower.updateWorldMatrix(true, true);
}

function poseOnSaddle(model, anchors) {
  if (!anchors?.saddle) return;
  if (!model.userData.saddleBones) {
    const map = {};
    model.traverse((child) => {
      if (!child.isBone) return;
      const name = child.name.replace(/^mixamorig:?/i, "").split("_")[0];
      if (!map[name]) map[name] = child;
    });
    model.userData.saddleBones = map;
  }

  const bones = model.userData.saddleBones;
  const saddle = new THREE.Vector3().fromArray(anchors.saddle);
  const forward = new THREE.Vector3().fromArray(anchors.forward);
  const right = new THREE.Vector3().fromArray(anchors.right);
  const up = new THREE.Vector3(0, 1, 0);
  const sitLift = model.scale.y * 0.07;
  const seat = saddle.clone().addScaledVector(up, sitLift).addScaledVector(forward, -model.scale.y * 0.012);
  model.updateMatrixWorld(true);
  if (bones.Hips) {
    bones.Hips.getWorldPosition(ikHip);
    model.position.add(seat.sub(ikHip));
    model.updateMatrixWorld(true);
  }
  poseBone(bones, "Spine", 0.32, 0, 0);
  poseBone(bones, "Spine1", 0.12, 0, 0);
  model.updateMatrixWorld(true);

  const hip = new THREE.Vector3();
  bones.Hips?.getWorldPosition(hip);
  const sole = model.scale.y * 0.012;
  const leftPedal = new THREE.Vector3().fromArray(anchors.pedalL);
  const rightPedal = new THREE.Vector3().fromArray(anchors.pedalR);
  const leftAnkle = leftPedal.clone().addScaledVector(up, sole);
  const rightAnkle = rightPedal.clone().addScaledVector(up, sole);
  if (bones.LeftUpLeg && bones.LeftLeg && bones.LeftFoot) {
    reachLimb(
      bones.LeftUpLeg,
      bones.LeftLeg,
      bones.LeftFoot,
      leftAnkle,
      hip.clone().addScaledVector(forward, 0.35).addScaledVector(right, 0.22).addScaledVector(up, 0.02)
    );
    aimDownBone(
      bones.LeftFoot,
      leftPedal.clone().addScaledVector(forward, 0.05).addScaledVector(up, -0.015)
    );
  }
  if (bones.RightUpLeg && bones.RightLeg && bones.RightFoot) {
    reachLimb(
      bones.RightUpLeg,
      bones.RightLeg,
      bones.RightFoot,
      rightAnkle,
      hip.clone().addScaledVector(forward, 0.35).addScaledVector(right, -0.22).addScaledVector(up, 0.02)
    );
    aimDownBone(
      bones.RightFoot,
      rightPedal.clone().addScaledVector(forward, 0.05).addScaledVector(up, -0.015)
    );
  }
  const shoulder = new THREE.Vector3();
  const leftGrip = new THREE.Vector3().fromArray(anchors.gripL);
  const rightGrip = new THREE.Vector3().fromArray(anchors.gripR);
  const leftWrist = leftGrip.clone().addScaledVector(up, 0.012);
  const rightWrist = rightGrip.clone().addScaledVector(up, 0.012);
  if (bones.LeftArm && bones.LeftForeArm && bones.LeftHand) {
    bones.LeftArm.getWorldPosition(shoulder);
    reachLimb(
      bones.LeftArm,
      bones.LeftForeArm,
      bones.LeftHand,
      leftWrist,
      shoulder.clone().addScaledVector(up, -0.22).addScaledVector(right, 0.16)
    );
    aimDownBone(bones.LeftHand, leftGrip);
  }
  if (bones.RightArm && bones.RightForeArm && bones.RightHand) {
    bones.RightArm.getWorldPosition(shoulder);
    reachLimb(
      bones.RightArm,
      bones.RightForeArm,
      bones.RightHand,
      rightWrist,
      shoulder.clone().addScaledVector(up, -0.22).addScaledVector(right, -0.16)
    );
    aimDownBone(bones.RightHand, rightGrip);
  }
}

export default function GirlController({
  position = [0, 0, 0],
  modelPath = MODEL_PATH,
  speed = WALK_SPEED,
  scale = 0.58,
  collisionObjects = [],
  obstacleCollisionPositionsRef,
  pathHazardCollisionRef,
  onCollision,
  onObstacleHit,
  onObstacleClear,
  clearedObstacleIdsRef,
  groundRef,
  getGroundHeight: getGroundHeightProp,
  pathWidth = PATH_WIDTH,
  playerPositionRef,
  cameraFollow = true,
  disabled = false,
  speedMultiplierRef,
  freeRoam = false,
  relocateRef,
  rideRef,
  orbitRef,
}) {
  const { camera } = useThree();

  const modelRootRef = useRef(null);
  const keysRef = useRef({});
  const currentActionRef = useRef(null);
  const animModeRef = useRef("");
  const mixerRef = useRef(null);
  const actionsRef = useRef({});
  const clipsRef = useRef({
    idle: null,
    walk: null,
    run: null,
    jump: null,
    slide: null,
  });

  const slideTimerRef = useRef(0);
  const collisionCooldownRef = useRef(0);
  const invulnTimerRef = useRef(0);
  const knockbackTimerRef = useRef(0);

  const cameraTargetRef = useRef(new THREE.Vector3());
  const orbitFocusRef = useRef(null);

  const movementRef = useRef({
    x: 0,
    y: 0,
    z: 0,
    verticalVelocity: 0,
    airVelocityX: 0,
    airVelocityZ: 0,
    grounded: true,
    sliding: false,
    moving: false,
    running: false,
    facingAngle: Math.PI,
    initialized: false,
    footOffset: 0,
  });

  const { scene, animations } = useGLTF(modelPath);

  const girlModel = useMemo(() => {
    const cloned = cloneSkeleton(scene);
    cloned.scale.setScalar(scale);

    cloned.traverse((child) => {
      if (child.isMesh || child.isSkinnedMesh) {
        child.castShadow = true;
        child.receiveShadow = true;
        child.frustumCulled = false;

        if (child.material) {
          const materials = Array.isArray(child.material)
            ? child.material
            : [child.material];

          materials.forEach((material) => {
            if ("metalness" in material && material.metalness > 0.6) {
              material.metalness = 0.35;
            }
            if ("envMapIntensity" in material) {
              material.envMapIntensity = 0.6;
            }
            material.needsUpdate = true;
          });
        }
      }
    });

    return cloned;
  }, [scene, scale]);

  const footOffset = useMemo(() => {
    // Bind-pose feet → ground. Avoid clone(false) (breaks skinned bounds).
    girlModel.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(girlModel);
    const minY = Number.isFinite(bounds.min.y) ? bounds.min.y : 0;
    return -minY;
  }, [girlModel]);

  const pickClip = (clipNames, patterns, { exclude = [] } = {}) => {
    const found = clipNames.find((name) => {
      const lower = name.toLowerCase();
      if (exclude.some((part) => lower.includes(part))) return false;
      return patterns.some((pattern) => lower.includes(pattern));
    });
    return found || null;
  };

  // Manual mixer on the CLONED skeleton — useAnimations often fails after SkeletonUtils.clone.
  useEffect(() => {
    if (!girlModel || !animations?.length) return;

    const mixer = new THREE.AnimationMixer(girlModel);
    mixerRef.current = mixer;

    const actions = {};
    animations.forEach((clip) => {
      const action = mixer.clipAction(clip, girlModel);
      action.enabled = true;
      action.setEffectiveWeight(0);
      actions[clip.name] = action;
    });
    actionsRef.current = actions;

    const clipNames = animations.map((clip) => clip.name);
    girlModel.traverse((child) => {
      if (child.isBone && !child.userData.bindQuat) {
        child.userData.bindQuat = child.quaternion.clone();
      }
    });
    clipsRef.current = {
      idle:
        pickClip(clipNames, ["idel", "idle", "stand", "rest"]) ||
        pickClip(clipNames, ["wave"]) ||
        clipNames[0],
      walk:
        pickClip(clipNames, ["walk"], { exclude: ["back"] }) ||
        pickClip(clipNames, ["walk"]),
      run:
        pickClip(clipNames, ["run", "jog"], { exclude: ["back"] }) ||
        pickClip(clipNames, ["run"]),
      jump: pickClip(clipNames, ["jump"]),
      slide: pickClip(clipNames, ["slide", "crouch", "badjob"]),
    };

    // Start in idle immediately.
    const idleName = clipsRef.current.idle;
    const idleAction = idleName ? actions[idleName] : null;
    if (idleAction) {
      idleAction.reset();
      idleAction.setLoop(THREE.LoopRepeat, Infinity);
      idleAction.setEffectiveWeight(1);
      idleAction.setEffectiveTimeScale(1);
      idleAction.paused = false;
      idleAction.play();
      currentActionRef.current = idleAction;
      animModeRef.current = "idle";
    }

    return () => {
      mixer.stopAllAction();
      mixer.uncacheRoot(girlModel);
      mixerRef.current = null;
      actionsRef.current = {};
      currentActionRef.current = null;
      animModeRef.current = "";
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [girlModel, animations]);

  const switchAnim = (mode, clipName, { loop = true, timeScale = 1 } = {}) => {
    if (!clipName) return false;
    const actions = actionsRef.current;
    const next = actions?.[clipName];
    if (!next) return false;

    if (animModeRef.current === mode && currentActionRef.current === next) {
      next.enabled = true;
      next.paused = false;
      next.setEffectiveWeight(1);
      next.setEffectiveTimeScale(timeScale);
      if (!next.isRunning()) next.play();
      return true;
    }

    // Hard cut — crossFade often leaves a half-walk / half-idle mix that feels “off”.
    Object.values(actions).forEach((action) => {
      if (!action || action === next) return;
      action.stop();
      action.setEffectiveWeight(0);
      action.paused = true;
    });

    next.enabled = true;
    next.paused = false;
    next.setEffectiveWeight(1);
    next.setEffectiveTimeScale(timeScale);
    next.reset();
    next.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
    next.clampWhenFinished = !loop;
    next.play();

    currentActionRef.current = next;
    animModeRef.current = mode;
    return true;
  };

  const playIdlePose = () => {
    const clip = clipsRef.current.idle || clipsRef.current.walk;
    if (!clip) return;
    switchAnim("idle", clip, { loop: true });
  };

  const resolveGroundY = (worldX, worldZ) => {
    if (getGroundHeightProp) {
      const height = getGroundHeightProp(worldX, worldZ);
      if (Number.isFinite(height)) return height;
    }

    if (groundRef?.current) {
      const raycaster = new THREE.Raycaster(
        new THREE.Vector3(worldX, 1000, worldZ),
        new THREE.Vector3(0, -1, 0)
      );
      const hits = raycaster.intersectObject(groundRef.current, true);
      if (hits.length > 0) return hits[0].point.y;
    }

    return getSurfaceHeight(worldX, worldZ, pathWidth);
  };

  useEffect(() => {
    const state = movementRef.current;
    state.footOffset = footOffset;
    state.x = 0;
    state.z = 0;
    state.verticalVelocity = 0;
    state.grounded = true;
    state.y = resolveGroundY(0, 0);
    state.initialized = true;

    if (modelRootRef.current) {
      modelRootRef.current.position.set(0, state.y + footOffset, 0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [girlModel, footOffset]);

  useEffect(() => {
    const handleKeyDown = (event) => {
      const key = event.key.toLowerCase();

      if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(key)) {
        event.preventDefault();
      }

      const alreadyPressed = keysRef.current[key];
      keysRef.current[key] = true;
      if (alreadyPressed || disabled || rideRef?.current?.mounted) return;

      const state = movementRef.current;
      const keys = keysRef.current;
      const clips = clipsRef.current;

      if ((key === " " || key === "j") && state.grounded && !state.sliding) {
        let dirX = 0;
        let dirZ = 0;
        if (keys["arrowleft"]) dirX -= 1;
        if (keys["arrowright"]) dirX += 1;
        if (keys["arrowup"]) dirZ -= 1;
        if (keys["arrowdown"]) dirZ += 1;

        const hasArrow = dirX !== 0 || dirZ !== 0;
        const jumpHeight = hasArrow ? LONG_JUMP_HEIGHT : JUMP_HEIGHT;

        if (hasArrow) {
          const length = Math.hypot(dirX, dirZ);
          dirX /= length;
          dirZ /= length;
          state.facingAngle = Math.atan2(dirX, dirZ);
        } else {
          dirX = Math.sin(state.facingAngle);
          dirZ = Math.cos(state.facingAngle);
        }

        const mul = Math.max(0.35, Math.min(1.8, speedMultiplierRef?.current ?? 1));
        const isRunning = Boolean(keys["shift"]);
        const groundSpeed = (isRunning ? RUN_SPEED : WALK_SPEED) * mul;
        const jumpBoost = Math.max(
          groundSpeed,
          (hasArrow ? LONG_JUMP_BOOST : RUN_SPEED * 0.8) * mul
        );

        state.grounded = false;
        state.verticalVelocity = Math.sqrt(2 * GRAVITY * jumpHeight);
        state.airVelocityX = dirX * jumpBoost;
        state.airVelocityZ = dirZ * jumpBoost;

        switchAnim("jump", clips.jump || clips.walk, {
          loop: false,
          timeScale: 1.15,
        });
      }

      if (key === "control" && state.grounded && !state.sliding) {
        let dirX = 0;
        let dirZ = 0;
        if (keys["arrowleft"]) dirX -= 1;
        if (keys["arrowright"]) dirX += 1;
        if (keys["arrowup"]) dirZ -= 1;
        if (keys["arrowdown"]) dirZ += 1;

        if (dirX !== 0 || dirZ !== 0) {
          const length = Math.hypot(dirX, dirZ);
          dirX /= length;
          dirZ /= length;
          state.facingAngle = Math.atan2(dirX, dirZ);
        } else {
          dirX = Math.sin(state.facingAngle);
          dirZ = Math.cos(state.facingAngle);
        }

        const mul = Math.max(0.35, Math.min(1.8, speedMultiplierRef?.current ?? 1));
        state.sliding = true;
        state.airVelocityX = dirX * SLIDE_SPEED * mul;
        state.airVelocityZ = dirZ * SLIDE_SPEED * mul;
        slideTimerRef.current = SLIDE_DURATION;

        switchAnim("slide", clips.slide || clips.walk, {
          loop: !clips.slide,
          timeScale: 1.15,
        });
      }
    };

    const handleKeyUp = (event) => {
      keysRef.current[event.key.toLowerCase()] = false;
    };

    const handleBlur = () => {
      keysRef.current = {};
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    window.addEventListener("blur", handleBlur);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      window.removeEventListener("blur", handleBlur);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [disabled]);

  const bounceCooldownRef = useRef(0);

  const markCleared = (object, reason) => {
    if (!object?.id) return;
    if (!clearedObstacleIdsRef) return;
    if (clearedObstacleIdsRef.current.has(object.id)) return;
    clearedObstacleIdsRef.current.add(object.id);
    onObstacleClear?.(object, reason);
  };

  const canClearObstacle = (object, heightAboveGround, sliding, boosted, moving) => {
    const mode = object.clearMode ?? "block";
    if (mode === "pass" || mode === "soft" || mode === "bounce") return true;
    if (mode === "ring" && heightAboveGround >= JUMP_CLEAR_HEIGHT) {
      return true;
    }
    // Easier jump clear — mid-air always counts as clearing jumpables.
    if (
      mode === "jump" &&
      (heightAboveGround >= JUMP_CLEAR_HEIGHT ||
        heightAboveGround >= (object.clearHeight ?? 0.35) * 0.55)
    ) {
      return true;
    }
    if (mode === "slide" && sliding) return true;
    if (
      mode === "smash" &&
      (sliding || boosted || heightAboveGround > 0.15 || moving)
    ) {
      return true;
    }
    return false;
  };

  const getObstacles = () => {
    const side = obstacleCollisionPositionsRef?.current?.length
      ? obstacleCollisionPositionsRef.current
      : collisionObjects;
    const path = pathHazardCollisionRef?.current?.length
      ? pathHazardCollisionRef.current
      : [];
    return path.length ? [...side, ...path] : side;
  };

  const overlaps = (x, z, object) => {
    const halfWidth = object.halfWidth ?? 0.5;
    const halfDepth = object.halfDepth ?? 0.5;
    return (
      Math.abs(x - object.x) < halfWidth && Math.abs(z - object.z) < halfDepth
    );
  };

  const checkCollision = (
    x,
    z,
    heightAboveGround,
    sliding,
    boosted,
    moving,
    grounded = true
  ) => {
    // In the air: never freeze the jump arc against side props.
    if (!grounded || heightAboveGround > JUMP_CLEAR_HEIGHT) return null;

    for (const object of getObstacles()) {
      if (!object) continue;
      // Path hazards hurt on touch but must NOT wall-block.
      if (object.pathHazard) continue;
      if (clearedObstacleIdsRef?.current?.has(object.id)) continue;
      if (!overlaps(x, z, object)) continue;
      if (canClearObstacle(object, heightAboveGround, sliding, boosted, moving)) {
        continue;
      }
      return object;
    }
    return null;
  };

  const pushOutOfObstacle = (x, z, hit) => {
    if (!hit) return { x, z };
    const dx = x - hit.x;
    const dz = z - hit.z;
    const halfW = (hit.halfWidth ?? 0.5) + 0.12;
    const halfD = (hit.halfDepth ?? 0.5) + 0.12;
    const overlapX = halfW - Math.abs(dx);
    const overlapZ = halfD - Math.abs(dz);
    if (overlapX < 0 || overlapZ < 0) return { x, z };

    // Prefer sliding past along the trail (−Z) so you never pin on the path.
    if (hit.pathHazard) {
      return { x, z: hit.z - halfD - 0.15 };
    }

    if (overlapX < overlapZ) {
      return { x: hit.x + Math.sign(dx || 1) * halfW, z };
    }
    return { x, z: hit.z + Math.sign(dz || -1) * halfD };
  };

  useFrame((_, delta) => {
    const modelRoot = modelRootRef.current;
    const state = movementRef.current;
    if (!modelRoot || !state.initialized) return;

    const dt = Math.min(delta, 0.05);

    invulnTimerRef.current = Math.max(0, invulnTimerRef.current - dt);
    knockbackTimerRef.current = Math.max(0, knockbackTimerRef.current - dt);
    collisionCooldownRef.current = Math.max(0, collisionCooldownRef.current - dt);
    bounceCooldownRef.current = Math.max(0, bounceCooldownRef.current - dt);

    if (relocateRef?.current) {
      const spot = relocateRef.current;
      state.x = spot.x - (position[0] ?? 0);
      state.z = spot.z - (position[2] ?? 0);
      relocateRef.current = null;
    }

    if (disabled) {
      modelRoot.visible = false;
      playIdlePose();
      if (mixerRef.current) mixerRef.current.update(dt);
      return;
    }

    modelRoot.visible =
      invulnTimerRef.current <= 0 ||
      Math.floor(invulnTimerRef.current * 12) % 2 === 0;

    const keys = keysRef.current;
    const speedMul = Math.max(
      0.55,
      Math.min(1.8, speedMultiplierRef?.current ?? 1)
    );
    const walkSpeed = (speed || WALK_SPEED) * speedMul;
    const runSpeed = RUN_SPEED * speedMul;
    const boosted = speedMul >= 1.2;

    // Walk only while an arrow key is held.
    let moveX = 0;
    let moveZ = 0;
    if (keys["arrowleft"]) moveX -= 1;
    if (keys["arrowright"]) moveX += 1;
    if (keys["arrowup"]) moveZ -= 1;
    if (keys["arrowdown"]) moveZ += 1;

    const riding = Boolean(rideRef?.current?.mounted);
    if (riding) {
      moveX = 0;
      moveZ = 0;
    }

    const moving = moveX !== 0 || moveZ !== 0;
    const running = moving && Boolean(keys["shift"]);

    if (moving) {
      const length = Math.hypot(moveX, moveZ);
      moveX /= length;
      moveZ /= length;
    }

    state.moving = moving;
    state.running = running;

    const parentWorldY = position[1] ?? 0;

    let groundedY =
      resolveGroundY(
        (position[0] ?? 0) + state.x,
        (position[2] ?? 0) + state.z
      ) - parentWorldY;

    if (!state.grounded) {
      state.verticalVelocity -= GRAVITY * dt;
      state.y += state.verticalVelocity * dt;

      if (state.y <= groundedY) {
        state.y = groundedY;
        state.verticalVelocity = 0;
        if (!moving) {
          state.airVelocityX = 0;
          state.airVelocityZ = 0;
        }
        state.grounded = true;
      }
    } else {
      state.y = groundedY;
      state.verticalVelocity = 0;
    }

    const heightAboveGround = Math.max(0, state.y - groundedY);
    const airborne = !state.grounded || heightAboveGround > 0.08;

    const oldX = state.x;
    const oldZ = state.z;
    let nextX = state.x;
    let nextZ = state.z;
    let stepSpeed = walkSpeed;

    if (knockbackTimerRef.current > 0) {
      nextX += state.airVelocityX * dt;
      nextZ += state.airVelocityZ * dt;
      if (moving) {
        nextX += moveX * walkSpeed * 0.8 * dt;
        nextZ += moveZ * walkSpeed * 0.8 * dt;
      }
      state.airVelocityX *= Math.exp(-6 * dt);
      state.airVelocityZ *= Math.exp(-6 * dt);
    } else if (state.sliding) {
      nextX += state.airVelocityX * dt;
      nextZ += state.airVelocityZ * dt;
      if (moving) {
        nextX += moveX * walkSpeed * 0.5 * dt;
        nextZ += moveZ * walkSpeed * 0.5 * dt;
      }
    } else if (!state.grounded) {
      nextX += state.airVelocityX * dt;
      nextZ += state.airVelocityZ * dt;
      if (moving) {
        const airSpeed = (running ? runSpeed : walkSpeed) * AIR_CONTROL;
        nextX += moveX * airSpeed * dt;
        nextZ += moveZ * airSpeed * dt;
        state.airVelocityX = THREE.MathUtils.lerp(
          state.airVelocityX,
          moveX * airSpeed,
          1 - Math.exp(-7 * dt)
        );
        state.airVelocityZ = THREE.MathUtils.lerp(
          state.airVelocityZ,
          moveZ * airSpeed,
          1 - Math.exp(-7 * dt)
        );
      } else {
        state.airVelocityX *= Math.exp(-0.2 * dt);
        state.airVelocityZ *= Math.exp(-0.2 * dt);
      }
    } else if (moving) {
      stepSpeed = running ? runSpeed : walkSpeed;
      nextX += moveX * stepSpeed * dt;
      nextZ += moveZ * stepSpeed * dt;
      state.airVelocityX = 0;
      state.airVelocityZ = 0;
    } else {
      state.airVelocityX = 0;
      state.airVelocityZ = 0;
    }

    // Interactive clears: jump / slide / smash / bounce / ring.
    for (const object of getObstacles()) {
      if (!object || clearedObstacleIdsRef?.current?.has(object.id)) continue;
      if (!overlaps(nextX, nextZ, object) && !overlaps(oldX, oldZ, object)) {
        continue;
      }

      if (
        object.clearMode === "bounce" &&
        overlaps(nextX, nextZ, object) &&
        bounceCooldownRef.current <= 0
      ) {
        state.grounded = false;
        state.verticalVelocity = Math.sqrt(2 * GRAVITY * 2.8);
        state.airVelocityX = moveX * walkSpeed * 0.9;
        state.airVelocityZ = (moveZ || -1) * walkSpeed * 1.1;
        bounceCooldownRef.current = 0.4;
        onObstacleClear?.(object, "bounce");
        continue;
      }

      if (
        object.clearMode === "ring" &&
        heightAboveGround >= (object.clearHeight ?? 0.3)
      ) {
        markCleared(object, "ring");
        continue;
      }

      if (
        object.clearMode === "jump" &&
        (airborne ||
          heightAboveGround >= JUMP_CLEAR_HEIGHT ||
          heightAboveGround >= (object.clearHeight ?? 0.35) * 0.55)
      ) {
        markCleared(object, "jump");
        continue;
      }

      if (object.clearMode === "slide" && state.sliding) {
        markCleared(object, "slide");
        continue;
      }

      if (
        object.smashable &&
        (state.sliding || boosted || heightAboveGround > 0.2 || moving)
      ) {
        markCleared(object, "smash");
        continue;
      }
    }

    // Path hazards: jump / slide to clear; touch = −life, then slip past (no pin).
    if (
      collisionCooldownRef.current <= 0 &&
      invulnTimerRef.current <= 0
    ) {
      for (const object of getObstacles()) {
        if (!object?.pathHazard) continue;
        if (clearedObstacleIdsRef?.current?.has(object.id)) continue;
        if (!overlaps(nextX, nextZ, object) && !overlaps(oldX, oldZ, object)) {
          continue;
        }
        if (object.clearMode === "slide" && state.sliding) {
          markCleared(object, "slide");
          continue;
        }
        const needJump = Math.min(
          object.clearHeight ?? 0.35,
          JUMP_CLEAR_HEIGHT + 0.12
        );
        if (
          object.clearMode !== "slide" &&
          (airborne || heightAboveGround >= needJump)
        ) {
          markCleared(object, "jump");
          continue;
        }

        // Nudge past along the trail — never pin mid-run / mid-jump.
        const halfD = (object.halfDepth ?? 0.35) + 0.25;
        nextZ = Math.min(nextZ, object.z - halfD);
        nextX = THREE.MathUtils.clamp(
          nextX,
          -pathWidth * 0.55,
          pathWidth * 0.55
        );

        state.airVelocityX = (nextX - object.x) * 1.5;
        state.airVelocityZ = -Math.max(KNOCKBACK_SPEED, walkSpeed * 0.85);
        knockbackTimerRef.current = 0.1;

        invulnTimerRef.current = INVULN_DURATION;
        collisionCooldownRef.current = 0.45;
        onCollision?.(object);
        onObstacleHit?.(object);
        break;
      }
    }

    // Solid props only block on the ground — never mid-jump.
    let hit = checkCollision(
      nextX,
      nextZ,
      heightAboveGround,
      state.sliding,
      boosted,
      moving,
      state.grounded && !airborne
    );

    if (hit) {
      const tryX = checkCollision(
        nextX,
        oldZ,
        heightAboveGround,
        state.sliding,
        boosted,
        moving,
        state.grounded && !airborne
      );
      const tryZ = checkCollision(
        oldX,
        nextZ,
        heightAboveGround,
        state.sliding,
        boosted,
        moving,
        state.grounded && !airborne
      );

      if (!tryX) {
        nextZ = oldZ;
      } else if (!tryZ) {
        nextX = oldX;
      } else {
        const escaped = pushOutOfObstacle(oldX, oldZ, hit);
        nextX = escaped.x;
        nextZ = escaped.z;

        if (!hit.noKnockback) {
          const awayX = oldX - hit.x;
          const awayZ = oldZ - hit.z;
          const awayLen = Math.hypot(awayX, awayZ) || 1;
          state.airVelocityX = (awayX / awayLen) * KNOCKBACK_SPEED;
          state.airVelocityZ = (awayZ / awayLen) * KNOCKBACK_SPEED;
          knockbackTimerRef.current = 0.12;
        }

        if (
          !hit.pathHazard &&
          (hit.damage ?? 1) > 0 &&
          collisionCooldownRef.current <= 0 &&
          invulnTimerRef.current <= 0
        ) {
          invulnTimerRef.current = INVULN_DURATION;
          onCollision?.(hit);
          onObstacleHit?.(hit);
          collisionCooldownRef.current = 0.45;
        }
      }
    }

    // Extra unstick pass — only when standing on the ground.
    if (state.grounded && !airborne) {
      hit = checkCollision(
        nextX,
        nextZ,
        heightAboveGround,
        state.sliding,
        boosted,
        moving,
        true
      );
      if (hit) {
        const escaped = pushOutOfObstacle(nextX, nextZ, hit);
        nextX = escaped.x;
        nextZ = escaped.z;
      }
    }

    if (!freeRoam) {
      const maxLane = pathWidth * 0.72;
      nextX = Math.max(-maxLane, Math.min(maxLane, nextX));
    }

    state.x = nextX;
    state.z = nextZ;

    const ride = rideRef?.current;
    if (ride?.mounted) {
      const back = 0.18;
      state.x = ride.x - Math.sin(ride.facing) * back - (position[0] ?? 0);
      state.z = ride.z - Math.cos(ride.facing) * back - (position[2] ?? 0);
      state.facingAngle = ride.facing ?? state.facingAngle;
      state.moving = (ride.speed || 0) > 0.25;
      state.running = false;
    }

    groundedY =
      resolveGroundY(
        (position[0] ?? 0) + state.x,
        (position[2] ?? 0) + state.z
      ) - parentWorldY;

    if (state.grounded) state.y = groundedY;
    if (ride?.mounted) state.y = groundedY + 0.08;

    if (moving && !state.sliding) {
      const desiredAngle = Math.atan2(moveX, moveZ);
      const difference = Math.atan2(
        Math.sin(desiredAngle - state.facingAngle),
        Math.cos(desiredAngle - state.facingAngle)
      );
      state.facingAngle +=
        difference * (1 - Math.exp(-ROTATION_SMOOTHING * dt));
    }

    modelRoot.rotation.y = state.facingAngle;

    const worldX = (position[0] ?? 0) + state.x;
    const worldZ = (position[2] ?? 0) + state.z;

    if (state.sliding) {
      slideTimerRef.current -= dt;
      const slideDamp = Math.exp(-0.9 * dt);
      state.airVelocityX *= slideDamp;
      state.airVelocityZ *= slideDamp;

      if (slideTimerRef.current <= 0) {
        state.sliding = false;
        state.airVelocityX = 0;
        state.airVelocityZ = 0;
      }
    }

    const slideDrop = state.sliding ? 0.28 * scale : 0;
    modelRoot.position.set(state.x, state.y + state.footOffset - slideDrop, state.z);

    if (playerPositionRef?.current) {
      playerPositionRef.current.set(worldX, parentWorldY + state.y, worldZ);
      playerPositionRef.current.facing = state.facingAngle;
    }

    // Drive mixer ourselves (required with manual AnimationMixer).
    if (mixerRef.current && !ride?.mounted) {
      mixerRef.current.timeScale = 1;
      mixerRef.current.update(dt);
    }

    // Idle until arrows are pressed — walk/run only on input.
    const clips = clipsRef.current;
    if (!state.grounded) {
      switchAnim("jump", clips.jump || clips.walk, {
        loop: false,
        timeScale: 1.15,
      });
    } else if (state.sliding) {
      switchAnim("slide", clips.slide || clips.walk, {
        loop: !clips.slide,
        timeScale: 1.15,
      });
    } else if (ride?.mounted) {
      playIdlePose();
    } else if (moving) {
      const stride = running ? 4.4 : 2.2;
      const pace = Math.max(0.85, Math.min(1.25, stepSpeed / stride));
      switchAnim(
        running ? "run" : "walk",
        running ? clips.run || clips.walk : clips.walk || clips.run,
        { loop: true, timeScale: pace }
      );
    } else {
      playIdlePose();
    }

    if (ride?.mounted) poseOnSaddle(modelRoot, ride.anchors);

    if (cameraFollow) {
      const controls = orbitRef?.current;
      const focus = cameraTargetRef.current.set(
        worldX,
        parentWorldY + state.y + CAMERA_LOOK_HEIGHT,
        worldZ
      );

      if (controls) {
        if (!orbitFocusRef.current) {
          camera.position.set(
            worldX,
            parentWorldY + state.y + CAMERA_HEIGHT,
            worldZ + CAMERA_DISTANCE
          );
          controls.target.copy(focus);
          orbitFocusRef.current = focus.clone();
        } else {
          focusShift.copy(focus).sub(orbitFocusRef.current);
          controls.target.add(focusShift);
          camera.position.add(focusShift);
          orbitFocusRef.current.copy(focus);
        }
        controls.update();
      }
    }
  });

  return (
    <group position={position}>
      <primitive
        ref={modelRootRef}
        object={girlModel}
        dispose={null}
      />
    </group>
  );
}

useGLTF.preload(MODEL_PATH);
