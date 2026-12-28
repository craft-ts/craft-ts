import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export async function start(initializationOptions) {
  const server = spawn(
    process.execPath,
    ['node_modules/tsrs/bin/tsrs', '--lsp', '--stdio'],
    { stdio: ['pipe', 'pipe', 'pipe'] },
  );
  let buffer = Buffer.alloc(0),
    next = 0;
  const pending = new Map(),
    log = [];
  const send = (message) => {
    const body = JSON.stringify({ jsonrpc: '2.0', ...message });
    server.stdin.write(
      `Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`,
    );
  };
  server.stderr.on('data', (d) => log.push(String(d)));
  server.stdout.on('data', (data) => {
    buffer = Buffer.concat([buffer, data]);
    for (;;) {
      const head = buffer.indexOf('\r\n\r\n');
      if (head < 0) return;
      const length = Number(
        /Content-Length: (\d+)/.exec(buffer.subarray(0, head))[1],
      );
      if (buffer.length < head + 4 + length) return;
      const message = JSON.parse(buffer.subarray(head + 4, head + 4 + length));
      buffer = buffer.subarray(head + 4 + length);
      if (message.method && message.id !== undefined) {
        send({
          id: message.id,
          result:
            message.method === 'workspace/configuration'
              ? message.params.items.map(() => null)
              : null,
        });
      } else if (message.method) {
        if (message.method === 'window/logMessage')
          log.push(message.params.message);
      } else pending.get(message.id)?.(message);
    }
  });
  const request = (method, params) =>
    new Promise((done, fail) => {
      const id = ++next;
      const timer = setTimeout(
        () => fail(new Error(`timeout ${method}`)),
        60_000,
      );
      pending.set(id, (m) => {
        clearTimeout(timer);
        if (m.error) fail(new Error(`${method}: ${m.error.message}`));
        else done(m.result);
      });
      send({ id, method, params });
    });
  const notify = (method, params) => send({ method, params });
  await request('initialize', {
    processId: process.pid,
    rootUri: pathToFileURL(process.cwd()).href,
    workspaceFolders: [{ uri: pathToFileURL(process.cwd()).href, name: 'w' }],
    initializationOptions,
    capabilities: {
      textDocument: {
        diagnostic: {},
        hover: {},
        completion: {},
        definition: {},
        rename: { prepareSupport: true },
      },
      workspace: {
        configuration: true,
        workspaceEdit: { documentChanges: true },
      },
    },
  });
  notify('initialized', {});
  const uri = (path) => pathToFileURL(resolve(path)).href;
  const versions = new Map();
  return {
    request,
    notify,
    uri,
    log,
    open(
      path,
      text = readFileSync(path, 'utf8'),
      languageId = path.endsWith('.tsrx') ? 'tsrx' : 'typescript',
    ) {
      if (versions.has(path)) return;
      versions.set(path, 1);
      notify('textDocument/didOpen', {
        textDocument: { uri: uri(path), languageId, version: 1, text },
      });
    },
    change(path, text) {
      versions.set(path, versions.get(path) + 1);
      notify('textDocument/didChange', {
        textDocument: { uri: uri(path), version: versions.get(path) },
        contentChanges: [{ text }],
      });
    },
    async stop() {
      // Le serveur est tué ensuite : un refus de `shutdown` n'importe pas.
      await request('shutdown', null).catch(() => undefined);
      notify('exit', null);
      server.kill();
    },
  };
}
