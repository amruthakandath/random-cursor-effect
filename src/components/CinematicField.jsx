import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import {
  EffectComposer,
  Bloom,
  Vignette,
} from "@react-three/postprocessing";
import * as THREE from "three";
import { Butterflies } from "./Butterflies.jsx";

export const MOODS = [
  {
    id: "dawn",
    label: "Dawn",
    sky: "#c46a48",
    skyTop: "#2c3f66",
    skyHorizon: "#e88958",
    fog: "#e8a878",
    fogNear: 90,
    fogFar: 480,
    skyDome: true,
    turbidity: 8,
    rayleigh: 2.4,
    sun: "#ffc56a",
    sunIntensity: 0.82,
    sunHeight: 2.4,
    sunX: -16,
    sunZ: -28,
    sunDisc: false,
    ambient: "#ffd7a8",
    ambientIntensity: 0.09,
    hemiSky: "#ffb089",
    hemiGround: "#3a2a22",
    hemiIntensity: 0.05,
    fill: "#ffc4d8",
    fillIntensity: 0.03,
    exposure: 0.78,
    windStrength: 0.85,
    windSpeed: 1.15,
    night: false,
    bloom: 0.22,
    vignette: 0.42,
    mist: 0.06,
    rain: false,
    mote: "#ffe7bf",
    moteSize: 0.045,
    mountain: "#c4846a",
  },
  {
    id: "day",
    label: "Day",
    sky: "#d7e7c4",
    skyTop: "#8eb6dc",
    skyHorizon: "#d5e4be",
    fog: "#d5c7a4",
    fogNear: 90,
    fogFar: 480,
    skyDome: true,
    turbidity: 4.5,
    rayleigh: 2.1,
    sun: "#ffe2b8",
    sunIntensity: 0.75,
    sunHeight: 11,
    sunX: -16,
    sunZ: -8,
    sunDisc: false,
    ambient: "#fff6ea",
    ambientIntensity: 0.34,
    hemiSky: "#fff0d8",
    hemiGround: "#8d9a72",
    hemiIntensity: 0.4,
    fill: "#fff8ee",
    fillIntensity: 0.14,
    exposure: 1.05,
    windStrength: 0.45,
    windSpeed: 0.9,
    night: false,
    bloom: 0.06,
    vignette: 0.32,
    mist: 0.04,
    rain: false,
    mote: "#ffe1a3",
    moteSize: 0.05,
    mountain: "#8ea4b4",
  },
  {
    id: "mist",
    label: "Mist",
    sky: "#e4e8e3",
    skyTop: "#dde3de",
    skyHorizon: "#e8ece7",
    fog: "#e6ebe6",
    fogNear: 16,
    fogFar: 58,
    skyDome: true,
    turbidity: 6,
    rayleigh: 2,
    sun: "#f4f7f5",
    sunIntensity: 0.35,
    sunHeight: 14,
    sunX: -16,
    sunZ: -8,
    sunDisc: false,
    ambient: "#f3f7f2",
    ambientIntensity: 0.4,
    hemiSky: "#e7f2ea",
    hemiGround: "#8d9a72",
    hemiIntensity: 0.42,
    fill: "#f7faf6",
    fillIntensity: 0.1,
    exposure: 0.98,
    windStrength: 0.22,
    windSpeed: 0.5,
    night: false,
    bloom: 0.16,
    vignette: 0.38,
    mist: 0.34,
    rain: false,
    mote: "#f4f7f2",
    moteSize: 0.05,
    mountain: "#c5d2d4",
  },
  {
    id: "night",
    label: "Night",
    sky: "#070b16",
    skyTop: "#04060f",
    skyHorizon: "#141a30",
    fog: "#101628",
    fogNear: 90,
    fogFar: 480,
    skyDome: false,
    turbidity: 2,
    rayleigh: 0.4,
    sun: "#b7cff8",
    sunIntensity: 0.55,
    sunHeight: 18,
    sunX: 8,
    sunZ: -26,
    sunDisc: false,
    ambient: "#9eb6f0",
    ambientIntensity: 0.1,
    hemiSky: "#8eaaea",
    hemiGround: "#070c0a",
    hemiIntensity: 0.09,
    fill: "#8aa4e8",
    fillIntensity: 0.06,
    exposure: 0.7,
    windStrength: 0.2,
    windSpeed: 0.35,
    night: true,
    particles: true,
    bloom: 0.55,
    vignette: 0.72,
    mist: 0.02,
    rain: false,
    mote: "#e8ff9a",
    moteSize: 0.2,
    mountain: "#243044",
  },
];

export function getMood(id) {
  const key = id === "golden" || id === "clear" ? "day" : id === "dusk" ? "night" : id;
  return MOODS.find((mood) => mood.id === key) ?? MOODS.find((mood) => mood.id === "day");
}

