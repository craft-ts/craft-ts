import type { ServerResponse } from 'node:http';

/** Writes the status and the headers of a web response on a Node response. */
export function writeResponseHead(
  webResponse: Response,
  response: ServerResponse,
): void {
  response.statusCode = webResponse.status;
  webResponse.headers.forEach((value, name) => {
    if (name !== 'set-cookie') response.setHeader(name, value);
  });
  // Cookies cannot be joined into one header, nor set one after the other.
  const cookies = webResponse.headers.getSetCookie();
  if (cookies.length > 0) response.setHeader('set-cookie', cookies);
}
