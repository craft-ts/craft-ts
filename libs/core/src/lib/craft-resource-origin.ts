// The last label holds a letter: an IPv4 address has no subdomains.
const PATTERN =
  /^https:\/\/\*\.((?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+(?=[a-z0-9-]*[a-z])[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)(?::([1-9]\d{0,4}))?$/;

/** `https://*.example.com[:port]`, `undefined` for anything else. */
export function parseResourceOriginPattern(
  entry: string,
): Readonly<{ suffix: string; port: string }> | undefined {
  const match = PATTERN.exec(entry);
  if (!match) return undefined;
  const port = match[2] ?? '';
  if (Number(port) > 65_535) return undefined;
  // `URL.port` is empty for the default port of the scheme.
  return { suffix: `.${match[1]}`, port: port === '443' ? '' : port };
}

/**
 * Whether a pattern covers a parsed URL. It reads the pattern itself, so that
 * an entry no policy validated matches nothing.
 */
export function matchesResourceOriginPattern(entry: string, url: URL): boolean {
  const pattern = parseResourceOriginPattern(entry);
  return (
    pattern !== undefined &&
    url.protocol === 'https:' &&
    url.port === pattern.port &&
    url.hostname.length > pattern.suffix.length &&
    url.hostname.endsWith(pattern.suffix)
  );
}
