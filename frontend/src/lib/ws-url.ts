export function resolveWebSocketBaseUrl(
  envWsUrl: string | undefined,
  isDev: boolean,
  origin: string | undefined,
): string {
  const trimmedEnv = envWsUrl?.trim();
  if (trimmedEnv) {
    return trimmedEnv.replace(/\/+$/, '');
  }

  const trimmedOrigin = origin?.trim();
  if (!isDev && trimmedOrigin) {
    return trimmedOrigin.replace(/\/+$/, '');
  }

  return 'http://localhost:3000';
}
