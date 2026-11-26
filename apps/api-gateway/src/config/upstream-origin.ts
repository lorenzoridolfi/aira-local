export const UPSTREAM_URL_KEYS = ['API_AUTH_URL', 'API_APP_URL', 'API_PERSONAS_URL'] as const;
export type UpstreamUrlKey = (typeof UPSTREAM_URL_KEYS)[number];

export function upstreamUrlOrigin(key: UpstreamUrlKey, injectedKeys: Set<string>): 'secret' | 'environment' | 'default' {
  if (injectedKeys.has(key)) return 'secret';
  if (process.env[key] !== undefined) return 'environment';
  return 'default';
}
