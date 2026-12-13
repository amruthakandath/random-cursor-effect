import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { getGroundHeight } from "../utils/terrain";
import { fieldLight } from "../utils/torch.js";

const pointerBrush = {
  inside: false,
  x: 0,
  y: 0,
  z: 0,
  strength: 0,
};
const brushRay = new THREE.Raycaster();
const brushPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const brushHit = new THREE.Vector3();
const brushNdc = new THREE.Vector2();
let brushStamp = -1;
let brushListening = false;

function ensureBrushListeners() {
  if (brushListening) return;
  brushListening = true;
  const place = (event) => {
    pointerBrush.clientX = event.clientX;
    pointerBrush.clientY = event.clientY;
    pointerBrush.inside = true;
  };
  window.addEventListener("pointermove", place);
  window.addEventListener("pointerdown", place);
  document.addEventListener("pointerleave", () => {
    pointerBrush.inside = false;
  });
}

function updatePointerBrush(state) {
  if (brushStamp === state.clock.elapsedTime) return;
  brushStamp = state.clock.elapsedTime;
  ensureBrushListeners();

  if (!pointerBrush.inside || pointerBrush.clientX == null) {
    pointerBrush.strength = 0;
    return;
  }

  const rect = state.gl.domElement.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) {
    pointerBrush.strength = 0;
    return;
  }

  brushNdc.set(
    ((pointerBrush.clientX - rect.left) / rect.width) * 2 - 1,
    -(((pointerBrush.clientY - rect.top) / rect.height) * 2 - 1)
  );
  if (brushNdc.x < -1.2 || brushNdc.x > 1.2 || brushNdc.y < -1.2 || brushNdc.y > 1.2) {
    pointerBrush.strength = 0;
    return;
  }

  brushRay.setFromCamera(brushNdc, state.camera);
  brushPlane.constant = 0;
  if (!brushRay.ray.intersectPlane(brushPlane, brushHit)) {
    pointerBrush.strength = 0;
    return;
  }

  const groundY = getGroundHeight(brushHit.x, brushHit.z);
  brushPlane.constant = -groundY;
  if (!brushRay.ray.intersectPlane(brushPlane, brushHit)) {
    pointerBrush.strength = 0;
    return;
  }

  pointerBrush.x = brushHit.x;
  pointerBrush.y = brushHit.y;
  pointerBrush.z = brushHit.z;
  pointerBrush.strength = 1;
}
const PLAYER_BEND_RADIUS = 0.7;
const PLAYER_BEND_STRENGTH = 0.38;
const PATH_EDGE_MARGIN = 0.55;

function createGrassGeometry({
  bladeCount = 5,
  segments = 4,
  width0 = 0.028,
  width1 = 0.008,
  spread0 = 0.14,
  spread1 = 0.06,
  cross = false,
} = {}) {
  const positions = [];
  const indices = [];
  const heights = [];
  const variations = [];
  const colors = [];

  const root = [0.015, 0.07, 0.02];
  const tips = [
    [0.04, 0.16, 0.045],
    [0.07, 0.22, 0.055],
    [0.03, 0.13, 0.035],
  ];

  for (let blade = 0; blade < bladeCount; blade++) {
    const angle = cross
      ? (blade * Math.PI) / bladeCount
      : (blade / bladeCount) * Math.PI * 2 + (blade % 2) * 0.18;
    const height = 0.62 + (blade % 3) * 0.1;
    const width = width0 + (blade % 2) * width1;
    const lean = ((blade % 3) - 1) * 0.04;
    const spread = spread0 + (blade % 3) * spread1;
    const baseX = Math.cos(angle) * spread;
    const baseZ = Math.sin(angle) * spread;
    const startIndex = positions.length / 3;

    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const halfWidth = width * Math.pow(1 - t, 1.15);
      const curve = t * t * lean;

      const centerX = baseX + Math.cos(angle) * curve;
      const centerZ = baseZ + Math.sin(angle) * curve;
      const sideX = -Math.sin(angle);
      const sideZ = Math.cos(angle);
      const tip = tips[blade % tips.length];
      const r = root[0] + (tip[0] - root[0]) * t;
      const g = root[1] + (tip[1] - root[1]) * t;
      const b = root[2] + (tip[2] - root[2]) * t;

      positions.push(
        centerX - sideX * halfWidth,
        t * height,
        centerZ - sideZ * halfWidth,
        centerX + sideX * halfWidth,
        t * height,
        centerZ + sideZ * halfWidth
      );

      heights.push(t, t);
      variations.push(blade / bladeCount, blade / bladeCount);
      colors.push(r, g, b, r, g, b);

      if (i < segments) {
        const a = startIndex + i * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;

        indices.push(a, c, b, b, c, d);
      }
    }
  }

  const geometry = new THREE.BufferGeometry();

  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(positions, 3)
  );

  geometry.setAttribute(
    "aHeight",
    new THREE.Float32BufferAttribute(heights, 1)
  );

  geometry.setAttribute(
    "aVariation",
    new THREE.Float32BufferAttribute(variations, 1)
  );

  geometry.setAttribute(
    "aColor",
    new THREE.Float32BufferAttribute(colors, 3)
  );

  geometry.setIndex(indices);
  geometry.computeVertexNormals();

  return geometry;
}

