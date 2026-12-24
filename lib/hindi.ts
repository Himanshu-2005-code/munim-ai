/*
  Hindi helpers for the voice Clerk. Chrome's Hindi speech-to-text returns Devanagari
  ("कावेरी का बिल तीन सौ बॉक्स"), so the rule parser first turns it into plain Latin
  ("kaveri ka bil 300 boks") and turns Hindi number words into digits.
*/

const VOWELS: Record<string, string> = { "अ": "a", "आ": "a", "इ": "i", "ई": "i", "उ": "u", "ऊ": "u", "ऋ": "ri", "ए": "e", "ऐ": "ai", "ओ": "o", "औ": "au", "ऑ": "o", "ऍ": "e" };
const MATRAS: Record<string, string> = { "ा": "a", "ि": "i", "ी": "i", "ु": "u", "ू": "u", "ृ": "ri", "े": "e", "ै": "ai", "ो": "o", "ौ": "au", "ॉ": "o", "ॅ": "e" };
const CONS: Record<string, string> = {
  "क": "k", "ख": "kh", "ग": "g", "घ": "gh", "ङ": "n", "च": "ch", "छ": "chh", "ज": "j", "झ": "jh", "ञ": "n",
  "ट": "t", "ठ": "th", "ड": "d", "ढ": "dh", "ण": "n", "त": "t", "थ": "th", "द": "d", "ध": "dh", "न": "n",
  "प": "p", "फ": "ph", "ब": "b", "भ": "bh", "म": "m", "य": "y", "र": "r", "ल": "l", "व": "v", "श": "sh",
  "ष": "sh", "स": "s", "ह": "h", "क़": "q", "ख़": "kh", "ग़": "g", "ज़": "z", "ड़": "r", "ढ़": "rh", "फ़": "f", "य़": "y",
};
const NUKTA = "़";
const HALANT = "्";
const DIGITS = "०१२३४५६७८९";

export const hasDevanagari = (s: string) => /[\u0900-\u097F]/.test(s);

/** Devanagari → simple Latin, dropping the silent "a" at the end of words. Latin text passes through. */
export function toLatin(text: string): string {
  let out = "";
  const ch = [...text.normalize("NFC")];
  for (let i = 0; i < ch.length; i++) {
    let c = ch[i];
    if (ch[i + 1] === NUKTA && CONS[c + NUKTA]) {
      c = c + NUKTA;
      i++;
    }
    const d = DIGITS.indexOf(c);
    if (d >= 0) out += String(d);
    else if (VOWELS[c]) out += VOWELS[c];
    else if (MATRAS[c]) out += MATRAS[c];
    else if (c === "ं" || c === "ँ") out += "n";
    else if (c === "ः") out += "h";
    else if (c === HALANT || c === NUKTA) continue;
    else if (CONS[c]) {
      out += CONS[c];
      const next = ch[i + 1];
      const nextIsLetter = next !== undefined && /[\u0900-\u097F]/.test(next);
      // Inherent "a" unless a matra or halant follows, or the word ends here.
      if (nextIsLetter && !MATRAS[next] && next !== HALANT && next !== NUKTA && next !== "ं" && next !== "ँ") out += "a";
      else if (next === "ं" || next === "ँ") out += "a";
    } else if (c === "।") out += ".";
    else out += c;
  }
  return out;
}

/* Hindi number words 1–100, written in Devanagari; their Latin forms are worked out by toLatin so both spellings match. */
const HINDI_NUMBERS =
  "एक दो तीन चार पांच छह सात आठ नौ दस ग्यारह बारह तेरह चौदह पंद्रह सोलह सत्रह अठारह उन्नीस बीस इक्कीस बाईस तेईस चौबीस पच्चीस छब्बीस सत्ताईस अट्ठाईस उनतीस तीस इकतीस बत्तीस तैंतीस चौंतीस पैंतीस छत्तीस सैंतीस अड़तीस उनतालीस चालीस इकतालीस बयालीस तैंतालीस चवालीस पैंतालीस छियालीस सैंतालीस अड़तालीस उनचास पचास इक्यावन बावन तिरपन चौवन पचपन छप्पन सत्तावन अट्ठावन उनसठ साठ इकसठ बासठ तिरसठ चौंसठ पैंसठ छियासठ सड़सठ अड़सठ उनहत्तर सत्तर इकहत्तर बहत्तर तिहत्तर चौहत्तर पचहत्तर छिहत्तर सतहत्तर अठहत्तर उन्यासी अस्सी इक्यासी बयासी तिरासी चौरासी पचासी छियासी सत्तासी अट्ठासी नवासी नब्बे इक्यानवे बानवे तिरानवे चौरानवे पचानवे छियानवे सत्तानवे अट्ठानवे निन्यानवे";
