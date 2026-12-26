/*
  E-mail inbox import. Most supplier invoices arrive by e-mail, so Vouch reads a saved
  e-mail (.eml, "Download message" in Gmail or Outlook) and takes out the invoice
  attachments. It also reads the e-mail itself for the signs of invoice fraud that
  the PDF alone can't show: a reply address at another domain, or a "new bank details"
  request in the body. Pure code, no AI, runs in the browser.
*/

export interface EmlAttachment {
  name: string;
  type: string;
  bytes: Uint8Array;
}
export interface EmlWarning {
  code: "reply-elsewhere" | "bank-change" | "urgent-pay" | "free-mail" | "lookalike-domain";
  title: string;
  detail: string;
}
export interface ParsedEml {
  from: string;
  fromAddress: string;
  fromDomain: string;
  replyTo: string;
  subject: string;
  date: string;
  body: string;
  attachments: EmlAttachment[];
  warnings: EmlWarning[];
}

type Headers = Record<string, string>;

function splitHead(raw: string): [Headers, string] {
  const i = raw.search(/\r?\n\r?\n/);
  const head = i < 0 ? raw : raw.slice(0, i);
  const body = i < 0 ? "" : raw.slice(i).replace(/^\r?\n\r?\n/, "");
  const h: Headers = {};
  for (const line of head.replace(/\r?\n[ \t]+/g, " ").split(/\r?\n/)) {
    const m = line.match(/^([\w-]+):\s*(.*)$/);
    if (m) h[m[1].toLowerCase()] ??= m[2];
  }
  return [h, body];
}

function param(value: string, name: string): string {
  const m = value.match(new RegExp(`${name}\\*?=\\s*(?:"([^"]*)"|([^;\\s]+))`, "i"));
  const v = m ? (m[1] ?? m[2]) : "";
  // RFC 2231: filename*=UTF-8''Invoice%20123.pdf
  const ext = v.match(/^[\w-]+'[\w-]*'(.*)$/);
  return decodeWords(ext ? decodeURIComponent(ext[1]) : v);
}

const latin1 = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);
const utf8 = (b: Uint8Array) => new TextDecoder("utf-8", { fatal: false }).decode(b);

function b64(s: string): Uint8Array {
  const clean = s.replace(/[^A-Za-z0-9+/=]/g, "");
  return latin1(atob(clean));
}
function qp(s: string): Uint8Array {
  const t = s.replace(/=\r?\n/g, "");
  const out: number[] = [];
  for (let i = 0; i < t.length; i++) {
    if (t[i] === "=" && /^[0-9A-F]{2}$/i.test(t.slice(i + 1, i + 3))) {
      out.push(parseInt(t.slice(i + 1, i + 3), 16));
      i += 2;
    } else out.push(t.charCodeAt(i) & 0xff);
  }
  return Uint8Array.from(out);
}

/** "=?UTF-8?B?...?=" and "=?UTF-8?Q?...?=" header words. */
export function decodeWords(s: string): string {
  return s.replace(/=\?([\w-]+)\?([BQ])\?([^?]*)\?=/gi, (_, _cs, enc: string, text: string) => {
    try {
      return utf8(enc.toUpperCase() === "B" ? b64(text) : qp(text.replace(/_/g, " ")));
    } catch {
      return text;
    }
  });
}

function decodeBody(body: string, encoding = ""): Uint8Array {
  const e = encoding.toLowerCase().trim();
  if (e === "base64") return b64(body);
  if (e === "quoted-printable") return qp(body);
  return latin1(body);
}

function walk(raw: string, out: { text: string[]; html: string[]; files: EmlAttachment[] }, depth = 0) {
  if (depth > 6) return;
  const [h, body] = splitHead(raw);
  const ctype = h["content-type"] ?? "text/plain";
  const type = ctype.split(";")[0].trim().toLowerCase();
  const disp = h["content-disposition"] ?? "";
  if (type.startsWith("multipart/")) {
    const boundary = param(ctype, "boundary");
    if (!boundary) return;
    const parts = body.split(new RegExp(`\\r?\\n?--${boundary.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:--)?[ \\t]*\\r?\\n?`));
    for (const p of parts) if (p.trim()) walk(p, out, depth + 1);
    return;
  }
  if (type === "message/rfc822") return walk(body, out, depth + 1);
  const name = param(disp, "filename") || param(ctype, "name");
  const bytes = decodeBody(body, h["content-transfer-encoding"]);
  if (name || /attachment/i.test(disp) || (!type.startsWith("text/") && type !== "")) {
    const guessed = type === "application/octet-stream" && /\.pdf$/i.test(name) ? "application/pdf" : type;
    out.files.push({ name: name || `attachment.${type.split("/")[1] ?? "bin"}`, type: guessed, bytes });
  } else if (type === "text/html") out.html.push(utf8(bytes));
  else out.text.push(utf8(bytes));
}