const nearGeometry = createGrassGeometry({
  bladeCount: 5,
  segments: 4,
  width0: 0.036,
  width1: 0.011,
  spread0: 0.22,
  spread1: 0.08,
});

const vertexShader = `
  #include <common>
  #include <fog_pars_vertex>

  uniform float uTime;
  uniform float uWindStrength;
  uniform float uWindSpeed;
  uniform float uBendStrength;

  uniform vec3 uPlayerPosition;
  uniform vec2 uPlayerVelocity;
  uniform float uPlayerBendRadius;
  uniform float uPlayerBendStrength;
  uniform vec3 uPointerPosition;
  uniform float uPointerStrength;

  attribute float aHeight;
  attribute float aVariation;
  attribute vec3 aColor;

  varying float vHeight;
  varying float vVariation;
  varying vec3 vNormal;
  varying float vDistFade;
  varying float vPatch;
  varying vec3 vColor;
  varying vec3 vWorld;

  void main() {
    vec3 p = position;
    float tip = pow(aHeight, 2.2);

    float phase = aVariation * 6.28318;

    float wind = sin(
      uTime * uWindSpeed * 0.32 +
      phase +
      instanceMatrix[3][0] * 0.28
    );

    float gust = sin(
      uTime * uWindSpeed * 0.14 +
      instanceMatrix[3][2] * 0.16
    );

    p.x += tip * uWindStrength * wind * uBendStrength * 0.18;
    p.z += tip * uWindStrength * gust * uBendStrength * 0.08;

    vec4 instanceWorldPosition =
      modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);

    vec2 grassWorldXZ = instanceWorldPosition.xz;
    vec2 playerWorldXZ = uPlayerPosition.xz;
    vec2 awayFromPlayer = grassWorldXZ - playerWorldXZ;
    float distanceToPlayer = length(awayFromPlayer);

    vDistFade = 1.0;

    float speed = length(uPlayerVelocity);
    float moving = smoothstep(0.2, 1.3, speed);
    float playerRadius = mix(0.62, 1.35, moving);
    float playerInfluence = 1.0 - smoothstep(0.1, playerRadius, distanceToPlayer);
    playerInfluence = playerInfluence * playerInfluence;

    vec2 pushDirection = vec2(0.0);

    if (distanceToPlayer > 0.001) {
      pushDirection = awayFromPlayer / distanceToPlayer;
    }

    if (speed > 0.08) {
      vec2 moveDir = uPlayerVelocity / speed;
      vec2 side = vec2(-moveDir.y, moveDir.x);
      float sideSign = sign(dot(awayFromPlayer, side));
      if (abs(sideSign) < 0.001) sideSign = 1.0;
      pushDirection = normalize(pushDirection * 0.55 + side * sideSign * 0.45);
    }

    float lean = playerInfluence * tip * mix(0.16, 0.48, moving);

    p.x += pushDirection.x * lean;
    p.z += pushDirection.y * lean;

    vec2 awayFromPointer = grassWorldXZ - uPointerPosition.xz;
    float distanceToPointer = length(awayFromPointer);
    float pointerInfluence = 1.0 - smoothstep(0.08, 1.15, distanceToPointer);
    pointerInfluence = pointerInfluence * pointerInfluence * uPointerStrength;

    vec2 pointerPush = vec2(0.0);
    if (distanceToPointer > 0.001) {
      pointerPush = awayFromPointer / distanceToPointer;
    }

    p.x += pointerPush.x * pointerInfluence * tip * 0.4;
    p.z += pointerPush.y * pointerInfluence * tip * 0.4;

    vec4 worldPosition =
      modelMatrix * instanceMatrix * vec4(p, 1.0);

    vec4 mvPosition = viewMatrix * worldPosition;

    vHeight = aHeight;
    vVariation = aVariation;
    vPatch = sin(grassWorldXZ.x * 0.11) * cos(grassWorldXZ.y * 0.08);

    vec3 clumpTint = vec3(1.0);
    #ifdef USE_INSTANCING_COLOR
      clumpTint = instanceColor;
    #endif
    vColor = aColor * clumpTint;
    vWorld = worldPosition.xyz;

    vNormal = normalize(
      mat3(viewMatrix * modelMatrix * instanceMatrix) * normal
    );

    gl_Position = projectionMatrix * mvPosition;

    #include <fog_vertex>
  }
`;

