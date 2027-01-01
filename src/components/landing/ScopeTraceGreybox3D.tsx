"use client";

import React, { useEffect, useMemo, useRef } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { RoomId } from "./greybox-data";

interface SceneProps {
  progressRef: React.MutableRefObject<number>;
  selectedRoom: RoomId | null;
  onSelectRoom: (room: RoomId) => void;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function segment(p: number, start: number, end: number): number {
  return clamp01((p - start) / (end - start));
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

/**
 * Generates a lightweight procedural paper grain bump/color texture locally
 * (128x128 canvas — zero external network requests, tiny memory footprint).
 */
function createPaperGrainTexture(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, 128, 128);
  let seed = 42;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  for (let i = 0; i < 1600; i += 1) {
    const x = Math.floor(rand() * 128);
    const y = Math.floor(rand() * 128);
    const shade = 232 + Math.floor(rand() * 23);
    ctx.fillStyle = `rgb(${shade},${shade - 2},${shade - 6})`;
    ctx.fillRect(x, y, 2, 1);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  return tex;
}

/**
 * Generates the crisp client-message note canvas displayed when the note opens.
 */
function createClientMessageTexture(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.fillStyle = "#fffdf8";
  ctx.fillRect(0, 0, 512, 256);

  ctx.strokeStyle = "#ddd3bf";
  ctx.lineWidth = 4;
  ctx.strokeRect(8, 8, 496, 240);

  // Header accent strip
  ctx.fillStyle = "#1d4737";
  ctx.fillRect(24, 24, 150, 22);
  ctx.fillStyle = "#f7f2e8";
  ctx.font = "bold 12px sans-serif";
  ctx.fillText("EXAMPLE MESSAGE", 34, 39);

  ctx.fillStyle = "#231f1b";
  ctx.font = "19px Georgia, serif";
  const lines = [
    "“Build a site for our workshops with",
    "online registration. We’ll send the",
    "photos. No payments. We need it soon.”",
  ];
  lines.forEach((line, idx) => ctx.fillText(line, 28, 92 + idx * 32));

  // Subtle highlight underlines
  ctx.fillStyle = "#1d4737";
  ctx.fillRect(28, 198, 120, 6);
  ctx.fillStyle = "#b44d2a";
  ctx.fillRect(160, 198, 90, 6);
  ctx.fillStyle = "#b8b0a2";
  ctx.fillRect(262, 198, 80, 6);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Paper-craft scroll-driven 3D scene (Cream, Deep Green & Rust palette).
 * Loaded strictly on "/" via dynamic client import.
 */
function PaperDeskScene({
  progressRef,
  selectedRoom,
  onSelectRoom,
}: SceneProps) {
  const smoothedP = useRef(0);
  const rigRef = useRef<THREE.Group>(null);
  const flapRef = useRef<THREE.Group>(null);
  const houseRef = useRef<THREE.Group>(null);
  const addedFloorRef = useRef<THREE.Group>(null);
  const roofRef = useRef<THREE.Group>(null);
  const briefRef = useRef<THREE.Group>(null);
  const noteGroupRef = useRef<THREE.Group>(null);

  const paperTex = useMemo(() => createPaperGrainTexture(), []);
  const msgTex = useMemo(() => createClientMessageTexture(), []);
  const missingBox = useMemo(() => new THREE.BoxGeometry(1.05, 0.9, 1.05), []);
  const missingEdges = useMemo(
    () => new THREE.EdgesGeometry(missingBox),
    [missingBox],
  );

  useEffect(() => {
    return () => {
      paperTex?.dispose();
      msgTex?.dispose();
      missingEdges.dispose();
      missingBox.dispose();
    };
  }, [paperTex, msgTex, missingBox, missingEdges]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    smoothedP.current = THREE.MathUtils.lerp(
      smoothedP.current,
      progressRef.current,
      1 - Math.exp(-8 * dt),
    );
    const p = smoothedP.current;

    if (rigRef.current) {
      const rotation = rigRef.current.rotation;
      rotation.y = THREE.MathUtils.damp(rotation.y,
        -0.36 + p * 0.62 + state.pointer.x * 0.22, 6, dt);
      rotation.x = THREE.MathUtils.damp(rotation.x, -state.pointer.y * 0.09, 6, dt);
      rigRef.current.position.y = -0.35 + segment(p, 0.34, 0.62) * -0.15;
    }

    // Scene 2: Note flap opens smoothly revealing client message
    const openT = smooth(segment(p, 0.14, 0.34));
    if (flapRef.current) {
      flapRef.current.rotation.x = -openT * (Math.PI * 0.92);
    }

    // Scene 3: Paper house pops up
    const popUpT = smooth(segment(p, 0.34, 0.56));
    // Scene 5: House folds neatly into a brief
    const foldT = smooth(segment(p, 0.78, 0.92));
    const houseScaleY = Math.max(0.01, popUpT * (1 - foldT));

    if (houseRef.current) {
      houseRef.current.visible = popUpT > 0.02 && foldT < 0.98;
      houseRef.current.scale.set(
        0.4 + 0.6 * popUpT,
        houseScaleY,
        0.4 + 0.6 * popUpT,
      );
      houseRef.current.position.y = 0.08 + houseScaleY * 0.45;
    }

    // Scene 4: New request adds an upper rust floor
    const floorT = smooth(segment(p, 0.58, 0.75)) * (1 - foldT);
    if (addedFloorRef.current) {
      addedFloorRef.current.visible = floorT > 0.02;
      addedFloorRef.current.position.y = 1.05 + (1 - floorT) * 1.1;
      addedFloorRef.current.scale.set(1, Math.max(0.01, floorT), 1);
    }

    if (roofRef.current) {
      roofRef.current.position.y = 0.98 + floorT * 0.86;
    }

    if (noteGroupRef.current) {
      noteGroupRef.current.scale.setScalar(1 - foldT * 0.15);
    }

    // Scene 5–6: Neat folded brief sheet emerges on desk
    if (briefRef.current) {
      briefRef.current.visible = foldT > 0.08;
      briefRef.current.scale.set(1, 0.2 + 0.8 * foldT, 1);
      briefRef.current.position.y = 0.09 + foldT * 0.14;
      briefRef.current.rotation.y = (1 - foldT) * -0.4;
    }
  });

  const roomColor = (room: RoomId, base: string, active: string) =>
    selectedRoom === room ? active : base;

  return (
    <group ref={rigRef}>
      {/* Round warm kraft/paper desk */}
      <mesh position={[0, -0.18, 0]} receiveShadow>
        <cylinderGeometry args={[3.35, 3.18, 0.36, 48]} />
        <meshStandardMaterial color="#d8c9ae" map={paperTex ?? undefined} roughness={0.95} />
      </mesh>
      <mesh position={[0, -0.9, 0]}>
        <cylinderGeometry args={[0.45, 0.65, 1.2, 24]} />
        <meshStandardMaterial color="#8f7d63" roughness={0.95} />
      </mesh>

      {/* Deep green pencil */}
      <group position={[-2.05, 0.06, 0.85]} rotation={[0, 0.52, Math.PI / 2]}>
        <mesh>
          <cylinderGeometry args={[0.048, 0.048, 1.5, 6]} />
          <meshStandardMaterial color="#1d4737" roughness={0.85} />
        </mesh>
        <mesh position={[0, 0.84, 0]}>
          <coneGeometry args={[0.048, 0.19, 6]} />
          <meshStandardMaterial color="#d9bc8e" roughness={0.9} />
        </mesh>
        <mesh position={[0, -0.78, 0]}>
          <cylinderGeometry args={[0.048, 0.048, 0.14, 6]} />
          <meshStandardMaterial color="#b44d2a" roughness={0.85} />
        </mesh>
      </group>

      {/* Cream paper triangle ruler */}
      <mesh position={[2.0, 0.03, 0.9]} rotation={[-Math.PI / 2, 0, -0.45]}>
        <cylinderGeometry args={[0.68, 0.68, 0.04, 3]} />
        <meshStandardMaterial color="#f0e7d5" map={paperTex ?? undefined} roughness={0.95} />
      </mesh>

      {/* Stacked cream paper sheets */}
      <group position={[-1.95, 0.04, -1.05]} rotation={[0, 0.25, 0]}>
        <mesh>
          <boxGeometry args={[0.85, 0.03, 1.05]} />
          <meshStandardMaterial color="#efe8da" roughness={0.95} />
        </mesh>
        <mesh position={[0.05, 0.03, -0.04]} rotation={[0, -0.1, 0]}>
          <boxGeometry args={[0.85, 0.03, 1.05]} />
          <meshStandardMaterial color="#fffdf8" map={paperTex ?? undefined} roughness={0.95} />
        </mesh>
      </group>

      {/* Folded note base (Scenes 1–2) showing example client message inside */}
      <group ref={noteGroupRef} position={[0, 0.04, 0]}>
        <mesh receiveShadow>
          <boxGeometry args={[3.4, 0.05, 1.7]} />
          <meshStandardMaterial color="#fffdf8" map={paperTex ?? undefined} roughness={0.95} />
        </mesh>
        {/* Client message printed inside opened note */}
        <mesh position={[0, 0.028, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[3.15, 1.5]} />
          <meshStandardMaterial
            map={msgTex ?? undefined}
            color={msgTex ? "#ffffff" : "#fffdf8"}
            roughness={0.92}
          />
        </mesh>

        {/* Hinged top flap with rust seal tab */}
        <group ref={flapRef} position={[0, 0.036, -0.85]}>
          <mesh position={[0, 0.015, 0.85]}>
            <boxGeometry args={[3.4, 0.04, 1.7]} />
            <meshStandardMaterial color="#efe6d5" map={paperTex ?? undefined} roughness={0.95} />
          </mesh>
          <mesh position={[0, 0.045, 1.52]}>
            <boxGeometry args={[0.64, 0.026, 0.28]} />
            <meshStandardMaterial color="#b44d2a" roughness={0.85} />
          </mesh>
        </group>
      </group>

      {/* Pop-up paper house (Scenes 3–4) */}
      <group ref={houseRef} position={[0, 0.08, 0]}>
        {/* Cream floor base */}
        <mesh position={[0, -0.42, 0]} receiveShadow>
          <boxGeometry args={[3.35, 0.06, 1.3]} />
          <meshStandardMaterial color="#efe8da" map={paperTex ?? undefined} roughness={0.95} />
        </mesh>

        {/* ROOM 1: CONFIRMED — Deep green solid paper room */}
        <group
          position={[-1.12, 0.06, 0]}
          onClick={(e) => {
            e.stopPropagation();
            onSelectRoom("confirmed");
          }}
        >
          <mesh castShadow>
            <boxGeometry args={[1.05, 0.9, 1.05]} />
            <meshStandardMaterial
              color={roomColor("confirmed", "#1d4737", "#143327")}
              map={paperTex ?? undefined}
              roughness={0.9}
            />
          </mesh>
          {/* Cream door cutout */}
          <mesh position={[0, -0.2, 0.54]}>
            <boxGeometry args={[0.3, 0.46, 0.04]} />
            <meshStandardMaterial color="#f7f2e8" roughness={0.95} />
          </mesh>
        </group>

        {/* ROOM 2: UNCLEAR — Warm foggy translucent rust-cream vellum room */}
        <group
          position={[0, 0.06, 0]}
          onClick={(e) => {
            e.stopPropagation();
            onSelectRoom("unclear");
          }}
        >
          <mesh>
            <boxGeometry args={[1.05, 0.9, 1.05]} />
            <meshStandardMaterial
              color={roomColor("unclear", "#df9a76", "#c9744d")}
              transparent
              opacity={selectedRoom === "unclear" ? 0.62 : 0.44}
              roughness={1}
            />
          </mesh>
          <mesh>
            <boxGeometry args={[0.62, 0.5, 0.62]} />
            <meshStandardMaterial
              color="#f7efe7"
              transparent
              opacity={0.45}
              roughness={1}
            />
          </mesh>
        </group>

        {/* ROOM 3: MISSING — Empty wireframe room */}
        <group
          position={[1.12, 0.06, 0]}
          onClick={(e) => {
            e.stopPropagation();
            onSelectRoom("missing");
          }}
        >
          <mesh>
            <boxGeometry args={[1.05, 0.9, 1.05]} />
            <meshBasicMaterial transparent opacity={0.04} color="#5d554a" />
          </mesh>
          <lineSegments geometry={missingEdges}>
            <lineBasicMaterial
              color={selectedRoom === "missing" ? "#b44d2a" : "#6c6255"}
            />
          </lineSegments>
        </group>

        {/* Scene 4: New request adds a rust-accented upper floor */}
        <group ref={addedFloorRef} position={[0, 1.05, 0]}>
          <mesh castShadow>
            <boxGeometry args={[3.28, 0.78, 1.06]} />
            <meshStandardMaterial
              color="#b44d2a"
              map={paperTex ?? undefined}
              roughness={0.9}
            />
          </mesh>
          {[-1.0, 0, 1.0].map((x) => (
            <mesh key={x} position={[x, 0, 0.55]}>
              <boxGeometry args={[0.42, 0.34, 0.03]} />
              <meshStandardMaterial color="#f7f2e8" roughness={0.92} />
            </mesh>
          ))}
        </group>

        {/* Kraft espresso gable roof */}
        <group ref={roofRef} position={[0, 0.98, 0]}>
          <mesh castShadow rotation={[0, Math.PI / 4, 0]}>
            <cylinderGeometry args={[0.0, 2.45, 0.55, 4]} />
            <meshStandardMaterial color="#494035" roughness={0.95} />
          </mesh>
        </group>
      </group>

      {/* Scene 5–6: Neat folded cream brief stack with green header & rust ribbon */}
      <group ref={briefRef} position={[0, 0.2, 0]} visible={false}>
        <mesh castShadow>
          <boxGeometry args={[2.1, 0.08, 2.6]} />
          <meshStandardMaterial color="#fffdf8" map={paperTex ?? undefined} roughness={0.95} />
        </mesh>
        {/* Deep green header */}
        <mesh position={[0, 0.048, -0.95]}>
          <boxGeometry args={[1.72, 0.012, 0.32]} />
          <meshStandardMaterial color="#1d4737" roughness={0.9} />
        </mesh>
        {/* Rust accent ribbon */}
        <mesh position={[0.78, 0.05, 0]}>
          <boxGeometry args={[0.14, 0.015, 2.58]} />
          <meshStandardMaterial color="#b44d2a" roughness={0.85} />
        </mesh>
        {/* Checklist lines */}
        {[-0.4, -0.05, 0.3, 0.65].map((z, i) => (
          <mesh key={z} position={[-0.14, 0.048, z]}>
            <boxGeometry args={[1.38 - (i % 2) * 0.24, 0.01, 0.12]} />
            <meshStandardMaterial color="#d2c7b1" roughness={0.9} />
          </mesh>
        ))}
      </group>
    </group>
  );
}

export default function ScopeTraceGreybox3D(
  props: SceneProps & { onContextLost?: () => void },
) {
  const cleanupRef = useRef<(() => void) | null>(null);
  useEffect(() => () => { cleanupRef.current?.(); }, []);
  return (
    <Canvas
      shadows="percentage"
      dpr={[1, 1.5]}
      camera={{ position: [0, 3.2, 6.2], fov: 38 }}
      gl={{ antialias: true, powerPreference: "default" }}
      style={{ width: "100%", height: "100%" }}
      onCreated={({ gl }) => {
        const handleLost = (e: Event) => {
          e.preventDefault();
          props.onContextLost?.();
        };
        gl.domElement.addEventListener("webglcontextlost", handleLost);
        cleanupRef.current = () => gl.domElement.removeEventListener("webglcontextlost", handleLost);
      }}
    >
      <color attach="background" args={["#f1ebde"]} />
      <ambientLight intensity={1.0} />
      <directionalLight castShadow shadow-normalBias={0.018} shadow-mapSize={[1024, 1024]} position={[5, 8, 5]} intensity={1.15} color="#fff7ea" />
      <directionalLight position={[-4, 3, -4]} intensity={0.45} color="#e5efe9" />
      <PaperDeskScene {...props} />
    </Canvas>
  );
}
