
import React, {
  Component,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import * as THREE from "three";
import { Canvas, useFrame } from "@react-three/fiber";
import { OrbitControls, useGLTF, useTexture } from "@react-three/drei";

import GirlController from "./components/GirlController.jsx";
import MeadowRide from "./components/MeadowRide.jsx";
import Grass from "./components/Grass.jsx";
import {
  MOODS,
  getMood,
  FieldLook,
} from "./components/CinematicField.jsx";
import {
  TILE_SIZE,
  getGroundHeight,
  getGroundNormal,
} from "./utils/terrain.js";
import { makeTreePositions } from "./utils/placement.js";
import { FlowerBoundary, FlowerLayer } from "./components/FlowerPlants.jsx";
import { FieldLoader } from "./components/FieldLoader.jsx";
import { TEXTURES } from "./constants.js";
import { fieldLight } from "./utils/torch.js";
import { nature } from "./utils/natureAudio.js";

// ============================================================
// CONFIGURATION
// ============================================================

const CAMERA = {
  position: [1.2, 1.55, 7.4],
  fov: 46,
  near: 0.1,
  far: 900,
};

const GRID_RADIUS = 1;

const INITIAL_SETTINGS = {
  density: 2.2,
  bladeHeight: 0.68,
  bladeWidth: 0.2,
  windStrength: 0.45,
  windSpeed: 0.75,
  bendStrength: 0.95,
  pathWidth: 0,
  treeClearRadius: 2.1,
  showGrass: true,
  showTree: true,
  showDirt: false,
};

// ============================================================
// TERRAIN TILE
// ============================================================

const GROUND_METERS = 4.5;

function MeadowGround({ centerX, centerZ }) {
  const groundMap = useTexture(TEXTURES.color);

  useLayoutEffect(() => {
    groundMap.colorSpace = THREE.SRGBColorSpace;
    groundMap.wrapS = THREE.RepeatWrapping;
    groundMap.wrapT = THREE.RepeatWrapping;
    groundMap.anisotropy = 16;
    groundMap.needsUpdate = true;
  }, [groundMap]);
  const geometry = useMemo(() => {
    const size = TILE_SIZE * (GRID_RADIUS * 2 + 1);
    const geo = new THREE.PlaneGeometry(size, size, 140, 140);

    const positions = geo.attributes.position;
    const uv = geo.attributes.uv;
    const normals = geo.attributes.normal;
    const originX = centerX * TILE_SIZE;
    const originZ = centerZ * TILE_SIZE;

    for (let i = 0; i < positions.count; i++) {
      const worldX = originX + positions.getX(i);
      const worldZ = originZ - positions.getY(i);
      positions.setZ(i, getGroundHeight(worldX, worldZ));
      uv.setXY(i, worldX / GROUND_METERS, worldZ / GROUND_METERS);

      const [nx, ny, nz] = getGroundNormal(worldX, worldZ);
      normals.setXYZ(i, nx, ny, nz);
    }

    positions.needsUpdate = true;
    uv.needsUpdate = true;
    normals.needsUpdate = true;

    return geo;
  }, [centerX, centerZ]);

  useEffect(() => {
    return () => geometry.dispose();
  }, [geometry]);

  return (
    <mesh
      geometry={geometry}
      position={[centerX * TILE_SIZE, 0, centerZ * TILE_SIZE]}
      rotation={[-Math.PI / 2, 0, 0]}
      receiveShadow={false}
    >
      <meshStandardMaterial
        map={groundMap}
        color="#ffffff"
        roughness={1}
        metalness={0}
      />
    </mesh>
  );
}

// ============================================================
// TREE MODEL
// ============================================================

function Tree({ settings, x, z, tileX, tileZ }) {
  const groupRef = useRef();
  const { scene } = useGLTF("/tree_gn.glb");

  const clonedScene = useMemo(() => {
    const object = scene.clone(true);

    object.traverse((child) => {
      if (child.isMesh) {
        child.castShadow = false;
        child.receiveShadow = false;
      }
    });

    return object;
  }, [scene]);

  const treeScale = useMemo(() => {
    const bounds = new THREE.Box3().setFromObject(clonedScene);
    const size = new THREE.Vector3();

    bounds.getSize(size);

    return 3.5 / Math.max(size.y, 0.001);
  }, [clonedScene]);

  const worldX = tileX * TILE_SIZE + x;
  const worldZ = tileZ * TILE_SIZE + z;

  useFrame(({ clock }) => {
    if (!groupRef.current) return;

    groupRef.current.rotation.z =
      Math.sin(
        clock.elapsedTime * settings.windSpeed * 0.35 + worldX
      ) *
      settings.windStrength *
      0.006;
  });

  return (
    <group
      ref={groupRef}
      position={[x, getGroundHeight(worldX, worldZ), z]}
      visible={settings.showTree}
    >
      <primitive object={clonedScene} scale={treeScale} />
    </group>
  );
}

// ============================================================
// TREE ERROR FALLBACK
// ============================================================

class TreeAssetBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error) {
    console.error("Tree model failed to load.", error);
  }

  render() {
    if (this.state.failed) return this.props.fallback;
    return this.props.children;
  }
}