const fragmentShader = `
  #include <common>
  #include <fog_pars_fragment>

  varying float vHeight;
  varying float vVariation;
  varying vec3 vNormal;
  varying float vDistFade;
  varying float vPatch;
  varying vec3 vColor;
  varying vec3 vWorld;
  uniform float uNight;
  uniform vec3 uLightDir;
  uniform float uFill;
  uniform float uKey;
  uniform float uWarm;

  void main() {
    if (vDistFade < 0.02) discard;

    vec3 color = vColor;
    color *= 0.9 + vVariation * 0.18;
    color *= 0.92 + vPatch * 0.1;

    vec3 lightDirection = normalize(uLightDir);

    float diffuse = max(
      dot(normalize(vNormal), lightDirection),
      0.0
    );

    float lighting = uFill + diffuse * uKey;
    lighting *= mix(1.0, 0.4, uNight);
    vec3 moonlit = vec3(color.r * 0.5, color.g * 0.82, color.b * 0.65 + 0.012);
    color = mix(color, moonlit, uNight);
    vec3 sunset = vec3(color.r * 1.16 + 0.035, color.g * 0.86, color.b * 0.52);
    color = mix(color, sunset, uWarm * 0.46);

    gl_FragColor = vec4(color * lighting, 1.0);

    #include <fog_fragment>
  }
`;