const SMALL = new Map<string, number>();
HINDI_NUMBERS.split(" ").forEach((w, i) => SMALL.set(toLatin(w), i + 1));
// Common typed Hinglish spellings and variants.
for (const [w, n] of Object.entries({ ek: 1, do: 2, teen: 3, char: 4, paanch: 5, panch: 5, chhe: 6, chha: 6, chhah: 6, saat: 7, aath: 8, nau: 9, das: 10, gyarah: 11, barah: 12, pandrah: 15, solah: 16, atharah: 18, bees: 20, pachchees: 25, pachees: 25, tees: 30, chalees: 40, pachaas: 50, saath: 60, chausath: 64, chaunsath: 64, sattar: 70, assi: 80, nabbe: 90 })) SMALL.set(w, n);
const SCALE: Record<string, number> = { sau: 100, so: 100, hajar: 1000, hazar: 1000, hazaar: 1000, hajaar: 1000, lakh: 100000, lac: 100000, karor: 10000000, crore: 10000000 };

/** Replace runs of Hindi number words with digits: "teen sau chausath" → "364", "do lakh pachas hajar" → "250000". */
export function hindiNumbersToDigits(latin: string): string {
  const out: string[] = [];
  let total = 0,
    current = 0,
    inNum = false;
  const flush = () => {
    if (inNum) out.push(String(total + current));
    total = current = 0;
    inNum = false;
  };
  for (const raw of latin.split(/\s+/).filter(Boolean)) {
    const m = raw.match(/^(.*?)([,.;:!?]*)$/)!;
    const w = m[1].toLowerCase();
    const trail = m[2];
    // "kar do" / "hata do" means "do it", not the number two.
    const verbDo = w === "do" && /^(kar|de|hata|rok|dikha|bata|chala|dal|daal|jod|bhej|le|ho|lagao|laga)$/i.test(out.at(-1) ?? "") && !inNum;
    const small = verbDo ? undefined : (SMALL.get(w) ?? (/^\d+(\.\d+)?$/.test(w) ? Number(w) : undefined));
    const scale = SCALE[w];
    if (small !== undefined) {
      if (inNum && current % 100 !== 0) flush(); // "300 64" are two numbers; "teen sau chausath" is one
      current += small;
      inNum = true;
    } else if (scale && inNum) {
      if (scale === 100) current = (current || 1) * 100;
      else {
        total += (current || 1) * scale;
        current = 0;
      }
    } else {
      flush();
      out.push(m[1]);
    }
    if (trail) {
      flush();
      out[out.length - 1] += trail;
    }
  }
  flush();
  return out.join(" ");
}

/** Consonant outline of a name, so "Kaveri" and "kaavaeri" from Hindi speech still match. */
export const nameKey = (s: string) =>
  toLatin(s)
    .toLowerCase()
    .replace(/[^a-z]/g, "")
    .replace(/h/g, "")
    .replace(/[aeiouy]/g, "")
    .replace(/c|q/g, "k")
    .replace(/z/g, "j")
    .replace(/f/g, "p")
    .replace(/w/g, "v")
    .replace(/(.)\1+/g, "$1");

/** True if a spoken name (any script) matches a supplier name, word by word on consonant outlines. */
export function sameName(spoken: string, name: string): boolean {
  const a = spoken.split(/\s+/).map(nameKey).filter((k) => k.length >= 2);
  const b = new Set(name.split(/\s+/).map(nameKey).filter((k) => k.length >= 2));
  return a.some((k) => b.has(k));
}
