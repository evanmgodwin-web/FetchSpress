import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * Encrypts a secret (a store's access token) before it is saved, and decrypts it for the server to use (decision 148).
 * AES-256-GCM with a key that lives only in the server's environment (SHOPIFY_TOKEN_KEY, 32 random bytes as base64):
 * never in the database, the repo or the browser. The saved form is "v1.<iv>.<tag>.<cipher>" (base64url), and GCM means a
 * changed or wrong-key value fails to decrypt instead of returning rubbish.
 */
function keyFrom(base64: string | undefined): Buffer {
  const key = Buffer.from((base64 ?? "").trim(), "base64");
  if (key.length !== 32) throw new Error("The Shopify token key is missing or is not 32 bytes (base64). See the setup steps.");
  return key;
}

export function encryptSecret(plain: string, keyBase64: string | undefined = process.env.SHOPIFY_TOKEN_KEY): string {
  const key = keyFrom(keyBase64);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), body.toString("base64url")].join(".");
}

export function decryptSecret(saved: string, keyBase64: string | undefined = process.env.SHOPIFY_TOKEN_KEY): string {
  const [version, iv, tag, body] = saved.split(".");
  if (version !== "v1" || !iv || !tag || !body) throw new Error("The saved Shopify token is not in a form this app understands.");
  const decipher = createDecipheriv("aes-256-gcm", keyFrom(keyBase64), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(body, "base64url")), decipher.final()]).toString("utf8");
}