export default function Grass({
  density = 0.75,
  bladeHeight = 0.95,
  bladeWidth = 0.23,
  windStrength = 0.45,
  windSpeed = 0.8,
  bendStrength = 1,
  areaSize = 60,
  tileOffset = [0, 0],
  worldOrigin = null,
  visible = true,
  showGrass = true,
  treePositions = [],
  treeClearRadius = 2.4,
  pathWidth = 8,
  playerPositionRef,
  level = "near",
  isNight = false,
}) {
  const meshRefs = useRef([]);

  const geometry = nearGeometry;

  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: THREE.UniformsUtils.merge([
          THREE.UniformsLib.fog,
          {
            uTime: { value: 0 },
            uWindStrength: { value: windStrength },
            uWindSpeed: { value: windSpeed },
            uBendStrength: { value: bendStrength },
            uPlayerPosition: {
              value: new THREE.Vector3(0, 0, 0),
            },
            uPlayerVelocity: {
              value: new THREE.Vector2(0, 0),
            },
            uPlayerBendRadius: {
              value: PLAYER_BEND_RADIUS,
            },
            uPlayerBendStrength: {
              value: PLAYER_BEND_STRENGTH,
            },
            uPointerPosition: {
              value: new THREE.Vector3(),
            },
            uPointerStrength: {
              value: 0,
            },
            uNight: {
              value: 0,
            },
            uLightDir: {
              value: new THREE.Vector3(-0.4, 0.9, 0.35),
            },
            uFill: {
              value: 0.72,
            },
            uKey: {
              value: 0.4,
            },
            uWarm: {
              value: 0,
            },
          },
        ]),
        vertexShader,
        fragmentShader,
        side: THREE.DoubleSide,
        fog: true,
      }),
    []
  );

  const lastPlayerPos = useRef(new THREE.Vector3(0, 0, 0));

  const chunks = useMemo(() => {
    const [meshOffsetX, meshOffsetZ] = tileOffset;
    const originX = worldOrigin?.[0] ?? meshOffsetX;
    const originZ = worldOrigin?.[1] ?? meshOffsetZ;
    const near = true;
    const divisions = 1;
    const chunkSize = areaSize / divisions;
    const cap = 12000;
    const densityMul = 1.45;

    let seed =
      Math.abs(Math.floor(originX * 92821 + originZ * 68917)) +
      (near ? 12345 : 54321);

    function random() {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    }

    const halfPathWidth =
      pathWidth > 0 ? pathWidth / 2 + PATH_EDGE_MARGIN : -1;

    const built = [];

    for (let cz = 0; cz < divisions; cz++) {
      for (let cx = 0; cx < divisions; cx++) {
        const list = [];
        const x0 = -areaSize / 2 + cx * chunkSize;
        const z0 = -areaSize / 2 + cz * chunkSize;
        const span = chunkSize;
        const count = Math.min(
          cap,
          Math.floor(chunkSize * chunkSize * density * densityMul)
        );

        for (let i = 0; i < count; i++) {
          const x = x0 + random() * span;
          const z = z0 + random() * span;

          const worldX = originX + x;
          const worldZ = originZ + z;

          if (halfPathWidth > 0 && Math.abs(worldX) < halfPathWidth) {
            continue;
          }

          const nearTree = treePositions.some((tree) => {
            const tx = Array.isArray(tree) ? tree[0] : tree.x;
            const tz = Array.isArray(tree)
              ? tree.length > 2
                ? tree[2]
                : tree[1]
              : tree.z;

            return Math.hypot(x - tx, z - tz) < treeClearRadius;
          });

          if (nearTree) continue;

          list.push({
            x,
            z,
            y: getGroundHeight(worldX, worldZ) + 0.01,
            rotation: random() * Math.PI * 2,
            scaleX: 0.75 + random() * 0.55,
            scaleY: bladeHeight * (0.7 + random() * 0.4),
            scaleZ: 0.75 + random() * 0.55,
          });
        }

        built.push(list);
      }
    }

    return built;
  }, [
    density,
    areaSize,
    tileOffset[0],
    tileOffset[1],
    worldOrigin?.[0],
    worldOrigin?.[1],
    treePositions,
    treeClearRadius,
    bladeHeight,
    pathWidth,
    level,
  ]);

  useEffect(() => {
    material.uniforms.uBendStrength.value = bendStrength;
  }, [material, bendStrength]);

  useEffect(() => {
    const dummy = new THREE.Object3D();
    const tint = new THREE.Color();
    const cover = 0.85 + Math.min(bladeWidth, 0.2) * 0.4;

    chunks.forEach((instances, chunkIndex) => {
      const mesh = meshRefs.current[chunkIndex];
      if (!mesh || instances.length === 0) return;

      if (!mesh.instanceColor || mesh.instanceColor.count !== instances.length) {
        mesh.instanceColor = new THREE.InstancedBufferAttribute(
          new Float32Array(instances.length * 3),
          3
        );
      }

      instances.forEach((item, index) => {
        dummy.position.set(item.x, item.y, item.z);
        dummy.rotation.set(0, item.rotation, 0);
        dummy.scale.set(item.scaleX * cover, item.scaleY, item.scaleZ * cover);
        dummy.updateMatrix();
        mesh.setMatrixAt(index, dummy.matrix);

        const n =
          Math.abs(Math.sin(item.x * 12.9898 + item.z * 78.233) * 43758.5453) %
          1;
        if (n < 0.45) tint.setRGB(0.72, 0.9, 0.68);
        else if (n < 0.8) tint.setRGB(0.9, 1.0, 0.82);
        else tint.setRGB(0.58, 0.82, 0.58);
        mesh.setColorAt(index, tint);
      });

      mesh.instanceColor.needsUpdate = true;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      if (mesh.boundingSphere) mesh.boundingSphere.radius += 4;
      mesh.frustumCulled = false;
    });
  }, [chunks, bladeWidth, level]);

  useFrame((state, delta) => {
    const ease = 1 - Math.exp(-delta * 1.65);
    material.uniforms.uWindStrength.value +=
      (windStrength - material.uniforms.uWindStrength.value) * ease;
    material.uniforms.uWindSpeed.value +=
      (windSpeed - material.uniforms.uWindSpeed.value) * ease;
    const nightTarget = isNight ? 1 : 0;
    material.uniforms.uNight.value +=
      (nightTarget - material.uniforms.uNight.value) * ease;
    material.uniforms.uTime.value += delta;
    updatePointerBrush(state);
    material.uniforms.uPointerPosition.value.set(
      pointerBrush.x,
      pointerBrush.y,
      pointerBrush.z
    );
    material.uniforms.uPointerStrength.value = pointerBrush.strength;

    const player = playerPositionRef?.current;

    if (player) {
      const vel = material.uniforms.uPlayerVelocity.value;
      const dt = Math.max(delta, 0.0001);

      vel.set(
        (player.x - lastPlayerPos.current.x) / dt,
        (player.z - lastPlayerPos.current.z) / dt
      );

      const speed = Math.hypot(vel.x, vel.y);
      if (speed > 12) {
        vel.multiplyScalar(12 / speed);
      }

      material.uniforms.uPlayerPosition.value.copy(player);
      lastPlayerPos.current.copy(player);
    }

    material.uniforms.uLightDir.value.set(fieldLight.x, fieldLight.y, fieldLight.z);
    material.uniforms.uFill.value = fieldLight.fill;
    material.uniforms.uKey.value = fieldLight.key;
    material.uniforms.uWarm.value = fieldLight.warm;
  });

  useEffect(() => {
    return () => {
      material.dispose();
    };
  }, [material]);

  if (!visible || !showGrass || chunks.every((list) => list.length === 0)) {
    return null;
  }

  return (
    <group position={[tileOffset[0], 0, tileOffset[1]]}>
      {chunks.map((instances, index) =>
        instances.length === 0 ? null : (
          <instancedMesh
            key={index}
            ref={(node) => {
              meshRefs.current[index] = node;
            }}
            args={[geometry, material, instances.length]}
            frustumCulled={false}
            castShadow={false}
            receiveShadow={false}
          />
        )
      )}
    </group>
  );
}
