import { useEffect, useRef, useState } from "react";

/* The Web Speech API isn't in TypeScript's DOM types yet. */
interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start(): void;
  stop(): void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
}
type Ctor = new () => SpeechRecognitionLike;

function getCtor(): Ctor | null {
  const w = window as unknown as { SpeechRecognition?: Ctor; webkitSpeechRecognition?: Ctor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/** Speech-to-text in Indian English or Hindi. Final text is handed to onFinal when the user stops speaking. */
export function useSpeech(lang: "en-IN" | "hi-IN", onFinal: (text: string) => void) {
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState("");
  const [error, setError] = useState("");
  const rec = useRef<SpeechRecognitionLike | null>(null);
  const finalText = useRef("");
  const cb = useRef(onFinal);
  useEffect(() => {
    cb.current = onFinal;
  }, [onFinal]);
  const supported = typeof window !== "undefined" && !!getCtor();

  function start() {
    const C = getCtor();
    if (!C) return;
    setError("");
    finalText.current = "";
    const r = new C();
    r.lang = lang;
    r.interimResults = true;
    r.continuous = false;
    r.onresult = (e) => {
      let live = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        if (res.isFinal) finalText.current += res[0].transcript + " ";
        else live += res[0].transcript;
      }
      setInterim((finalText.current + live).trim());
    };
    r.onerror = (e) => setError(e.error === "not-allowed" ? "Microphone permission was blocked. Allow it in the address bar, or type instead." : e.error === "no-speech" ? "I didn't hear anything. Try again." : `Voice error: ${e.error}`);
    r.onend = () => {
      setListening(false);
      const text = finalText.current.trim();
      if (text) cb.current(text);
    };
    rec.current = r;
    r.start();
    setListening(true);
  }
  function stop() {
    rec.current?.stop();
  }
  return { supported, listening, interim, error, start, stop, setInterim };
}

/** Read a short reply aloud with the device's own voice. */
export function say(text: string, lang: "en-IN" | "hi-IN") {
  if (!("speechSynthesis" in window)) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = lang;
  const v = speechSynthesis.getVoices().find((x) => x.lang === lang);
  if (v) u.voice = v;
  speechSynthesis.speak(u);
}
