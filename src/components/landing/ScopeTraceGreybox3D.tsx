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
 * Strict GREYBOX 3D scene (flat matte neutral materials, ZERO textures yet).
 * Driven smoothly and reversibly by scroll progress p in [0, 1]:
 *   0.00–0.16  Folded note on round desk + paper tools
 *   0.16–0.34  Note flap opens
 *   0.34–0.58  Paper house pops up (Confirmed solid, Unclear foggy, Missing empty wireframe)
 *   0.58–0.78  New request adds an upper floor
 *   0.78–0.92  House + floor fold cleanly back into a neat flat brief stack
 *   0.92–1.00  Resting neat brief presentation
 */
function PaperDeskGreybox({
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

  const missingBox = useMemo(() => new THREE.BoxGeometry(1.05, 0.9, 1.05), []);
  const missingEdges = useMemo(() => new THREE.EdgesGeometry(missingBox), [missingBox]);

  useEffect(() => {
    return () => {
      missingEdges.dispose();
      missingBox.dispose();
    };
  }, [missingBox, missingEdges]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    smoothedP.current = THREE.MathUtils.lerp(
      smoothedP.current,
      progressRef.current,
      1 - Math.exp(-8 * dt),
    );
    const p = smoothedP.current;

    // Gentle camera-facing desk rotation across scroll (completely reversible)
    if (rigRef.current) {
      rigRef.current.rotation.y =
        -0.38 + p * 0.65 + Math.sin(state.clock.elapsedTime * 0.25) * 0.025;
      rigRef.current.position.y = -0.35 + segment(p, 0.34, 0.62) * -0.15;
    }

    // Scene 2: Note flap opens smoothly
    const openT = smooth(segment(p, 0.14, 0.34));
    if (flapRef.current) {
      flapRef.current.rotation.x = -openT * (Math.PI * 0.92);
    }

    // Scene 3: Paper house pops up out of opened note
    const popUpT = smooth(segment(p, 0.34, 0.56));
    // Scene 5: House folds down flat into brief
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

    // Scene 4: New request drops / adds an upper floor
    const floorT = smooth(segment(p, 0.58, 0.75)) * (1 - foldT);
    if (addedFloorRef.current) {
      addedFloorRef.current.visible = floorT > 0.02;
      addedFloorRef.current.position.y = 1.05 + (1 - floorT) * 1.1;
      addedFloorRef.current.scale.set(1, Math.max(0.01, floorT), 1);
    }

    // Roof rises smoothly above the added floor
    if (roofRef.current) {
      roofRef.current.position.y = 0.98 + floorT * 0.86;
    }

    // Note hides gently only after house fully flattens into final brief
    if (noteGroupRef.current) {
      noteGroupRef.current.scale.setScalar(1 - foldT * 0.15);
    }

    // Scene 5–6: Neat folded brief sheet emerges on the desk
    if (briefRef.current) {
      briefRef.current.visible = foldT > 0.08;
      briefRef.current.scale.set(1, 0.2 + 0.8 * foldT, 1);
      briefRef.current.position.y = 0.09 + foldT * 0.14;
      briefRef.current.rotation.y = (1 - foldT) * -0.4;
    }
  });

  const highlightColor = (room: RoomId, base: string) =>
    selectedRoom === room ? "#4a4a4a" : base;

  return (
    <group ref={rigRef}>
      {/* Round desk (simple cylinder greybox) */}
      <mesh position={[0, -0.18, 0]} receiveShadow>
        <cylinderGeometry args={[3.3, 3.15, 0.36, 48]} />
        <meshStandardMaterial color="#d9d9d9" roughness={0.95} />
      </mesh>
      <mesh position={[0, -0.9, 0]}>
        <cylinderGeometry args={[0.45, 0.65, 1.2, 24]} />
        <meshStandardMaterial color="#bdbdbd" roughness={0.95} />
      </mesh>

      {/* Simple greybox paper tools on desk */}
      {/* Pencil */}
      <group position={[-2.05, 0.06, 0.85]} rotation={[0, 0.52, Math.PI / 2]}>
        <mesh>
          <cylinderGeometry args={[0.045, 0.045, 1.5, 6]} />
          <meshStandardMaterial color="#a8a8a8" roughness={0.9} />
        </mesh>
        <mesh position={[0, 0.84, 0]}>
          <coneGeometry args={[0.045, 0.18, 6]} />
          <meshStandardMaterial color="#707070" roughness={0.9} />
        </mesh>
      </group>

      {/* Triangular ruler */}
      <mesh position={[2.0, 0.03, 0.9]} rotation={[-Math.PI / 2, 0, -0.45]}>
        <cylinderGeometry args={[0.68, 0.68, 0.04, 3]} />
        <meshStandardMaterial color="#c8c8c8" roughness={0.95} />
      </mesh>

      {/* Small loose paper sheets stack */}
      <group position={[-1.95, 0.04, -1.05]} rotation={[0, 0.25, 0]}>
        <mesh position={[0, 0, 0]}>
          <boxGeometry args={[0.85, 0.03, 1.05]} />
          <meshStandardMaterial color="#e8e8e8" roughness={0.95} />
        </mesh>
        <mesh position={[0.05, 0.03, -0.04]} rotation={[0, -0.1, 0]}>
          <boxGeometry args={[0.85, 0.03, 1.05]} />
          <meshStandardMaterial color="#efefef" roughness={0.95} />
        </mesh>
      </group>

      {/* Folded note base (Scenes 1–2) */}
      <group ref={noteGroupRef} position={[0, 0.04, 0]}>
        {/* Bottom sheet */}
        <mesh receiveShadow>
          <boxGeometry args={[3.4, 0.05, 1.7]} />
          <meshStandardMaterial color="#ededed" roughness={0.95} />
        </mesh>

        {/* Hinged top flap opening backward */}
        <group ref={flapRef} position={[0, 0.035, -0.85]}>
          <mesh position={[0, 0.015, 0.85]}>
            <boxGeometry args={[3.4, 0.04, 1.7]} />
            <meshStandardMaterial color="#dfdfdf" roughness={0.95} />
          </mesh>
          {/* Folded note seal tab */}
          <mesh position={[0, 0.045, 1.55]}>
            <boxGeometry args={[0.6, 0.025, 0.24]} />
            <meshStandardMaterial color="#9e9e9e" roughness={0.9} />
          </mesh>
        </group>
      </group>

      {/* Pop-up paper house (Scene 3–4) */}
      <group ref={houseRef} position={[0, 0.08, 0]}>
        {/* Floor slab */}
        <mesh position={[0, -0.42, 0]} receiveShadow>
          <boxGeometry args={[3.35, 0.06, 1.3]} />
          <meshStandardMaterial color="#cfcfcf" roughness={0.95} />
        </mesh>

        {/* ROOM 1: CONFIRMED — Solid paper block */}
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
              color={highlightColor("confirmed", "#9e9e9e")}
              roughness={0.9}
            />
          </mesh>
          {/* Simple cutout door */}
          <mesh position={[0, -0.2, 0.54]}>
            <boxGeometry args={[0.28, 0.45, 0.04]} />
            <meshStandardMaterial color="#6e6e6e" roughness={0.95} />
          </mesh>
        </group>

        {/* ROOM 2: UNCLEAR — Foggy translucent block */}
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
              color={highlightColor("unclear", "#cfcfcf")}
              transparent
              opacity={selectedRoom === "unclear" ? 0.65 : 0.42}
              roughness={1}
            />
          </mesh>
          {/* Inner fog block */}
          <mesh>
            <boxGeometry args={[0.62, 0.5, 0.62]} />
            <meshStandardMaterial
              color="#b5b5b5"
              transparent
              opacity={0.35}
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
          {/* Invisible hit target so clicking anywhere inside the empty room works */}
          <mesh>
            <boxGeometry args={[1.05, 0.9, 1.05]} />
            <meshBasicMaterial transparent opacity={0.05} color="#707070" />
          </mesh>
          <lineSegments geometry={missingEdges}>
            <lineBasicMaterial
              color={selectedRoom === "missing" ? "#222222" : "#666666"}
            />
          </lineSegments>
        </group>

        {/* Scene 4: New request adds an upper floor */}
        <group ref={addedFloorRef} position={[0, 1.05, 0]}>
          <mesh castShadow>
            <boxGeometry args={[3.28, 0.78, 1.06]} />
            <meshStandardMaterial color="#7e7e7e" roughness={0.92} />
          </mesh>
          {/* Window cutouts to read clearly as an added floor */}
          {[-1.0, 0, 1.0].map((x) => (
            <mesh key={x} position={[x, 0, 0.55]}>
              <boxGeometry args={[0.42, 0.34, 0.03]} />
              <meshStandardMaterial color="#dcdcdc" roughness={0.9} />
            </mesh>
          ))}
        </group>

        {/* Simple gable roof prism */}
        <group ref={roofRef} position={[0, 0.98, 0]}>
          <mesh rotation={[0, Math.PI / 4, 0]}>
            <cylinderGeometry args={[0.0, 2.45, 0.55, 4]} />
            <meshStandardMaterial color="#b4b4b4" roughness={0.95} />
          </mesh>
        </group>
      </group>

      {/* Scene 5–6: Neat folded brief sheet stack */}
      <group ref={briefRef} position={[0, 0.2, 0]} visible={false}>
        <mesh castShadow>
          <boxGeometry args={[2.1, 0.08, 2.6]} />
          <meshStandardMaterial color="#e6e6e6" roughness={0.95} />
        </mesh>
        {/* Header stripe */}
        <mesh position={[0, 0.048, -0.95]}>
          <boxGeometry args={[1.7, 0.01, 0.32]} />
          <meshStandardMaterial color="#6e6e6e" roughness={0.9} />
        </mesh>
        {/* Summary bars representing neat checklist lines */}
        {[-0.4, -0.05, 0.3, 0.65].map((z, i) => (
          <mesh key={z} position={[-0.1 + i * 0.03, 0.048, z]}>
            <boxGeometry args={[1.55 - (i % 2) * 0.25, 0.01, 0.14]} />
            <meshStandardMaterial color="#b0b0b0" roughness={0.9} />
          </mesh>
        ))}
      </group>
    </group>
  );
}

export default function ScopeTraceGreybox3D(props: SceneProps) {
  return (
    <Canvas
      dpr={[1, 1.5]}
      camera={{ position: [0, 3.2, 6.2], fov: 38 }}
      gl={{ antialias: true, powerPreference: "default" }}
      style={{ width: "100%", height: "100%" }}
    >
      <color attach="background" args={["#ecebe7"]} />
      <ambientLight intensity={0.95} />
      <directionalLight position={[5, 8, 5]} intensity={1.1} />
      <directionalLight position={[-4, 3, -4]} intensity={0.45} />
      <PaperDeskGreybox {...props} />
    </Canvas>
  );
}