// ============================================================
// PROCEDURAL TREE FALLBACK
// ============================================================

function ProceduralTree({ settings, x, z, tileX, tileZ }) {
  const worldX = tileX * TILE_SIZE + x;
  const worldZ = tileZ * TILE_SIZE + z;

  return (
    <group
      position={[x, getGroundHeight(worldX, worldZ), z]}
      visible={settings.showTree}
    >
      <mesh position={[0, 1, 0]} castShadow>
        <cylinderGeometry args={[0.16, 0.23, 2, 8]} />
        <meshStandardMaterial color="#68452b" roughness={1} />
      </mesh>

      <mesh position={[0, 2.25, 0]} castShadow>
        <coneGeometry args={[1.05, 2.2, 8]} />
        <meshStandardMaterial color="#286d35" roughness={1} />
      </mesh>

      <mesh position={[0, 2.9, 0]} castShadow>
        <coneGeometry args={[0.72, 1.7, 8]} />
        <meshStandardMaterial color="#347f3c" roughness={1} />
      </mesh>
    </group>
  );
}

// ============================================================
// INFINITE GRASSLAND
// ============================================================

function InfiniteGrassland({
  settings,
  playerPositionRef,
  isNight = false,
}) {
  const [tiles, setTiles] = useState(() => {
    const initial = [];

    for (let z = -GRID_RADIUS; z <= GRID_RADIUS; z++) {
      for (let x = -GRID_RADIUS; x <= GRID_RADIUS; x++) {
        initial.push({
          id: `${x},${z}`,
          gridX: x,
          gridZ: z,
          position: [x * TILE_SIZE, 0, z * TILE_SIZE],
        });
      }
    }

    return initial;
  });

  const lastTile = useRef({ x: 0, z: 0 });
  const [origin, setOrigin] = useState({ x: 0, z: 0 });

  useEffect(() => {
    const span = GRID_RADIUS * 2 + 1;
    if (tiles.length === span * span) return;

    const cameraTileX = lastTile.current.x;
    const cameraTileZ = lastTile.current.z;
    const nextTiles = [];

    for (
      let z = cameraTileZ - GRID_RADIUS;
      z <= cameraTileZ + GRID_RADIUS;
      z++
    ) {
      for (
        let x = cameraTileX - GRID_RADIUS;
        x <= cameraTileX + GRID_RADIUS;
        x++
      ) {
        nextTiles.push({
          id: `${x},${z}`,
          gridX: x,
          gridZ: z,
          position: [x * TILE_SIZE, 0, z * TILE_SIZE],
        });
      }
    }

    setOrigin({ x: cameraTileX, z: cameraTileZ });
    setTiles(nextTiles);
  }, [tiles.length]);

  useFrame(({ camera }) => {
    const cameraTileX = Math.floor(camera.position.x / TILE_SIZE);
    const cameraTileZ = Math.floor(camera.position.z / TILE_SIZE);

    if (
      lastTile.current.x === cameraTileX &&
      lastTile.current.z === cameraTileZ
    ) {
      return;
    }

    lastTile.current = {
      x: cameraTileX,
      z: cameraTileZ,
    };

    const nextTiles = [];

    for (
      let z = cameraTileZ - GRID_RADIUS;
      z <= cameraTileZ + GRID_RADIUS;
      z++
    ) {
      for (
        let x = cameraTileX - GRID_RADIUS;
        x <= cameraTileX + GRID_RADIUS;
        x++
      ) {
        nextTiles.push({
          id: `${x},${z}`,
          gridX: x,
          gridZ: z,
          position: [x * TILE_SIZE, 0, z * TILE_SIZE],
        });
      }
    }

    setOrigin({ x: cameraTileX, z: cameraTileZ });
    setTiles(nextTiles);
  });

  return (
    <group>
      <MeadowGround centerX={origin.x} centerZ={origin.z} />
      <FlowerBoundary>
        <FlowerLayer
          tiles={tiles}
          windStrength={settings.windStrength}
          windSpeed={settings.windSpeed}
          bendStrength={settings.bendStrength}
          playerPositionRef={playerPositionRef}
        />
      </FlowerBoundary>
      {tiles.map((tile) => {
        const tileTrees = makeTreePositions(
          tile.gridX,
          tile.gridZ
        );

        // Grass blades are generated within the tile's local space.
        // The parent group provides the tile's world position.
        const localTreePositions = tileTrees.map((tree) => ({
          x: tree.x,
          z: tree.z,
        }));

        return (
          <group key={tile.id} position={tile.position}>
            <Grass
              level={
                tile.gridX === origin.x && tile.gridZ === origin.z
                  ? "near"
                  : "far"
              }
              tileOffset={[0, 0]}
              worldOrigin={[
                tile.gridX * TILE_SIZE,
                tile.gridZ * TILE_SIZE,
              ]}
              areaSize={TILE_SIZE}
              bladeWidth={settings.bladeWidth}
              bladeHeight={settings.bladeHeight}
              density={settings.density}
              windStrength={settings.windStrength}
              windSpeed={settings.windSpeed}
              bendStrength={settings.bendStrength}
              grassColor="#39a82d"
              treePositions={localTreePositions}
              treeClearRadius={settings.treeClearRadius}
              pathWidth={0}
              showGrass={settings.showGrass}
              playerPositionRef={playerPositionRef}
              isNight={isNight}
            />

            {tileTrees.map((tree) => (
              <TreeAssetBoundary
                key={tree.id}
                fallback={
                  <ProceduralTree
                    settings={settings}
                    x={tree.x}
                    z={tree.z}
                    tileX={tile.gridX}
                    tileZ={tile.gridZ}
                  />
                }
              >
                <Tree
                  settings={settings}
                  x={tree.x}
                  z={tree.z}
                  tileX={tile.gridX}
                  tileZ={tile.gridZ}
                />
              </TreeAssetBoundary>
            ))}
          </group>
        );
      })}
    </group>
  );
}

