export const CSRF_COOKIE_NAME = "fluxai_csrf";
export const CSRF_HEADER_NAME = "x-fluxai-csrf";
export const CSRF_FIELD_NAME = "csrfToken";
export const CSRF_TOKEN_TTL_SECONDS = 12 * 60 * 60;

const TOKEN_BYTES = 32;
const SIGNATURE_BYTES = 32;
const encoder = new TextEncoder();

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(
    ""
  );
}

function fromHex(value: string): Uint8Array | null {
  if (value.length % 2 !== 0) {
    return null;
  }

  const bytes = new Uint8Array(value.length / 2);
  for (let index = 0; index < bytes.length; index += 1) {
    const byte = Number.parseInt(value.slice(index * 2, index * 2 + 2), 16);
    if (Number.isNaN(byte)) {
      return null;
    }
    bytes[index] = byte;
  }
  return bytes;
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
}

function constantTimeEqual(left: Uint8Array, right: Uint8Array): boolean {
  if (left.length !== right.length) {
    return false;
  }

  let difference = 0;
  for (let index = 0; index < left.length; index += 1) {
    difference |= (left[index] ?? 0) ^ (right[index] ?? 0);
  }
  return difference === 0;
}

export async function createCsrfToken(secret: string): Promise<string> {
  const nonce = crypto.getRandomValues(new Uint8Array(TOKEN_BYTES));
  const nonceHex = toHex(nonce);
  const key = await importHmacKey(secret);
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(nonceHex)
  );

  return `${nonceHex}.${toHex(new Uint8Array(signature))}`;
}

export async function verifyCsrfToken(
  token: string,
  secret: string
): Promise<boolean> {
  const parts = token.split(".");
  if (parts.length !== 2) {
    return false;
  }

  const [nonceHex, signatureHex] = parts;
  if (
    !nonceHex ||
    !signatureHex ||
    nonceHex.length !== TOKEN_BYTES * 2 ||
    signatureHex.length !== SIGNATURE_BYTES * 2
  ) {
    return false;
  }

  const providedSignature = fromHex(signatureHex);
  if (!providedSignature) {
    return false;
  }

  const key = await importHmacKey(secret);
  const expectedSignature = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, encoder.encode(nonceHex))
  );

  return constantTimeEqual(providedSignature, expectedSignature);
}

export interface CsrfCookieOptions {
  httpOnly: true;
  secure: boolean;
  sameSite: "lax";
  path: "/";
  maxAge: number;
}

export function getCsrfCookieOptions(isProduction: boolean): CsrfCookieOptions {
  return {
    httpOnly: true,
    secure: isProduction,
    sameSite: "lax",
    path: "/",
    maxAge: CSRF_TOKEN_TTL_SECONDS,
  };
}
