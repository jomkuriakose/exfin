/**
 * All encryption in ExFin. Uses only what the browser provides, and imports nothing from the rest of the app.
 *
 * Account key: 32 random bytes made on the device. Everything else is derived from it.
 */
export type Bytes = Uint8Array<ArrayBuffer>;
const utf8 = new TextEncoder();
export const text = (s: string) => utf8.encode(s) as Bytes;
export const random = (n: number): Bytes => crypto.getRandomValues(new Uint8Array(n));
export const join = (...parts: Uint8Array[]): Bytes => {
  const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};
export const b64 = (u: Uint8Array): string => {
  let s = '';
  for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768));
  return btoa(s);
};
export const unb64 = (s: string): Bytes => Uint8Array.from(atob(s), c => c.charCodeAt(0));

/** AES-256-GCM. `label` is checked when opening, so a box cannot be passed off as a different one. */
export async function seal(key: CryptoKey, data: Bytes, label: string | Bytes): Promise<Bytes> {
  const iv = random(12),
    additionalData = typeof label === 'string' ? text(label) : label;
  return join(iv, new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData }, key, data)));
}
/** Throws when the key is wrong or anything was changed. */
export async function open(key: CryptoKey, box: Bytes, label: string | Bytes): Promise<Bytes> {
  const additionalData = typeof label === 'string' ? text(label) : label;
  return new Uint8Array(
    await crypto.subtle.decrypt({ name: 'AES-GCM', iv: box.slice(0, 12), additionalData }, key, box.slice(12)),
  );
}

const hkdf = (secret: Bytes) => crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveKey']);
const AES = { name: 'AES-GCM', length: 256 };
/** A key for one purpose, from a secret that is already random. */
const derive = (base: CryptoKey, purpose: string, salt: Bytes = new Uint8Array(32)) =>
  crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt, info: text(purpose) }, base, AES, false, [
    'encrypt',
    'decrypt',
  ]);
export const keyFromSecret = async (secret: Bytes, salt: Bytes, purpose: string) =>
  derive(await hkdf(secret), purpose, salt);

/** A key from something a person chose. Slow on purpose, so guessing is slow too. */
export const PASS_ROUNDS = 600_000;
export async function keyFromPassphrase(passphrase: string, salt: Bytes, iterations = PASS_ROUNDS) {
  const raw = await crypto.subtle.importKey('raw', text(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, raw, AES, false, [
    'encrypt',
    'decrypt',
  ]);
}

/** The keys in use while ExFin is open. None can be read out again, only used. */
export interface Keys {
  data: CryptoKey;
  index: CryptoKey;
  backup: (salt: Bytes) => Promise<CryptoKey>;
}
export async function openKeys(accountKey: Bytes): Promise<Keys> {
  const base = await hkdf(accountKey);
  return {
    data: await derive(base, 'exfin/data'),
    index: await crypto.subtle.deriveKey(
      { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: text('exfin/index') },
      base,
      { name: 'HMAC', hash: 'SHA-256', length: 256 },
      false,
      ['sign'],
    ),
    backup: salt => derive(base, 'exfin/backup', salt),
  };
}
/** A stored name that says nothing about the record, yet is always the same for the same record. */
export const hiddenName = async (index: CryptoKey, name: string) =>
  b64(new Uint8Array(await crypto.subtle.sign('HMAC', index, text(name))).slice(0, 18));
/** A key that works only in this browser. It can be stored, but not read out by any script. */
export const deviceKey = () => crypto.subtle.generateKey(AES, false, ['encrypt', 'decrypt']) as Promise<CryptoKey>;

/**
 * A pair of keys for people who share no secret yet. Anyone may have `pub`. What `pairSecret` makes from my
 * private key and your public one is the same as from yours and mine, and nobody else can work it out.
 */
export interface Pair {
  pub: string;
  priv: string;
}
const CURVE = { name: 'ECDH', namedCurve: 'P-256' };
export async function newPair(): Promise<Pair> {
  const p = (await crypto.subtle.generateKey(CURVE, true, ['deriveBits'])) as CryptoKeyPair;
  return {
    pub: b64(new Uint8Array(await crypto.subtle.exportKey('raw', p.publicKey))),
    priv: b64(new Uint8Array(await crypto.subtle.exportKey('pkcs8', p.privateKey))),
  };
}
export async function pairSecret(priv: string, pub: string): Promise<Bytes> {
  const mine = await crypto.subtle.importKey('pkcs8', unb64(priv), CURVE, false, ['deriveBits']),
    theirs = await crypto.subtle.importKey('raw', unb64(pub), CURVE, false, []);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: theirs }, mine, 256));
}
