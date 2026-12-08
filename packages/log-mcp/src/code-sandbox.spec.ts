import { describe, expect, it } from 'vitest';
import { runInSandbox } from './code-sandbox.js';

const api = {
  data: {
    rows: async () =>
      Array.from({ length: 1_000 }, (_, id) => ({ id, even: id % 2 === 0 })),
    echo: (input: unknown) => input,
    fail: async () => {
      throw new Error('boom');
    },
  },
};

describe('runInSandbox', () => {
  it('chains host calls and returns only what the code returns', async () => {
    const outcome = await runInSandbox(
      `async () => {
        const rows = await data.rows();
        const even = rows.filter((row) => row.even);
        const echoed = await data.echo({ count: even.length });
        console.log('rows', rows.length);
        return echoed;
      }`,
      api,
    );
    expect(outcome).toMatchObject({
      ok: true,
      result: { count: 500 },
      logs: ['rows 1000'],
      hostCalls: 2,
    });
  });

  it('clones recorded values with structuredClone, as code written for a browser expects', async () => {
    const outcome = await runInSandbox(
      `async () => {
        const line = await data.echo({ productId: 'croissant', quantity: 1 });
        const copy = structuredClone(line);
        copy.quantity += 1;
        return [line.quantity, copy.quantity];
      }`,
      api,
    );
    expect(outcome).toMatchObject({ ok: true, result: [1, 2] });
  });

  it('runs host calls in parallel', async () => {
    const outcome = await runInSandbox(
      `async () => (await Promise.all([data.echo(1), data.echo(2), data.echo(3)]))`,
      api,
    );
    expect(outcome).toMatchObject({
      ok: true,
      result: [1, 2, 3],
      hostCalls: 3,
    });
  });

  it('reports a failing host call as a catchable error', async () => {
    const outcome = await runInSandbox(
      `async () => { try { await data.fail(); } catch (error) { return String(error.message); } }`,
      api,
    );
    expect(outcome).toMatchObject({ ok: true, result: 'boom' });
  });

  it('reports an uncaught error and a syntax error', async () => {
    expect(
      await runInSandbox(`async () => { throw new Error('nope'); }`, api),
    ).toMatchObject({
      ok: false,
      error: expect.stringContaining('nope'),
    });
    expect(await runInSandbox(`async () => {`, api)).toMatchObject({
      ok: false,
    });
  });

  it('has no ambient authority', async () => {
    const outcome = await runInSandbox(
      `async () => ({
        fetch: typeof fetch,
        process: typeof process,
        require: typeof require,
        window: typeof window,
        setTimeout: typeof setTimeout,
        bridge: typeof __host,
      })`,
      api,
    );
    expect(outcome).toMatchObject({
      ok: true,
      result: {
        fetch: 'undefined',
        process: 'undefined',
        require: 'undefined',
        window: 'undefined',
        bridge: 'undefined',
      },
    });
  });

  it('cannot replace the exposed namespaces', async () => {
    const outcome = await runInSandbox(
      `async () => { 'use strict'; try { data.echo = () => 1; } catch (e) { return 'frozen'; } return 'writable'; }`,
      api,
    );
    expect(outcome).toMatchObject({ ok: true, result: 'frozen' });
  });

  it('interrupts an infinite loop', async () => {
    const outcome = await runInSandbox(`async () => { while (true) {} }`, api, {
      timeoutMs: 300,
    });
    expect(outcome.ok).toBe(false);
  });

  it('stops a run that exhausts its memory budget', async () => {
    const outcome = await runInSandbox(
      `async () => { const keep = []; let size = 1024; while (true) { keep.push('x'.repeat(size)); size *= 2; } }`,
      api,
      { memoryBytes: 4 * 1024 * 1024, timeoutMs: 10_000 },
    );
    expect(outcome).toMatchObject({
      ok: false,
      error: expect.stringMatching(/memory/i),
    });
  }, 20_000);

  it('stops a run that waits forever on a host call', async () => {
    const outcome = await runInSandbox(
      `async () => data.never()`,
      {
        data: { never: () => new Promise(() => undefined) },
      },
      { timeoutMs: 200 },
    );
    expect(outcome).toMatchObject({
      ok: false,
      error: expect.stringContaining('timed out'),
    });
  });

  it('caps what a run can send back to the model', async () => {
    const outcome = await runInSandbox(`async () => (await data.rows())`, api, {
      maxResultChars: 500,
    });
    expect(outcome).toMatchObject({
      ok: true,
      truncated: true,
      result: { truncated: true },
    });
  });

  it('caps console output', async () => {
    const outcome = await runInSandbox(
      `async () => { for (let i = 0; i < 100; i++) console.log('x'.repeat(100)); }`,
      api,
      { maxLogChars: 250 },
    );
    expect(outcome).toMatchObject({ ok: true, truncated: true });
    if (outcome.ok) expect(outcome.logs.join('').length).toBeLessThan(400);
  });

  it('gives every run a fresh interpreter', async () => {
    await runInSandbox(`async () => { globalThis.leak = 1; }`, api);
    const outcome = await runInSandbox(`async () => typeof leak`, api);
    expect(outcome).toMatchObject({ ok: true, result: 'undefined' });
  });
});