// ============================================================
// SCENE
// ============================================================

function FollowSun({ playerPositionRef, mood, ambientRef, hemiRef }) {
  const lightRef = useRef();
  const targetRef = useRef();
  const fillRef = useRef();
  const tint = useRef(new THREE.Color());
  const sunColor = useRef(new THREE.Color("#f4f7f5"));
  const fillColor = useRef(new THREE.Color("#f7faf6"));
  const ambientColor = useRef(new THREE.Color("#f3f7f2"));
  const skyColor = useRef(new THREE.Color("#e7f2ea"));
  const groundColor = useRef(new THREE.Color("#8d9a72"));
  const posed = useRef({
    sunIntensity: mood.sunIntensity,
    fillIntensity: mood.fillIntensity,
    ambientIntensity: mood.ambientIntensity,
    hemiIntensity: mood.hemiIntensity,
  });

  useFrame((_, delta) => {
    const light = lightRef.current;
    const target = targetRef.current;
    const fill = fillRef.current;
    const player = playerPositionRef?.current;
    if (!light || !target || !player || !mood) return;

    const t = 1 - Math.exp(-delta * 1.65);
    const pose = posed.current;
    pose.sunIntensity += (mood.sunIntensity - pose.sunIntensity) * t;
    pose.fillIntensity += (mood.fillIntensity - pose.fillIntensity) * t;
    pose.ambientIntensity += (mood.ambientIntensity - pose.ambientIntensity) * t;
    pose.hemiIntensity += (mood.hemiIntensity - pose.hemiIntensity) * t;

    light.position.set(player.x - 16, player.y + 11, player.z - 8);
    target.position.set(player.x, player.y + 0.8, player.z);
    light.target = target;
    light.target.updateMatrixWorld();

    sunColor.current.lerp(tint.current.set(mood.sun), t);
    light.color.copy(sunColor.current);
    light.intensity = pose.sunIntensity;
    if (fill) {
      fillColor.current.lerp(tint.current.set(mood.fill), t);
      fill.color.copy(fillColor.current);
      fill.intensity = pose.fillIntensity;
    }
    if (ambientRef?.current) {
      ambientColor.current.lerp(tint.current.set(mood.ambient), t);
      ambientRef.current.color.copy(ambientColor.current);
      ambientRef.current.intensity = pose.ambientIntensity;
    }
    if (hemiRef?.current) {
      skyColor.current.lerp(tint.current.set(mood.hemiSky), t);
      groundColor.current.lerp(tint.current.set(mood.hemiGround), t);
      hemiRef.current.color.copy(skyColor.current);
      hemiRef.current.groundColor.copy(groundColor.current);
      hemiRef.current.intensity = pose.hemiIntensity;
    }

    fieldLight.x = -16;
    fieldLight.y = 11;
    fieldLight.z = -8;
    const warmTarget = mood.id === "dawn" ? 1 : 0;
    const fillTarget = mood.id === "dawn" ? 0.48 : mood.id === "night" ? 0.34 : 0.72;
    const keyTarget = mood.id === "dawn" ? 0.52 : mood.id === "night" ? 0.62 : 0.4;
    fieldLight.fill += (fillTarget - fieldLight.fill) * t;
    fieldLight.key += (keyTarget - fieldLight.key) * t;
    fieldLight.warm += (warmTarget - fieldLight.warm) * t;
  });

  return (
    <>
      <directionalLight
        ref={lightRef}
        position={[-8, 22, -6]}
        color="#ffe6c0"
        intensity={1.7}
        castShadow={false}
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-camera-near={2}
        shadow-camera-far={55}
        shadow-camera-left={-10}
        shadow-camera-right={10}
        shadow-camera-top={10}
        shadow-camera-bottom={-10}
        shadow-bias={-0.00015}
        shadow-normalBias={0.04}
        shadow-radius={3}
      />
      <object3D ref={targetRef} position={[0, 0.8, 0]} />
      <directionalLight
        ref={fillRef}
        position={[10, 10, 8]}
        color="#d7ebff"
        intensity={0.55}
      />
    </>
  );
}