const FREE_MAIL = /^(gmail|googlemail|yahoo|ymail|outlook|hotmail|live|aol|icloud|me|proton|protonmail|gmx|mail|yandex|rediffmail|zoho)\.[a-z.]+$/i;
const htmlToText = (h: string) =>
  h
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>|<\/p>|<\/div>|<\/tr>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/[ \t]+/g, " ")
    .trim();
const addressOf = (s: string) => (s.match(/<([^>]+)>/)?.[1] ?? s.match(/[\w.+-]+@[\w.-]+/)?.[0] ?? "").trim().toLowerCase();
/** The registrable part of a domain, good enough for comparing senders: "billing.acme.co.uk" → "acme.co.uk". */
export function baseDomain(d: string): string {
  const p = d.toLowerCase().split(".").filter(Boolean);
  const two = /^(co|com|net|org|gov|ac|edu)$/.test(p.at(-2) ?? "") && (p.at(-1) ?? "").length === 2;
  return p.slice(two ? -3 : -2).join(".");
}

export function parseEml(raw: string, supplierDomains: string[] = []): ParsedEml {
  const [h] = splitHead(raw);
  const out = { text: [] as string[], html: [] as string[], files: [] as EmlAttachment[] };
  walk(raw, out);
  const from = decodeWords(h["from"] ?? "");
  const fromAddress = addressOf(from);
  const fromDomain = fromAddress.split("@")[1] ?? "";
  const replyTo = addressOf(decodeWords(h["reply-to"] ?? ""));
  const body = (out.text.join("\n").trim() || htmlToText(out.html.join("\n"))).slice(0, 20000);
  const subject = decodeWords(h["subject"] ?? "");
  const warnings: EmlWarning[] = [];
  const replyDomain = replyTo.split("@")[1] ?? "";
  if (replyTo && replyDomain && baseDomain(replyDomain) !== baseDomain(fromDomain))
    warnings.push({ code: "reply-elsewhere", title: "Replies go to a different company", detail: `Sent from ${fromAddress}, but a reply would go to ${replyTo}. Fraudsters do this to take over the conversation about payment.` });
  if (FREE_MAIL.test(fromDomain))
    warnings.push({ code: "free-mail", title: "Sent from a free e-mail account", detail: `${fromDomain} is a free mailbox anyone can open. Check the supplier's usual address before you pay.` });
  const text = `${subject}\n${body}`;
  if (/\b(new|changed?|updated?|different)\b[^.\n]{0,40}\b(bank|account|iban|payment) (details|information|account|number)\b|\b(bank|account) (details|information) (have|has) (been )?(changed|updated)\b|\bplease (update|amend) (our|the) (bank|payment)/i.test(text))
    warnings.push({ code: "bank-change", title: "Asks you to pay a new bank account", detail: "The e-mail says the supplier's bank details changed. This is the most common invoice fraud. Call the supplier on a number you already have before paying." });
  if (/\b(urgent(ly)?|immediately|today|within 24 hours|overdue|final notice|asap)\b/i.test(text) && /\b(pay|payment|transfer|remit)\b/i.test(text))
    warnings.push({ code: "urgent-pay", title: "Pressure to pay now", detail: "Urgency is used so the payment skips the usual checks." });
  for (const known of supplierDomains) {
    const a = baseDomain(known), b = baseDomain(fromDomain);
    if (a && b && a !== b && lev(a, b) <= 2) {
      warnings.push({ code: "lookalike-domain", title: "Look-alike of a supplier's domain", detail: `${fromDomain} looks like ${known}, but is not the same.` });
      break;
    }
  }
  return { from, fromAddress, fromDomain, replyTo, subject, date: h["date"] ?? "", body, attachments: out.files, warnings };
}

function lev(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
