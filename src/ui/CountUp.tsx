import { useEffect, useRef, useState } from "react";
import { motionOn } from "../store";

/** A number that counts up when it first appears or changes. Respects reduced motion. */
export function CountUp({ value, format, ms = 900 }: { value: number; format: (n: number) => string; ms?: number }) {
  const [shown, setShown] = useState(motionOn() ? 0 : value);
  const from = useRef(motionOn() ? 0 : value);
  useEffect(() => {
    if (!motionOn()) {
      from.current = value;
      const id = requestAnimationFrame(() => setShown(value));
      return () => cancelAnimationFrame(id);
    }
    const start = performance.now(),
      a = from.current;
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / ms);
      const e = 1 - Math.pow(1 - p, 3);
      setShown(a + (value - a) * e);
      if (p < 1) raf = requestAnimationFrame(tick);
      else from.current = value;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, ms]);
  return <span aria-label={format(value)}>{format(Number.isInteger(value) ? Math.round(shown) : shown)}</span>;
}