function Scene({
  settings,
  playerPositionRef,
  mood,
}) {
  const ambientRef = useRef();
  const hemiRef = useRef();

  return (
    <>
      <FieldLook
        mood={mood}
        anchorRef={playerPositionRef}
      />

      <ambientLight
        ref={ambientRef}
        intensity={0.4}
        color="#f3f7f2"
      />

      <hemisphereLight
        ref={hemiRef}
        skyColor="#e7f2ea"
        groundColor="#8d9a72"
        intensity={0.42}
      />

      <FollowSun
        playerPositionRef={playerPositionRef}
        mood={mood}
        ambientRef={ambientRef}
        hemiRef={hemiRef}
      />

      <InfiniteGrassland
        settings={settings}
        playerPositionRef={playerPositionRef}
        isNight={mood.night}
      />
    </>
  );
}

// ============================================================
// SETTINGS CONTROLS
// ============================================================

function Slider({
  label,
  value,
  min,
  max,
  step = 0.01,
  onChange,
}) {
  return (
    <label className="grass-control">
      <span>
        {label}
        <strong>{Number(value).toFixed(2)}</strong>
      </span>

      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </label>
  );
}

function Toggle({ label, checked, onChange }) {
  return (
    <label className="grass-toggle">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>{label}</span>
    </label>
  );
}

