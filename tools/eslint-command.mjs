// The `eslint <paths> --config <file>` command that `@nx/eslint/plugin` infers
// for a `lint` target (and that the removed `@nx/eslint:lint` executor stood
// for): the project's config, applied from the workspace root.
// Both lint checks read it, to know what each `lint` target runs on.

/** The words of a shell command; double quotes group a word. */
function words(command) {
  return [...command.matchAll(/"([^"]*)"|(\S+)/g)].map(
    (match) => match[1] ?? match[2],
  );
}

/**
 * The paths and config of an `eslint <paths> --config <file>` command, or
 * undefined for any other command (another flag changes what is linted).
 */
export function parseEslintCommand(command) {
  const [program, ...rest] = words(command ?? '');
  if (program !== 'eslint') return undefined;
  const paths = [];
  let config;
  for (let index = 0; index < rest.length; index += 1) {
    if (rest[index] === '--config' && rest[index + 1] !== undefined) {
      config = rest[(index += 1)];
    } else if (rest[index].startsWith('-')) {
      return undefined;
    } else {
      paths.push(rest[index]);
    }
  }
  return paths.length > 0 ? { paths, config } : undefined;
}