function createRange(radius, heightScale, seed) {
  const segments = 180;
  const positions = [];
  const indices = [];

  for (let i = 0; i <= segments; i++) {
    const angle = (i / segments) * Math.PI * 2;
    const ridge =
      Math.pow(Math.abs(Math.sin(angle * 3 + seed)), 1.4) * 0.55 +
      Math.pow(Math.abs(Math.sin(angle * 8 + seed * 1.7)), 2.2) * 0.45;
    const height = (3 + ridge * 14) * heightScale;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const foot = radius - 18;
    const crest = radius + 4;
    positions.push(cos * foot, -2, sin * foot);
    positions.push(cos * ((foot + crest) * 0.5), height * 0.45, sin * ((foot + crest) * 0.5));
    positions.push(cos * crest, height, sin * crest);
  }

  for (let i = 0; i < segments; i++) {
    const base = i * 3;
    indices.push(
      base, base + 1, base + 3,
      base + 1, base + 4, base + 3,
      base + 1, base + 2, base + 4,
      base + 2, base + 5, base + 4
    );
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

const nearRange = createRange(280, 0.7, 0.4);
const farRange = createRange(390, 0.45, 1.8);
const DAY_FOG = ["#e6ebe6", 16, 58];

const moodEase = (delta) => 1 - Math.exp(-delta * 1.65);
const moodTint = new THREE.Color();

function DistantMountains({ mood, anchorRef }) {
  const groupRef = useRef();
  const farMat = useRef();
  const nearMat = useRef();

  useFrame((_, delta) => {
    const anchor = anchorRef?.current;
    if (groupRef.current && anchor) {
      groupRef.current.position.set(anchor.x, 0, anchor.z);
    }
    const t = moodEase(delta);
    const nightGlow = mood.night ? 1 : 0;
    if (farMat.current) {
      farMat.current.color.lerp(moodTint.set(mood.fog), t);
      farMat.current.emissive.lerp(moodTint.set(mood.mountain), t);
      farMat.current.emissiveIntensity += (0.08 + nightGlow * 0.14 - farMat.current.emissiveIntensity) * t;
      farMat.current.opacity += ((mood.id === "mist" ? 0 : 1) - farMat.current.opacity) * t;
    }
    if (nearMat.current) {
      nearMat.current.color.lerp(moodTint.set(mood.mountain), t);
      nearMat.current.emissive.lerp(moodTint.set(mood.mountain), t);
      nearMat.current.emissiveIntensity += (0.04 + nightGlow * 0.12 - nearMat.current.emissiveIntensity) * t;
      nearMat.current.opacity += ((mood.id === "mist" ? 0 : 1) - nearMat.current.opacity) * t;
    }
  });

  return (
    <group ref={groupRef}>
      <mesh geometry={farRange} frustumCulled={false}>
        <meshStandardMaterial
          ref={farMat}
          color="#d5c7a4"
          roughness={1}
          metalness={0}
          side={THREE.DoubleSide}
          emissive="#8ea4b4"
          emissiveIntensity={0.08}
          transparent
          opacity={0}
        />
      </mesh>
      <mesh geometry={nearRange} frustumCulled={false}>
        <meshStandardMaterial
          ref={nearMat}
          color="#8ea4b4"
          roughness={1}
          metalness={0}
          side={THREE.DoubleSide}
          emissive="#8ea4b4"
          emissiveIntensity={0.04}
          transparent
          opacity={0}
        />
      </mesh>
    </group>
  );
}

const mistVertex = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const mistFragment = `
  uniform float uTime;
  uniform vec3 uColor;
  uniform float uOpacity;
  varying vec2 vUv;

  void main() {
    vec2 uv = vUv * vec2(2.4, 1.6) + vec2(uTime * 0.015, uTime * 0.008);
    float n = sin(uv.x * 6.0 + uTime * 0.12) * sin(uv.y * 4.0 - uTime * 0.08);
    n = n * 0.5 + 0.5;
    float band = smoothstep(0.2, 0.65, n);
    float edge = smoothstep(0.0, 0.08, vUv.x) * smoothstep(1.0, 0.92, vUv.x);
    edge *= smoothstep(0.0, 0.06, vUv.y) * smoothstep(1.0, 0.9, vUv.y);
    gl_FragColor = vec4(uColor, band * edge * uOpacity);
  }
`;

function SunDisc({ mood, anchorRef }) {
  const ref = useRef();

  useFrame(() => {
    const mesh = ref.current;
    const anchor = anchorRef.current;
    if (!mesh || !anchor) return;
    mesh.visible = mood.sunDisc;
    mesh.scale.setScalar(mood.id === "night" ? 0.48 : 2.6);
    mesh.position.set(
      anchor.x + mood.sunX * 2.4,
      anchor.y + mood.sunHeight * 0.9,
      anchor.z + mood.sunZ * 2.4
    );
  });

  return (
    <mesh ref={ref}>
      <sphereGeometry args={[1.35, 18, 18]} />
      <meshBasicMaterial color={mood.sun} toneMapped={false} />
    </mesh>
  );
}

function MistSheets({ mood, anchorRef }) {
  const group = useRef();
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        uniforms: {
          uTime: { value: 0 },
          uColor: { value: new THREE.Color(mood.fog) },
          uOpacity: { value: mood.mist },
        },
        vertexShader: mistVertex,
        fragmentShader: mistFragment,
      }),
    []
  );

  useEffect(() => () => material.dispose(), [material]);

  useFrame(({ clock }, delta) => {
    const anchor = anchorRef?.current;
    if (group.current && anchor) group.current.position.set(anchor.x, 0, anchor.z);
    const t = moodEase(delta);
    material.uniforms.uColor.value.lerp(moodTint.set(mood.fog), t);
    const haze = mood.mist * 0.1;
    material.uniforms.uOpacity.value += (haze - material.uniforms.uOpacity.value) * t;
    material.uniforms.uTime.value = clock.elapsedTime;
  });

  return (
    <group ref={group}>
      {[
        [0, 0.3, -40, 90, 80],
      ].map(([x, y, z, w, h], index) => (
        <mesh
          key={index}
          position={[x, y, z]}
          rotation={[-Math.PI / 2, 0, index * 0.15]}
          frustumCulled={false}
          material={material}
        >
          <planeGeometry args={[w, h]} />
        </mesh>
      ))}
    </group>
  );
}

