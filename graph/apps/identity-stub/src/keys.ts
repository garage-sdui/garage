import { SignJWT, calculateJwkThumbprint, exportJWK, generateKeyPair } from 'jose';

/** The key this service signs with, made new at every start, and what others need to check a signature. */
export async function createSigner() {
  const { publicKey, privateKey } = await generateKeyPair('RS256', { extractable: true });
  const publicJwk = await exportJWK(publicKey);
  // Named after the key itself. Others keep the keys they fetched and look again only for a name they do not know,
  // so a new key under an old name would be refused until they forget the old one.
  const kid = await calculateJwkThumbprint(publicJwk);
  const sign = (claims: Record<string, unknown>, sub: string, minutes = 60, audience = 'garage') =>
    new SignJWT(claims).setProtectedHeader({ alg: 'RS256', kid }).setSubject(sub).setIssuer('garage-identity').setAudience(audience).setIssuedAt().setExpirationTime(`${minutes}m`).sign(privateKey);
  return { publicKey, jwk: { ...publicJwk, kid, alg: 'RS256', use: 'sig' }, sign };
}