function SettingsPanel({ settings, setSettings, resetSettings }) {
  const update = (key, value) => {
    setSettings((previous) => ({
      ...previous,
      [key]: value,
    }));
  };

  return (
    <div className="grass-panel">
      <div className="grass-panel-header">
        <div>
          <p className="grass-eyebrow">FIELD</p>
          <h2>Tune the grass</h2>
        </div>

        <button
          type="button"
          className="grass-reset"
          onClick={resetSettings}
        >
          Reset
        </button>
      </div>

      <Slider
        label="Grass density"
        value={settings.density}
        min={0.45}
        max={2.4}
        step={0.05}
        onChange={(value) => update("density", value)}
      />

      <Slider
        label="Blade height"
        value={settings.bladeHeight}
        min={0.2}
        max={1.5}
        onChange={(value) => update("bladeHeight", value)}
      />

      <Slider
        label="Blade width"
        value={settings.bladeWidth}
        min={0.04}
        max={0.25}
        onChange={(value) => update("bladeWidth", value)}
      />

      <Slider
        label="Wind strength"
        value={settings.windStrength}
        min={0}
        max={2}
        onChange={(value) => update("windStrength", value)}
      />

      <Slider
        label="Wind speed"
        value={settings.windSpeed}
        min={0}
        max={4}
        onChange={(value) => update("windSpeed", value)}
      />

      <Slider
        label="Bend strength"
        value={settings.bendStrength}
        min={0}
        max={3}
        onChange={(value) => update("bendStrength", value)}
      />

      <Slider
        label="Tree clearance"
        value={settings.treeClearRadius}
        min={0}
        max={5}
        onChange={(value) => update("treeClearRadius", value)}
      />

      <div className="grass-toggles">
        <Toggle
          label="Grass"
          checked={settings.showGrass}
          onChange={(value) => update("showGrass", value)}
        />

        <Toggle
          label="Trees"
          checked={settings.showTree}
          onChange={(value) => update("showTree", value)}
        />
      </div>

      <p className="grass-help">
        Arrows walk · Shift run · Space jump
      </p>
    </div>
  );
}

// ============================================================
// APP
// ============================================================

