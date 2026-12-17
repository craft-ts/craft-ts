import { parseArguments } from '../args.js';
import type { CraftCliIo } from '../io.js';

const SPEC = { values: [], flags: ['help'] } as const;

export const DI_DIAGNOSTICS_HELP = `craft-ts di-diagnostics — look up dependency-injection diagnostics by code

Covers the CRAFT_DI_* codes the Craft injector throws, and only those. For the
deployment codes, run \`craft-ts check\`.

Usage: craft-ts di-diagnostics [CODE]

Without CODE, prints every dependency-injection diagnostic as JSON.`;

/**
 * Prints the dependency-injection catalogue of `@craft-ts/core`. The module is
 * imported here rather than at the top of the file, so the other commands do
 * not load the runtime to run.
 */
export async function runDiDiagnosticsCommand(
  argv: readonly string[],
  io: CraftCliIo,
): Promise<number> {
  const parsed = parseArguments(argv, SPEC);
  if (parsed.flags.has('help')) {
    io.write(DI_DIAGNOSTICS_HELP);
    return 0;
  }
  if (parsed.unknown.length > 0 || parsed.positional.length > 1) {
    io.writeError(
      `Unknown option(s): ${[...parsed.unknown, ...parsed.positional.slice(1)].join(', ')}`,
    );
    io.writeError(DI_DIAGNOSTICS_HELP);
    return 1;
  }

  const { CRAFT_DI_DIAGNOSTIC_CODES, CRAFT_DI_DIAGNOSTICS } = await import(
    '@craft-ts/core'
  );
  const [code] = parsed.positional;
  const codes = (CRAFT_DI_DIAGNOSTIC_CODES as readonly string[]).includes(
    code ?? '',
  )
    ? [code as (typeof CRAFT_DI_DIAGNOSTIC_CODES)[number]]
    : code === undefined
      ? CRAFT_DI_DIAGNOSTIC_CODES
      : [];
  if (codes.length === 0) {
    io.writeError(`Unknown dependency-injection diagnostic code: ${code}`);
    io.writeError(
      `Known codes: ${CRAFT_DI_DIAGNOSTIC_CODES.join(', ')}. Other CRAFT_* codes are not covered by this command.`,
    );
    return 1;
  }
  io.write(
    JSON.stringify(
      codes.map((known) => CRAFT_DI_DIAGNOSTICS[known]),
      null,
      2,
    ),
  );
  return 0;
}
