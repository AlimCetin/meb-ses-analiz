/**
 * Web Crypto SHA-256 + timingSafeEqual ile sabit zamanlı gizli anahtar doğrulaması.
 * Uzunluk sızıntısını önlemek için önce her iki değerin sabit boyutlu özeti alınır.
 */
export async function verifySecretToken(provided: string, expected: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const [providedDigest, expectedDigest] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(provided)),
    crypto.subtle.digest("SHA-256", encoder.encode(expected)),
  ]);
  return crypto.subtle.timingSafeEqual(providedDigest, expectedDigest);
}

/**
 * İstek başlıklarından APP_API_KEY okur (X-App-Key veya Authorization: Bearer ...).
 */
export function extractAppApiKey(request: Request): string | null {
  const headerKey = request.headers.get("X-App-Key")?.trim();
  if (headerKey) return headerKey;

  const authHeader = request.headers.get("Authorization")?.trim();
  if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
    const token = authHeader.slice(7).trim();
    return token || null;
  }

  return null;
}
