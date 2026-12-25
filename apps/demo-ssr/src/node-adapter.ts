import type { IncomingMessage, ServerResponse } from 'node:http';
import type { createHttpServer } from '@craft-ts/core/server';

/** Sert une requête Node avec l'application HTTP et écrit sa réponse. */
export async function respondWithApplication(
  application: ReturnType<typeof createHttpServer>,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const abortController = new AbortController();
  // Once the body is read, only the response tells that the client left.
  const close = () => {
    if (!response.writableEnded) abortController.abort();
  };
  response.once('close', close);
  try {
    const webResponse = await application.handle(
      toWebRequest(request, abortController.signal),
    );
    await writeWebResponse(webResponse, response, request.method === 'HEAD');
  } finally {
    response.off('close', close);
  }
}

function toWebRequest(request: IncomingMessage, signal: AbortSignal): Request {
  const headers = new Headers();
  for (const [name, value] of Object.entries(request.headers)) {
    if (value !== undefined) {
      headers.set(name, Array.isArray(value) ? value.join(', ') : value);
    }
  }
  const method = request.method ?? 'GET';
  const hasBody = method !== 'GET' && method !== 'HEAD';
  return new Request(
    `http://${request.headers.host ?? 'localhost'}${request.url ?? '/'}`,
    {
      method,
      headers,
      signal,
      ...(hasBody
        ? { body: request as unknown as BodyInit, duplex: 'half' }
        : {}),
    } as RequestInit,
  );
}

async function writeWebResponse(
  webResponse: Response,
  response: ServerResponse,
  head: boolean,
): Promise<void> {
  response.statusCode = webResponse.status;
  for (const [name, value] of webResponse.headers) {
    if (name !== 'set-cookie') response.setHeader(name, value);
  }
  // Cookies cannot be joined into one header, nor set one after the other.
  const cookies = webResponse.headers.getSetCookie();
  if (cookies.length > 0) response.setHeader('set-cookie', cookies);
  if (head || webResponse.body === null) {
    response.end();
    return;
  }
  response.end(Buffer.from(await webResponse.arrayBuffer()));
}