function FieldMotes({ mood, anchorRef }) {
  const count = 150;
  const positions = useMemo(() => {
    const data = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      data[i * 3] = (Math.random() - 0.5) * 26;
      data[i * 3 + 1] = 0.3 + Math.random() * 3.2;
      data[i * 3 + 2] = (Math.random() - 0.5) * 26;
    }
    return data;
  }, []);
  const ref = useRef();

  useFrame(({ clock }) => {
    const points = ref.current;
    const anchor = anchorRef.current;
    if (!points || !anchor) return;
    points.position.set(anchor.x, anchor.y, anchor.z);
    const pulse = mood.night
      ? 0.35 + Math.abs(Math.sin(clock.elapsedTime * 2.4)) * 0.65
      : 0.7;
    points.material.opacity = pulse;
    points.material.size = mood.moteSize;
    points.material.color.set(mood.mote);
  });

  return (
    <points ref={ref} frustumCulled={false}>
      <bufferGeometry>
        <bufferAttribute
          attach="attributes-position"
          count={positions.length / 3}
          array={positions}
          itemSize={3}
        />
      </bufferGeometry>
      <pointsMaterial
        color={mood.mote}
        size={mood.moteSize}
        transparent
        opacity={0.75}
        depthWrite={false}
        toneMapped={!mood.night}
        sizeAttenuation
      />
    </points>
  );
}

function createFireflyTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const context = canvas.getContext("2d");
  const glow = context.createRadialGradient(32, 32, 0, 32, 32, 32);
  glow.addColorStop(0, "rgba(255,255,255,1)");
  glow.addColorStop(0.2, "rgba(255,255,255,0.85)");
  glow.addColorStop(0.45, "rgba(255,255,255,0.25)");
  glow.addColorStop(1, "rgba(255,255,255,0)");
  context.fillStyle = glow;
  context.fillRect(0, 0, 64, 64);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

const fireflyTexture = createFireflyTexture();

