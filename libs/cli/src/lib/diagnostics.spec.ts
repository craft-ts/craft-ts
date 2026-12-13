import { expect, it, vi } from 'vitest';
import { runCraftCli } from './run.js';
it('lists diagnostics, selects a single code and rejects unknown codes', async () => {
  const io = { cwd: process.cwd(), write: vi.fn(), writeError: vi.fn() };
  expect(await runCraftCli(['diagnostics'], io)).toBe(0);
  const entries = JSON.parse(io.write.mock.calls[0]![0]);
  expect(entries.length).toBeGreaterThan(1);
  expect(await runCraftCli(['diagnostics', entries[0].code], io)).toBe(0);
  expect(JSON.parse(io.write.mock.calls[1]![0])).toEqual([entries[0]]);
  expect(await runCraftCli(['diagnostics', 'missing'], io)).toBe(1);
  expect(io.writeError).toHaveBeenCalledWith(
    expect.stringContaining('missing'),
  );
});
