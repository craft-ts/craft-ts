import { describe, expect, it } from 'vitest';
import { RuleLinter } from './rule-linter';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const plugin = require('./index.cjs');
const rule = require('./require-server-function-codec.cjs');

async function lint(code: string, filePath = 'functions.ts') {
  const linter = new RuleLinter({
    plugins: { local: { rules: { codec: rule } } },
    rules: { 'local/codec': 'error' },
  });
  return linter.lintText(code, filePath);
}

describe('require-server-function-codec', () => {
  it('accepts client functions with both input and output schemas', async () => {
    const [result] = await lint(
      [
        "import { serverFunction } from '@craft-ts/core/server';",
        "serverFunction('users.list', inputSchema, { exposure: 'client', output: outputSchema });",
      ].join('\n'),
    );
    expect(result.messages).toEqual([]);
  });

  it('reports missing input decoding and output encoding separately', async () => {
    const [result] = await lint(
      [
        "import { serverFunction } from '@craft-ts/core/server';",
        "serverFunction('users.list', undefined, { exposure: 'client', output: outputSchema });",
        "serverFunction('users.search', inputSchema, { exposure: 'client' });",
      ].join('\n'),
    );
    expect(result.messages.map((message) => message.messageId)).toEqual([
      'input',
      'output',
    ]);
  });

  it('accepts a specific opaque boundary exemption and rejects a vague one', async () => {
    const [result] = await lint(
      [
        "import { serverFunction } from '@craft-ts/core/server';",
        "serverFunction('opaque.ok', input, { exposure: 'client', codecExemption: 'Third-party signed opaque payload; handled by the vendor SDK.' });",
        "serverFunction('opaque.bad', input, { exposure: 'client', codecExemption: 'opaque' });",
      ].join('\n'),
    );
    expect(result.messages.map((message) => message.messageId)).toEqual([
      'exemption',
    ]);
  });

  it('does not report server-only functions or test fixtures', async () => {
    const code = [
      "import { serverFunction } from '@craft-ts/core/server';",
      "serverFunction('internal.read', inputSchema);",
    ].join('\n');
    expect((await lint(code))[0].messages).toEqual([]);
    expect((await lint(code, 'functions.spec.ts'))[0].messages).toEqual([]);
  });

  it('covers portable functions, imported aliases and shared contracts', async () => {
    const [result] = await lint(
      [
        "import { serverFunctionContract as contract } from '@craft-ts/core';",
        "import { portableServerFunction as portable } from '@craft-ts/core/server';",
        "portable('users.list', inputSchema, { exposure: 'client', output: outputSchema });",
        "contract({ id: 'users.get', input: inputSchema, exposure: 'client' });",
      ].join('\n'),
    );
    expect(result.messages.map((message) => message.messageId)).toEqual([
      'output',
    ]);
  });

  it('covers namespace imports and ignores server-only contracts', async () => {
    const [result] = await lint(
      [
        "import * as core from '@craft-ts/core';",
        "core.serverFunctionContract({ id: 'users.get', input: inputSchema, exposure: 'client', output: outputSchema });",
        "core.serverFunctionContract({ id: 'users.internal', input: inputSchema, exposure: 'server' });",
      ].join('\n'),
    );
    expect(result.messages).toEqual([]);
  });

  it('asks a function that takes files for the same two schemas', async () => {
    const [result] = await lint(
      [
        "import { serverFunction, fileField } from '@craft-ts/core/server';",
        "serverFunction('animals.add', inputSchema, { exposure: 'client', output: outputSchema, files: { photo: fileField({ maxBytes: 10 }) } });",
        "serverFunction('animals.bad', inputSchema, { exposure: 'client', files: { photo: fileField({ maxBytes: 10 }) } });",
      ].join('\n'),
    );
    expect(result.messages.map((message) => message.messageId)).toEqual([
      'output',
    ]);
  });

  it('is enabled as an error in the recommended preset', () => {
    expect(
      plugin.configs.recommended.rules[
        'craft-ts/require-server-function-codec'
      ],
    ).toBe('error');
  });
});
