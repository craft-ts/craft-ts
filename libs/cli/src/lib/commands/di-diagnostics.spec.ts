import { beforeAll, describe, expect, it } from 'vitest';
import { CRAFT_CLI_HELP, runCraftCli } from '../run.js';
import { captureIo } from '../testing.fixture.js';

// Loaded dynamically, as the command does: the CLI never loads the runtime
// for another command.
const loadCatalogue = () => import('@craft-ts/core');

describe('craft-ts di-diagnostics', () => {
  // Importing the core sources costs most of the first test on a loaded
  // machine: it gets its own budget instead of raising the suite's.
  beforeAll(loadCatalogue, 60_000);

  it('lists every dependency-injection diagnostic of the core catalogue', async () => {
    const { CRAFT_DI_DIAGNOSTIC_CODES, CRAFT_DI_DIAGNOSTICS } =
      await loadCatalogue();
    const io = captureIo(process.cwd());

    expect(await runCraftCli(['di-diagnostics'], io)).toBe(0);
    const entries = JSON.parse(io.output.join('\n')) as readonly {
      code: string;
    }[];
    expect(entries.map(({ code }) => code)).toEqual([
      ...CRAFT_DI_DIAGNOSTIC_CODES,
    ]);
    expect(entries).toEqual(Object.values(CRAFT_DI_DIAGNOSTICS));
  });

  it('selects one code', async () => {
    const { CRAFT_DI_DIAGNOSTICS } = await loadCatalogue();
    const io = captureIo(process.cwd());

    expect(
      await runCraftCli(['di-diagnostics', 'CRAFT_DI_MISSING_PROVIDER'], io),
    ).toBe(0);
    expect(JSON.parse(io.output.join('\n'))).toEqual([
      CRAFT_DI_DIAGNOSTICS.CRAFT_DI_MISSING_PROVIDER,
    ]);
  });

  it('rejects a code it does not cover and says what it covers', async () => {
    const io = captureIo(process.cwd());

    expect(
      await runCraftCli(['di-diagnostics', 'CRAFT_DEPLOY_PATH_MISSING'], io),
    ).toBe(1);
    expect(io.errors.join('\n')).toContain('CRAFT_DEPLOY_PATH_MISSING');
    expect(io.errors.join('\n')).toContain('not covered by this command');
  });

  it('announces dependency injection, not diagnostics in general', () => {
    expect(CRAFT_CLI_HELP).toContain('di-diagnostics');
    expect(CRAFT_CLI_HELP).toContain('dependency-injection diagnostics');
  });
});