export default function App() {
  const [settings, setSettings] = useState({
    ...INITIAL_SETTINGS,
  });
  const [moodId, setMoodId] = useState("mist");
  const [tuneOpen, setTuneOpen] = useState(false);
  const [windOn, setWindOn] = useState(false);
  const [natureOn, setNatureOn] = useState(true);
  const playerPositionRef = useRef(new THREE.Vector3());
  const rideRef = useRef({ mounted: false, speed: 0, facing: Math.PI });
  const relocateRef = useRef(null);
  const orbitRef = useRef(null);
  const [riding, setRiding] = useState(false);
  const natureRef = useRef(nature);
  const chooseTravel = (mode) => {
    const ride = rideRef.current;
    const player = playerPositionRef.current;
    if (!ride || !player) return;

    if (mode === "cycle" && !ride.mounted) {
      ride.x = player.x;
      ride.z = player.z;
      ride.facing = player.facing ?? ride.facing ?? Math.PI;
      ride.speed = 0;
      ride.mounted = true;
      setRiding(true);
      return;
    }

    if (mode === "walk" && ride.mounted) {
      ride.mounted = false;
      ride.speed = 0;
      relocateRef.current = { x: player.x, z: player.z };
      setRiding(false);
    }
  };

  const mood = getMood(moodId);

  useEffect(() => {
    const next = getMood(moodId);
    setSettings((previous) => ({
      ...previous,
      windStrength: next.windStrength,
    }));
  }, [moodId, mood.windStrength]);

  useEffect(() => {
    if (!natureOn) {
      natureRef.current.setEnabled(false);
      return;
    }
    natureRef.current.setEnabled(true);
    natureRef.current.setMood(mood.id);
  }, [mood.id, natureOn]);

  const enterField = (withSound = true) => {
    if (!withSound) {
      natureRef.current.setEnabled(false);
      setNatureOn(false);
      return;
    }
    natureRef.current.setEnabled(true);
    natureRef.current.setMood(mood.id);
    setNatureOn(true);
  };

  const resetSettings = () => {
    setSettings({ ...INITIAL_SETTINGS });
  };

  return (
    <div className="grass-app">
      <FieldLoader onEnter={enterField} />
      <Canvas
        shadows={false}
        camera={CAMERA}
        dpr={
          typeof window !== "undefined" &&
          window.matchMedia("(pointer: coarse)").matches
            ? 1
            : [1, 1.1]
        }
        gl={{
          antialias: false,
          powerPreference: "high-performance",
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.12,
        }}
      >
        <Scene
          settings={settings}
          playerPositionRef={playerPositionRef}
          mood={mood}
        />

        <OrbitControls
          ref={orbitRef}
          enablePan={false}
          enableDamping
          dampingFactor={0.08}
          minDistance={1.35}
          maxDistance={12}
          minPolarAngle={0.2}
          maxPolarAngle={Math.PI / 2.08}
        />
        <MeadowRide rideRef={rideRef} onRidingChange={setRiding} night={mood.night} />
        <GirlController
          modelPath="/majd_the_girl.glb"
          scale={0.58}
          getGroundHeight={getGroundHeight}
          playerPositionRef={playerPositionRef}
          rideRef={rideRef}
          relocateRef={relocateRef}
          orbitRef={orbitRef}
          freeRoam
        />
      </Canvas>

      <div className="field-caption">
        <p>{riding ? "just go for a Ride" : "just go for Walk"}</p>
        <span>
          {riding
            ? "Arrows ride · Shift faster · Drag to look"
            : "Arrows walk · Shift run · Space jump · Drag to look"}
        </span>
      </div>

      <div className="density-bar">
        <Slider
          label="Grass density"
          value={settings.density}
          min={0.45}
          max={2.4}
          step={0.05}
          onChange={(value) =>
            setSettings((previous) => ({ ...previous, density: value }))
          }
        />
      </div>

      <div className="mode-bar">
        <button
          type="button"
          className={riding ? "mode-btn" : "mode-btn active"}
          onClick={() => chooseTravel("walk")}
        >
          Walk
        </button>
        <button
          type="button"
          className={riding ? "mode-btn active" : "mode-btn"}
          onClick={() => chooseTravel("cycle")}
        >
          Cycle
        </button>
        {["mist", "day", "dawn", "night"].map((id) => {
          const item = MOODS.find((mood) => mood.id === id);
          return (
          <button
            key={item.id}
            type="button"
            className={
              item.id === moodId ? "mode-btn active" : "mode-btn"
            }
            onClick={() => {
              setMoodId(item.id);
              if (natureOn) natureRef.current.setMood(item.id);
            }}
          >
            {item.label}
          </button>
          );
        })}
        <button
          type="button"
          className={windOn ? "mode-btn active" : "mode-btn"}
          onClick={() => setWindOn((previous) => !previous)}
        >
          {windOn ? "Wind on" : "Wind"}
        </button>
        <button
          type="button"
          className={natureOn ? "mode-btn sound-btn active" : "mode-btn sound-btn"}
          aria-label={natureOn ? "Sound off" : "Sound on"}
          onClick={() => {
            const next = !natureOn;
            setNatureOn(next);
            if (next) {
              natureRef.current.setEnabled(true);
              natureRef.current.setMood(mood.id);
            } else {
              natureRef.current.setEnabled(false);
            }
          }}
        >
          <img
            src={natureOn ? "/sound-on.svg" : "/sound-off.svg"}
            alt=""
          />
        </button>
        <button
          type="button"
          className="mode-btn"
          onClick={() => setTuneOpen((previous) => !previous)}
        >
          Tune
        </button>
      </div>

      {tuneOpen && (
        <SettingsPanel
          settings={settings}
          setSettings={setSettings}
          resetSettings={resetSettings}
        />
      )}

      <style>{`
        .grass-app {
          position: relative;
          width: 100%;
          height: 100vh;
          overflow: hidden;
          background: linear-gradient(180deg, #8fbfa8 0%, #c9e4c5 45%, #e8f0d8 100%);
        }

        .field-caption {
          position: absolute;
          top: 28px;
          left: 50%;
          z-index: 12;
          transform: translateX(-50%);
          text-align: center;
          color: #fff8ea;
          text-shadow: 0 2px 16px rgba(0,0,0,.35);
          font-family: Georgia, "Times New Roman", serif;
          pointer-events: none;
        }

        .field-caption p {
          margin: 0;
          font-size: 28px;
          letter-spacing: 0.08em;
        }

        .field-caption span {
          display: block;
          margin-top: 6px;
          font-family: "Segoe UI", sans-serif;
          font-size: 13px;
          letter-spacing: 0.02em;
          opacity: 0.86;
        }

        .density-bar {
          position: absolute;
          left: 50%;
          bottom: 78px;
          z-index: 14;
          width: min(420px, calc(100% - 32px));
          transform: translateX(-50%);
          padding: 10px 14px 8px;
          border-radius: 16px;
          background: rgba(18, 24, 18, 0.55);
          color: #fff7cf;
          backdrop-filter: blur(8px);
        }

        .density-bar .grass-control {
          display: grid;
          gap: 6px;
          font-family: "Segoe UI", sans-serif;
          font-size: 12px;
          font-weight: 700;
          letter-spacing: 0.04em;
        }

        .density-bar .grass-control span {
          display: flex;
          justify-content: space-between;
        }

        .density-bar input[type="range"] {
          width: 100%;
          accent-color: #e7c27a;
        }

        .mode-bar {
          position: absolute;
          left: 50%;
          bottom: 22px;
          z-index: 14;
          display: flex;
          flex-wrap: wrap;
          justify-content: center;
          gap: 8px;
          width: min(760px, calc(100% - 24px));
          transform: translateX(-50%);
        }

        .mode-btn {
          border: 1px solid rgba(255,255,255,.4);
          border-radius: 999px;
          padding: 8px 14px;
          background: rgba(18, 24, 18, 0.55);
          color: #fff7cf;
          font-family: "Segoe UI", sans-serif;
          font-size: 12px;
          font-weight: 700;
          letter-spacing: 0.04em;
          cursor: pointer;
          backdrop-filter: blur(8px);
        }

        .mode-btn.active {
          background: rgba(255, 214, 150, 0.92);
          color: #2a2116;
          border-color: transparent;
        }

        .sound-btn {
          display: grid;
          place-items: center;
          width: 38px;
          padding: 7px;
        }

        .sound-btn img {
          width: 18px;
          height: 18px;
          display: block;
        }

        .sound-btn.active img {
          filter: brightness(0);
        }

        .grass-app canvas {
          display: block;
          width: 100%;
          height: 100%;
          touch-action: none;
        }

        .grass-panel {
          position: absolute;
          top: 16px;
          left: 16px;
          z-index: 10;
          width: min(290px, calc(100vw - 32px));
          max-height: calc(100% - 32px);
          overflow-y: auto;
          box-sizing: border-box;
          padding: 18px;
          border: 1px solid rgba(255,255,255,.6);
          border-radius: 14px;
          background: rgba(248,251,245,.94);
          color: #25372a;
          box-shadow: 0 8px 30px rgba(26,47,30,.16);
          font-family: Inter, system-ui, sans-serif;
          backdrop-filter: blur(12px);
        }

        .grass-panel-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          margin-bottom: 18px;
        }

        .grass-eyebrow {
          margin: 0 0 5px;
          color: #5c815e;
          font-size: 10px;
          font-weight: 800;
          letter-spacing: 1.4px;
        }

        .grass-panel h2 {
          margin: 0;
          font-size: 20px;
          font-weight: 750;
        }

        .grass-reset {
          min-height: 36px;
          padding: 7px 12px;
          border: 1px solid #d5e1d2;
          border-radius: 8px;
          background: #fff;
          color: #34533a;
          cursor: pointer;
        }

        .grass-control {
          display: block;
          margin: 14px 0;
        }

        .grass-control > span {
          display: flex;
          justify-content: space-between;
          gap: 8px;
          margin-bottom: 8px;
          color: #405443;
          font-size: 12px;
        }

        .grass-control strong {
          color: #234d2e;
          font-variant-numeric: tabular-nums;
        }

        .grass-control input {
          display: block;
          width: 100%;
          margin: 0;
          accent-color: #47844b;
          cursor: pointer;
        }

        .grass-toggles {
          display: flex;
          flex-wrap: wrap;
          gap: 12px;
          margin-top: 18px;
          padding-top: 14px;
          border-top: 1px solid #dfe8dc;
        }

        .grass-toggle {
          display: flex;
          align-items: center;
          gap: 6px;
          font-size: 12px;
          cursor: pointer;
        }

        .grass-toggle input {
          accent-color: #47844b;
        }

        .grass-help {
          margin: 16px 0 0;
          color: #718073;
          font-size: 11px;
          line-height: 1.5;
        }

        @media (max-width: 480px) {
          .grass-panel {
            top: 8px;
            left: 8px;
            width: min(260px, calc(100vw - 16px));
            max-height: calc(100% - 16px);
            padding: 14px;
          }
        }
      `}</style>
    </div>
  );
}