function NightParticles({ mood }) {
  const count = 28;
  const pointsRef = useRef();
  const seeds = useMemo(
    () =>
      Array.from({ length: count }, () => ({
        x: (Math.random() - 0.5) * 48,
        y: 0.7 + Math.random() * 1.5,
        z: (Math.random() - 0.5) * 48,
        phase: Math.random() * Math.PI * 2,
        drift: 0.22 + Math.random() * 0.28,
      })),
    []
  );
  const positions = useMemo(() => new Float32Array(count * 3), []);

  useFrame(({ clock }, delta) => {
    const points = pointsRef.current;
    if (!points) return;

    const time = clock.elapsedTime;
    const t = moodEase(delta);
    const show = mood.particles ? 0.82 : 0;
    points.material.opacity += (show - points.material.opacity) * t;
    points.material.size += ((mood.moteSize || 0.2) - points.material.size) * t;
    points.material.color.lerp(moodTint.set(mood.mote), t);
    points.visible = points.material.opacity > 0.02;
    if (!mood.particles && points.material.opacity < 0.02) return;

    seeds.forEach((seed, index) => {
      const x = seed.x + Math.sin(time * seed.drift + seed.phase) * 1.15;
      const y =
        seed.y + Math.sin(time * 0.85 + seed.phase) * 0.28;
      const z = seed.z + Math.cos(time * seed.drift * 0.8 + seed.phase) * 1.15;
      positions[index * 3] = x;
      positions[index * 3 + 1] = y;
      positions[index * 3 + 2] = z;
    });
    points.geometry.attributes.position.needsUpdate = true;
  });

  return (
    <points ref={pointsRef} frustumCulled={false}>
      <bufferGeometry>
        <bufferAttribute
          attach="attributes-position"
          count={count}
          array={positions}
          itemSize={3}
        />
      </bufferGeometry>
      <pointsMaterial
        map={fireflyTexture}
        color={mood.mote}
        size={mood.moteSize}
        transparent
        opacity={0.8}
        depthWrite={false}
        toneMapped={false}
        sizeAttenuation
        blending={THREE.AdditiveBlending}
      />
    </points>
  );
}

function SoftSky({ top, horizon, anchorRef }) {
  const meshRef = useRef();
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: {
          uTop: { value: new THREE.Color(top) },
          uHorizon: { value: new THREE.Color(horizon) },
        },
        vertexShader: `
          varying float vH;
          void main() {
            vH = normalize(position).y;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform vec3 uTop;
          uniform vec3 uHorizon;
          varying float vH;
          void main() {
            float t = smoothstep(-0.04, 0.42, vH);
            gl_FragColor = vec4(mix(uHorizon, uTop, t), 1.0);
          }
        `,
      }),
    []
  );

  useEffect(() => () => material.dispose(), [material]);

  useFrame((_, delta) => {
    const anchor = anchorRef?.current;
    if (meshRef.current && anchor) {
      meshRef.current.position.set(anchor.x, anchor.y, anchor.z);
    }
    const t = moodEase(delta);
    material.uniforms.uTop.value.lerp(moodTint.set(top), t);
    material.uniforms.uHorizon.value.lerp(moodTint.set(horizon), t);
  });

  return (
    <mesh ref={meshRef} frustumCulled={false} scale={640} material={material}>
      <sphereGeometry args={[1, 28, 18]} />
    </mesh>
  );
}

export function FieldLook({ mood, anchorRef }) {
  const { scene } = useThree();
  const bloomRef = useRef();
  const vignetteRef = useRef();
  const look = useRef({
    exposure: mood.exposure,
    bloom: mood.bloom,
    vignette: mood.vignette,
    fogNear: mood.fogNear,
    fogFar: mood.fogFar,
    fog: new THREE.Color(mood.fog),
  });

  useFrame(({ gl }, delta) => {
    const t = moodEase(delta);
    const current = look.current;
    current.exposure += (mood.exposure - current.exposure) * t;
    current.bloom += (mood.bloom - current.bloom) * t;
    current.vignette += (mood.vignette - current.vignette) * t;
    current.fogNear += (mood.fogNear - current.fogNear) * t;
    current.fogFar += (mood.fogFar - current.fogFar) * t;
    current.fog.lerp(moodTint.set(mood.fog), t);
    gl.toneMappingExposure = current.exposure;
    if (bloomRef.current) bloomRef.current.intensity = current.bloom;
    if (vignetteRef.current) vignetteRef.current.darkness = current.vignette;
    if (scene.fog) {
      scene.fog.color.copy(current.fog);
      scene.fog.near = current.fogNear;
      scene.fog.far = current.fogFar;
    }
  });

  return (
    <>
      <SoftSky
        top={mood.skyTop || mood.sky}
        horizon={mood.skyHorizon || mood.sky}
        anchorRef={anchorRef}
      />
      <fog attach="fog" args={DAY_FOG} />
      <DistantMountains mood={mood} anchorRef={anchorRef} />

      <SunDisc mood={mood} anchorRef={anchorRef} />
      <MistSheets mood={mood} anchorRef={anchorRef} />
      <NightParticles mood={mood} anchorRef={anchorRef} />
      <Butterflies mood={mood} anchorRef={anchorRef} />

      <EffectComposer
        multisampling={0}
        enableNormalPass={false}
        resolutionScale={0.42}
      >
        <Bloom
          ref={bloomRef}
          intensity={0.16}
          luminanceThreshold={0.76}
          luminanceSmoothing={0.28}
          mipmapBlur
        />
        <Vignette ref={vignetteRef} offset={0.16} darkness={0.38} />
      </EffectComposer>
    </>
  );
}

