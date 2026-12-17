/**
 * Lightweight wrapper around localStorage for developer-tier "secrets"
 * (API keys the user provides). This is OBFUSCATION, not encryption —
 * any JS running in the page can still recover the value. It defends
 * against:
 *   - Casual inspection via DevTools → Application → localStorage
 *   - Sharing log output that contains a stringified localStorage dump
 *
 * If you ever move to a real secret store (server-side secrets endpoint,
 * OS keychain, etc.), replace the body of these functions; callers use
 * the same API and won't need to change.
 *
 * Added in Phase 3 of the the content-studio prototype security hardening.
 */

const STORAGE_PREFIX = "reelchain_sec_v1::";

// Derive a per-origin key from the document URL. Not a security boundary,
// but makes it harder to copy localStorage between environments blindly.
function getOriginKey() {
  const src =
    typeof window !== "undefined"
      ? window.location.origin + "::reelchain-secret-key-v1"
      : "server::reelchain-secret-key-v1";
  // Tiny non-crypto hash → 8-char seed (FNV-1a variant)
  let h = 2166136261 >>> 0;
  for (let i = 0; i < src.length; i++) {
    h ^= src.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h.toString(36).padStart(8, "0");
}

function xorEncode(value, seed) {
  const out = new Array(value.length);
  for (let i = 0; i < value.length; i++) {
    out[i] = String.fromCharCode(
      value.charCodeAt(i) ^ seed.charCodeAt(i % seed.length)
    );
  }
  // btoa handles arbitrary latin-1 — XOR output fits
  return btoa(out.join(""));
}

function xorDecode(encoded, seed) {
  try {
    const raw = atob(encoded);
    const out = new Array(raw.length);
    for (let i = 0; i < raw.length; i++) {
      out[i] = String.fromCharCode(
        raw.charCodeAt(i) ^ seed.charCodeAt(i % seed.length)
      );
    }
    return out.join("");
  } catch {
    return null;
  }
}

export function setSecret(key, value) {
  if (value == null || value === "") return;
  try {
    const seed = getOriginKey();
    const encoded = xorEncode(String(value), seed);
    localStorage.setItem(STORAGE_PREFIX + key, encoded);
  } catch (e) {
    console.warn("setSecret failed:", e && e.message);
  }
}

export function getSecret(key) {
  try {
    const raw = localStorage.getItem(STORAGE_PREFIX + key);
    if (!raw) {
      // Migration path: check legacy plaintext key and upgrade.
      const legacy = localStorage.getItem(key);
      if (legacy) {
        setSecret(key, legacy);
        localStorage.removeItem(key);
        return legacy;
      }
      return null;
    }
    return xorDecode(raw, getOriginKey());
  } catch {
    return null;
  }
}

export function removeSecret(key) {
  try {
    localStorage.removeItem(STORAGE_PREFIX + key);
    localStorage.removeItem(key); // also clear any legacy plaintext copy
  } catch {
    /* no-op */
  }
}

/**
 * Redact sensitive fields from any object for logging purposes.
 * Recognizes `apiKey`, `key`, `keys`, `token`, `secret`, `password`,
 * `authorization`, `bearer` (and `_`/`-` variants, case-insensitive).
 * Use before console.log of any object that may contain keys.
 */
export function redactSecrets(obj) {
  if (obj == null || typeof obj !== "object") return obj;
  const SENSITIVE =
    /^(api[_-]?key|key|keys|token|secret|password|authorization|bearer)s?$/i;
  if (Array.isArray(obj)) return obj.map(redactSecrets);
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (SENSITIVE.test(k)) {
      if (typeof v === "string") {
        out[k] = v.length > 12 ? `${v.slice(0, 4)}…${v.slice(-4)}` : "[REDACTED]";
      } else {
        out[k] = "[REDACTED]";
      }
    } else if (typeof v === "object") {
      out[k] = redactSecrets(v);
    } else {
      out[k] = v;
    }
  }
  return out;
}
