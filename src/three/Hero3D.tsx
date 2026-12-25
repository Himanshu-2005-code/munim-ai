import { Component, lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import { motionOn, useStore } from "../store";

const Scene3D = lazy(() => import("./Scene3D"));

class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** WebGL available? Checked once. */
let webgl: boolean | null = null;
function hasWebGL() {
  if (webgl == null) {
    try {
      const c = document.createElement("canvas");
      webgl = !!(c.getContext("webgl2") || c.getContext("webgl"));
    } catch {
      webgl = false;
    }
  }
  return webgl;
}

/** The floating 3D scene, lazily loaded. Falls back to the CSS backdrop if WebGL is missing. */
export function Hero3D({ intro = false, compact = false }: { intro?: boolean; compact?: boolean }) {
  const motion = useStore((s) => s.prefs.motion);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const id = requestAnimationFrame(() => setReady(hasWebGL()));
    return () => cancelAnimationFrame(id);
  }, []);
  if (!ready) return null;
  const still = !motionOn() || motion === "reduced";
  return (
    <Boundary>
      <Suspense fallback={null}>
        <Scene3D intro={intro} still={still} compact={compact} />
      </Suspense>
    </Boundary>
  );
}
