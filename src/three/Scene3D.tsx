/*
  The 3D hero: invoices and coins in several currencies floating in space, each invoice stamped
  VOUCHED, REVIEW or HOLD. Textures are drawn on a 2D canvas, so nothing is downloaded.
  Loaded lazily, paused when reduced motion is on, and hidden from screen readers.
*/
import { Canvas, useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";

type Stamp = "VOUCHED" | "REVIEW" | "HOLD";
const STAMP_COLOR: Record<Stamp, string> = { VOUCHED: "#0b8f91", REVIEW: "#c48a12", HOLD: "#c0392b" };

function invoiceTexture(stamp: Stamp, supplier: string, currency: string, seed: number) {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 672;
  const g = c.getContext("2d")!;
  g.fillStyle = "#fdfdfb";
  g.fillRect(0, 0, 512, 672);
  g.fillStyle = "#13233a";
  g.fillRect(0, 0, 512, 86);
  g.fillStyle = "#fff";
  g.font = "bold 30px system-ui, sans-serif";
  g.fillText("INVOICE", 32, 54);
  g.font = "18px system-ui, sans-serif";
  g.textAlign = "right";
  g.fillText(`#${(10000 + seed * 7919) % 99999}`, 480, 54);
  g.textAlign = "left";
  g.fillStyle = "#172033";
  g.font = "bold 22px system-ui, sans-serif";
  g.fillText(supplier, 32, 130);
  g.fillStyle = "#8b95a7";
  for (let i = 0; i < 2; i++) g.fillRect(32, 148 + i * 18, 220 - i * 60, 8);
  g.fillStyle = "#eef1f5";
  g.fillRect(32, 210, 448, 30);
  for (let i = 0; i < 6; i++) {
    g.fillStyle = i % 2 ? "#c9d0db" : "#aab4c3";
    g.fillRect(40, 262 + i * 40, 180 + ((seed * (i + 3)) % 90), 10);
    g.fillRect(400, 262 + i * 40, 70, 10);
  }
  g.fillStyle = "#172033";
  g.font = "bold 26px system-ui, sans-serif";
  g.textAlign = "right";
  g.fillText(`TOTAL ${currency}`, 480, 540);
  g.textAlign = "left";
  // Rubber stamp
  g.save();
  g.translate(300, 560);
  g.rotate(-0.2);
  g.strokeStyle = STAMP_COLOR[stamp];
  g.fillStyle = STAMP_COLOR[stamp];
  g.lineWidth = 7;
  g.globalAlpha = 0.9;
  g.strokeRect(-150, -48, 300, 84);
  g.font = "bold 50px system-ui, sans-serif";
  g.textAlign = "center";
  g.fillText(stamp, 0, 12);
  g.restore();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function coinTexture(symbol: string) {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(100, 90, 20, 128, 128, 128);
  grad.addColorStop(0, "#ffe9a8");
  grad.addColorStop(0.6, "#e0a93b");
  grad.addColorStop(1, "#9c6b14");
  g.fillStyle = grad;
  g.beginPath();
  g.arc(128, 128, 128, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = "rgba(120,80,10,.55)";
  g.lineWidth = 8;
  g.beginPath();
  g.arc(128, 128, 104, 0, Math.PI * 2);
  g.stroke();
  g.fillStyle = "#7a520c";
  g.font = `bold ${symbol.length > 1 ? 86 : 120}px system-ui, sans-serif`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(symbol, 128, 136);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function Invoice({ stamp, supplier, currency, seed, position, rotation, intro }: { stamp: Stamp; supplier: string; currency: string; seed: number; position: [number, number, number]; rotation: [number, number, number]; intro: boolean }) {
  const tex = useMemo(() => invoiceTexture(stamp, supplier, currency, seed), [stamp, supplier, currency, seed]);
  const mats = useMemo(() => {
    const edge = new THREE.MeshStandardMaterial({ color: "#e8ecf1", roughness: 0.8 });
    const face = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.65 });
    const back = new THREE.MeshStandardMaterial({ color: "#f3f4f6", roughness: 0.9 });
    return [edge, edge, edge, edge, face, back];
  }, [tex]);
  return (
    <Arrive to={position} delay={seed * 0.09} intro={intro}>
      <mesh rotation={rotation} material={mats} castShadow>
        <boxGeometry args={[1.5, 1.97, 0.025]} />
      </mesh>
    </Arrive>
  );
}

function Coin({ symbol, position, delay, intro }: { symbol: string; position: [number, number, number]; delay: number; intro: boolean }) {
  const tex = useMemo(() => coinTexture(symbol), [symbol]);
  const mats = useMemo(() => {
    const side = new THREE.MeshStandardMaterial({ color: "#c99a3a", metalness: 0.75, roughness: 0.32 });
    const face = new THREE.MeshStandardMaterial({ map: tex, metalness: 0.45, roughness: 0.35 });
    return [side, face, face];
  }, [tex]);
  const ref = useRef<THREE.Mesh>(null);
  useFrame((_, dt) => {
    if (ref.current) ref.current.rotation.z += dt * 0.6;
  });
  return (
    <Arrive to={position} delay={delay} intro={intro}>
      <mesh ref={ref} rotation={[Math.PI / 2, 0, 0]} material={mats}>
        <cylinderGeometry args={[0.36, 0.36, 0.07, 48]} />
      </mesh>
    </Arrive>
  );
}

/** Flies a child in from deep space to its place, once. */
function Arrive({ to, delay, intro, children }: { to: [number, number, number]; delay: number; intro: boolean; children: React.ReactNode }) {
  const ref = useRef<THREE.Group>(null);
  const t = useRef(intro ? -delay : 1);
  useFrame((_, dt) => {
    const g = ref.current;
    if (!g || t.current >= 1) return;
    t.current = Math.min(1, t.current + dt / 1.4);
    const p = Math.max(0, t.current);
    const e = 1 - Math.pow(1 - p, 4);
    g.position.set(to[0] * e, to[1] * e - (1 - e) * 1.5, to[2] - (1 - e) * 14);
    g.scale.setScalar(0.2 + 0.8 * e);
    g.rotation.y = (1 - e) * 2.4;
  });
  return (
    <group ref={ref} position={intro ? [0, -1.5, to[2] - 14] : to} scale={intro ? 0.2 : 1}>
      {children}
    </group>
  );
}

/** Gentle bob and sway, like drei's Float but without the extra bundle. */
function Float({ speed = 1, rotationIntensity = 1, floatIntensity = 1, seed = 0, children }: { speed?: number; rotationIntensity?: number; floatIntensity?: number; seed?: number; children: React.ReactNode }) {
  const ref = useRef<THREE.Group>(null);
  const offset = seed * 137.5;
  useFrame(({ clock }) => {
    const g = ref.current;
    if (!g || !speed) return;
    const t = offset + clock.elapsedTime * speed;
    g.rotation.x = (Math.cos((t / 4) * 1) / 8) * rotationIntensity;
    g.rotation.y = (Math.sin((t / 4) * 1) / 8) * rotationIntensity;
    g.rotation.z = (Math.sin((t / 4) * 1) / 20) * rotationIntensity;
    g.position.y = (Math.sin((t / 4) * 1) / 10) * floatIntensity;
  });
  return <group ref={ref}>{children}</group>;
}

/** Camera drifts toward the pointer for a gentle parallax. */
function Parallax({ strength }: { strength: number }) {
  useFrame(({ camera, pointer }) => {
    camera.position.x += (pointer.x * strength - camera.position.x) * 0.04;
    camera.position.y += (pointer.y * strength * 0.6 - camera.position.y) * 0.04;
    camera.lookAt(0, 0, 0);
  });
  return null;
}

const INVOICES: Array<{ stamp: Stamp; supplier: string; currency: string; position: [number, number, number]; rotation: [number, number, number] }> = [
  { stamp: "VOUCHED", supplier: "Berliner Kartonagen", currency: "EUR", position: [-2.6, 0.5, -0.6], rotation: [0.05, 0.42, -0.08] },
  { stamp: "HOLD", supplier: "Cascade Pallet Co.", currency: "USD", position: [0.15, 0.2, 0.3], rotation: [-0.06, -0.12, 0.05] },
  { stamp: "REVIEW", supplier: "Gulf Packaging", currency: "AED", position: [2.75, 0.65, -0.9], rotation: [0.08, -0.5, 0.1] },
  { stamp: "VOUCHED", supplier: "Kaveri Packaging", currency: "INR", position: [-1.2, -1.15, -2.2], rotation: [0.15, 0.25, 0.12] },
];
const COINS: Array<{ symbol: string; position: [number, number, number] }> = [
  { symbol: "$", position: [-3.9, -1.0, 0.6] },
  { symbol: "€", position: [1.55, 1.75, 0.9] },
  { symbol: "£", position: [3.95, -1.1, 0.2] },
  { symbol: "₹", position: [-1.55, 1.85, 0.7] },
  { symbol: "A$", position: [1.6, -1.55, 1.1] },
  { symbol: "¥", position: [-4.4, 1.45, -1.6] },
];

export default function Scene3D({ intro = false, still = false, compact = false }: { intro?: boolean; still?: boolean; compact?: boolean }) {
  return (
    <Canvas
      className="scene3d"
      dpr={[1, 1.75]}
      frameloop={still ? "demand" : "always"}
      camera={{ position: [0, 0, compact ? 9.5 : 10.5], fov: 42 }}
      gl={{ antialias: true, alpha: true, powerPreference: "low-power" }}
      aria-hidden="true"
    >
      <ambientLight intensity={0.85} />
      <directionalLight position={[3, 5, 6]} intensity={1.6} />
      <directionalLight position={[-5, -2, 3]} intensity={0.55} color="#7fd6d6" />
      <pointLight position={[0, 0, 4]} intensity={6} distance={12} color="#ffe2a6" />
      {INVOICES.map((v, i) => (
        <Float key={i} seed={i} speed={still ? 0 : 1.1 + i * 0.15} rotationIntensity={still ? 0 : 0.35} floatIntensity={still ? 0 : 0.6}>
          <Invoice {...v} seed={i + 1} intro={intro && !still} />
        </Float>
      ))}
      {COINS.map((c, i) => (
        <Float key={c.symbol} seed={i + 7} speed={still ? 0 : 1.6 + i * 0.2} rotationIntensity={still ? 0 : 0.8} floatIntensity={still ? 0 : 1}>
          <Coin symbol={c.symbol} position={c.position} delay={0.25 + i * 0.07} intro={intro && !still} />
        </Float>
      ))}
      {!still && <Parallax strength={0.6} />}
    </Canvas>
  );
}
