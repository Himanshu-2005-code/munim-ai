import { useEffect, useState } from "react";
import { motionOn, useStore } from "../store";
import { LogoMark } from "../ui/Logo";
import { Hero3D } from "./Hero3D";

/**
 * Opening animation on every full page load: invoices and coins fly in, the logo draws itself,
 * then the app fades up. Any key or click skips it. Off when motion is off or reduced.
 */
export function Splash() {
  const intro = useStore((s) => s.prefs.intro);
  const [phase, setPhase] = useState<"show" | "leave" | "gone">(() => (intro && motionOn() && !navigator.webdriver ? "show" : "gone"));
  useEffect(() => {
    if (phase !== "show") return;
    const leave = () => setPhase((p) => (p === "show" ? "leave" : p));
    const t1 = setTimeout(leave, 2300);
    addEventListener("keydown", leave, { once: true });
    addEventListener("pointerdown", leave, { once: true });
    return () => {
      clearTimeout(t1);
      removeEventListener("keydown", leave);
      removeEventListener("pointerdown", leave);
    };
  }, [phase]);
  useEffect(() => {
    if (phase !== "leave") return;
    const t = setTimeout(() => setPhase("gone"), 650);
    return () => clearTimeout(t);
  }, [phase]);
  if (phase === "gone") return null;
  return (
    <div className={`splash ${phase === "leave" ? "out" : ""}`} aria-hidden="true">
      <div className="splash-3d">
        <Hero3D intro />
      </div>
      <div className="splash-brand">
        <LogoMark size={76} />
        <h1>Vouch</h1>
        <p>Every invoice, checked before you pay.</p>
      </div>
      <span className="splash-skip">Press any key to skip</span>
    </div>
  );
}
