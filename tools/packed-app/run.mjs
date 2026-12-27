import { execFile } from 'node:child_process';
import process from 'node:process';

const interrupt = new AbortController();
for (const signal of ['SIGINT', 'SIGTERM']) {
  // Aborting lets the `finally` of the caller remove the scratch folder.
  process.once(signal, () => interrupt.abort(new Error(signal)));
}

/**
 * Runs a command. Resolves with its exit code and output, so a caller can
 * expect a failure; rejects only when it could not run or was interrupted.
 */
export function run(command, args, { cwd, env = process.env } = {}) {
  return new Promise((resolve, reject) => {
    execFile(
      command,
      args,
      { cwd, env, signal: interrupt.signal, maxBuffer: 64 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error && typeof error.code !== 'number') reject(error);
        else resolve({ code: error?.code ?? 0, stdout, stderr });
      },
    );
  });
}

export async function runOrFail(command, args, options) {
  const result = await run(command, args, options);
  if (result.code !== 0) {
    throw new Error(
      `${command} ${args.join(' ')} exited ${result.code}\n${result.stdout}${result.stderr}`,
    );
  }
  return result;
}
