import { runAttestCommand } from './commands/attest.js';
import { CRAFT_DIAGNOSTICS } from './diagnostics-catalog.js';
import { runCheckCommand } from './commands/check.js';
import { runDeployCommand } from './commands/deploy.js';
import { runManifestCommand } from './commands/manifest.js';
import { runProvidersCommand } from './commands/providers.js';
import { processIo, type CraftCliIo } from './io.js';

export const CRAFT_CLI_HELP = `craft-ts — deployment tooling for CraftTS applications

Experimental: the command surface, the manifest fields and the diagnostic codes
can still change between minor versions. Pin the version in a pipeline.

Usage: craft-ts <command> [options]

Commands:
  diagnostics           Look up actionable Craft diagnostics by stable code
  attest               Record and query human judgements that survive a refactor
  check                Validate a deployment manifest before building
  manifest             Resolve the manifest to its provider-neutral artefact form
  providers            List the deployment providers and their capabilities
  deploy preview       Show what a provider would change, without changing it
  deploy               Apply that plan, once \`--yes\` approves it

Run \`craft-ts <command> --help\` for the options of a command.

Deployment vocabulary:
  runtime              Execution shape of the bundle: static, node, worker, lambda
  platform             Technical platform executing it: cloudflare, aws, docker, …
  provider             Integration that builds, publishes or provisions it`;

/**
 * Entry point of the CLI, kept free of `process` so tests drive it with a
 * captured `io` and an arbitrary working directory.
 */
export async function runCraftCli(
  argv: readonly string[],
  io: CraftCliIo = processIo(),
): Promise<number> {
  const [command, ...rest] = argv;

  if (command === undefined || command === 'help' || command === '--help') {
    io.write(CRAFT_CLI_HELP);
    return command === undefined ? 1 : 0;
  }

  if (command === 'diagnostics') {
    const code = rest[0];
    const matches = code
      ? CRAFT_DIAGNOSTICS.filter((item) => item.code === code)
      : CRAFT_DIAGNOSTICS;
    if (matches.length === 0) {
      io.writeError(`Unknown diagnostic code: ${code}`);
      return 1;
    }
    io.write(JSON.stringify(matches, null, 2));
    return 0;
  }
  if (command === 'attest') return await runAttestCommand(rest, io);
  if (command === 'check') return await runCheckCommand(rest, io);
  if (command === 'manifest') return await runManifestCommand(rest, io);
  if (command === 'providers') return runProvidersCommand(rest, io);
  if (command === 'deploy') return await runDeployCommand(rest, io);

  io.writeError(`Unknown command: ${command}`);
  io.writeError(CRAFT_CLI_HELP);
  return 1;
}
