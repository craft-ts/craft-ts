/**
 * Runs rules on a piece of code in a spec, with Oxlint's own parser and scopes.
 *
 * Oxlint only publishes a `RuleTester`, which compares and tells nothing. So
 * each rule goes through it as a `valid` case, with a `report` that keeps the
 * problem instead of handing it over: what the rule sees is what Oxlint gives,
 * and the spec gets the problems themselves, their fixes and suggestions.
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { matchesGlob, relative, resolve, sep } from 'node:path';
import { RuleTester } from 'oxlint/plugins-dev';

type Range = readonly [number, number];

export interface TextFix {
  readonly range: Range;
  readonly text: string;
}

export interface RuleMessage {
  readonly ruleId: string;
  readonly severity: 1 | 2;
  readonly message: string;
  readonly messageId?: string;
  readonly line: number;
  readonly column: number;
  readonly endLine?: number;
  readonly endColumn?: number;
  readonly fix?: TextFix;
  readonly suggestions?: readonly {
    readonly messageId?: string;
    readonly desc: string;
    readonly fix: TextFix;
  }[];
}

export interface RuleResult {
  readonly filePath: string;
  readonly messages: readonly RuleMessage[];
  /** The fixed source, when `fix` is on and something was fixed. */
  readonly output?: string;
}

type Severity = 'off' | 'warn' | 'error';

export interface RuleLinterOptions {
  /** Where relative paths start. By default, a directory without a tsconfig. */
  readonly cwd?: string;
  readonly fix?: boolean;
  /** The files the rules apply to; `**\/*.ts` by default. */
  readonly files?: readonly string[];
  readonly plugins: Readonly<Record<string, { readonly rules: object }>>;
  readonly rules: Readonly<
    Record<string, Severity | readonly [Severity, ...unknown[]]>
  >;
}

interface Position {
  readonly line: number;
  readonly column: number;
}

interface SourceRange {
  readonly start: Position;
  readonly end: Position;
}

interface Ranged {
  readonly range: Range;
}

type Fix = (
  tools: typeof fixer,
) => TextFix | Iterable<TextFix> | null | undefined;

interface Wording {
  readonly message?: string;
  readonly messageId?: string;
  readonly data?: Readonly<Record<string, unknown>>;
}

/** What a rule gives to `context.report`. */
type Descriptor = Wording & {
  readonly fix?: Fix | null;
  readonly suggest?:
    | readonly (Wording & { readonly desc?: string; readonly fix: Fix })[]
    | null;
} & (
    | { readonly node: { readonly loc: SourceRange }; readonly loc?: undefined }
    | { readonly loc: SourceRange | Position }
  );

type RuleContext = Readonly<Record<string | symbol, unknown>> & {
  readonly sourceCode: { readonly text: string };
};

interface Rule {
  readonly meta?: { readonly messages?: Readonly<Record<string, string>> };
  create(context: RuleContext): object;
}

const MAX_FIX_PASSES = 10;

export class RuleLinter {
  private readonly cwd: string;

  constructor(private readonly options: RuleLinterOptions) {
    this.cwd = options.cwd ?? resolve(sep, 'craft-rule-linter');
  }

  /** The one result of `code`, in a list as `lintFiles` gives them. */
  lintText(code: string, filePath = 'fixture.ts'): [RuleResult] {
    const file = resolve(this.cwd, filePath);
    if (!this.applies(file)) return [{ filePath: file, messages: [] }];
    let source = code;
    let messages = this.verify(source, file);
    for (let pass = 0; this.options.fix && pass < MAX_FIX_PASSES; pass++) {
      const fixed = applyFixes(source, messages);
      if (fixed === source) break;
      source = fixed;
      try {
        messages = this.verify(source, file);
      } catch (cause) {
        throw new Error(`The fixed code does not run:\n${source}`, { cause });
      }
    }
    return [
      {
        filePath: file,
        messages,
        ...(source === code ? {} : { output: source }),
      },
    ];
  }

  lintFiles(patterns: readonly string[]): RuleResult[] {
    return readdirSync(this.cwd, { recursive: true, encoding: 'utf8' })
      .filter((file) => patterns.some((pattern) => matchesGlob(file, pattern)))
      .map((file) => resolve(this.cwd, file))
      .filter((file) => this.applies(file))
      .sort()
      .flatMap((file) => this.lintText(readFileSync(file, 'utf8'), file));
  }

  static writeFixes(results: readonly RuleResult[]): void {
    for (const { filePath, output } of results) {
      if (output !== undefined) writeFileSync(filePath, output);
    }
  }

  private applies(file: string): boolean {
    const path = relative(this.cwd, file).split(sep).join('/');
    return (this.options.files ?? ['**/*.ts']).some((pattern) =>
      matchesGlob(path, pattern),
    );
  }

  private verify(code: string, file: string): RuleMessage[] {
    return Object.entries(this.options.rules)
      .flatMap(([ruleId, setting]) => {
        const [severity, ...options] =
          typeof setting === 'string' ? [setting] : setting;
        if (severity === 'off') return [];
        const slash = ruleId.indexOf('/');
        const { rules } = this.options.plugins[ruleId.slice(0, slash)];
        const rule = (rules as Record<string, Rule>)[ruleId.slice(slash + 1)];
        if (!rule) throw new Error(`No rule ${ruleId} in the plugins given.`);
        return run(rule, ruleId, options, code, file, this.cwd).map(
          (message) => ({
            ruleId,
            severity: severity === 'error' ? (2 as const) : (1 as const),
            ...message,
          }),
        );
      })
      .sort((a, b) => a.line - b.line || a.column - b.column);
  }
}

function run(
  rule: Rule,
  name: string,
  options: readonly unknown[],
  code: string,
  filename: string,
  cwd: string,
): Omit<RuleMessage, 'ruleId' | 'severity'>[] {
  const problems: Omit<RuleMessage, 'ruleId' | 'severity'>[] = [];
  const recording: Rule = {
    ...rule,
    create(context) {
      const report = (descriptor: Descriptor) =>
        problems.push(toMessage(rule, context.sourceCode.text, descriptor));
      return rule.create(
        new Proxy<RuleContext>(
          { sourceCode: context.sourceCode },
          {
            get(_, key) {
              if (key === 'report') return report;
              const value = context[key];
              return typeof value === 'function' ? value.bind(context) : value;
            },
            has: (_, key) => key in context,
          },
        ),
      );
    },
  };
  const { describe, it } = RuleTester;
  RuleTester.describe = RuleTester.it = (_, body) => body();
  try {
    new RuleTester({ eslintCompat: true, cwd }).run(name, recording as never, {
      valid: [
        {
          code,
          filename,
          ...(options.length > 0 ? { options: options as never } : {}),
        },
      ],
      invalid: [],
    });
  } finally {
    RuleTester.describe = describe;
    RuleTester.it = it;
  }
  return problems;
}

function toMessage(rule: Rule, source: string, descriptor: Descriptor) {
  const { fix, suggest } = descriptor;
  const loc = descriptor.loc ?? descriptor.node.loc;
  const start = 'start' in loc ? loc.start : loc;
  const suggestions = (suggest ?? []).flatMap((entry) => {
    const change = mergedFix(entry.fix, source);
    return change
      ? [
          {
            ...(entry.messageId ? { messageId: entry.messageId } : {}),
            desc: textOf(rule, {
              data: descriptor.data,
              ...entry,
              message: entry.desc,
            }),
            fix: change,
          },
        ]
      : [];
  });
  const change = fix && mergedFix(fix, source);
  return {
    message: textOf(rule, descriptor),
    ...(descriptor.messageId ? { messageId: descriptor.messageId } : {}),
    line: start.line,
    column: start.column + 1,
    ...('end' in loc
      ? { endLine: loc.end.line, endColumn: loc.end.column + 1 }
      : {}),
    ...(change ? { fix: change } : {}),
    ...(suggestions.length > 0 ? { suggestions } : {}),
  };
}

function textOf(rule: Rule, { message, messageId, data }: Wording): string {
  const text = messageId ? rule.meta?.messages?.[messageId] : message;
  if (typeof text !== 'string') {
    throw new Error(`The rule declares no message ${messageId}.`);
  }
  return text.replace(/\{\{([^{}]+)\}\}/g, (whole, key) =>
    data && key.trim() in data ? String(data[key.trim()]) : whole,
  );
}

const at = (index: number, text: string): TextFix => ({
  range: [index, index],
  text,
});

const fixer = {
  insertTextBefore: ({ range }: Ranged, text: string) => at(range[0], text),
  insertTextAfter: ({ range }: Ranged, text: string) => at(range[1], text),
  insertTextBeforeRange: (range: Range, text: string) => at(range[0], text),
  insertTextAfterRange: (range: Range, text: string) => at(range[1], text),
  replaceText: ({ range }: Ranged, text: string): TextFix => ({ range, text }),
  replaceTextRange: (range: Range, text: string): TextFix => ({ range, text }),
  remove: ({ range }: Ranged): TextFix => ({ range, text: '' }),
  removeRange: (range: Range): TextFix => ({ range, text: '' }),
};

/** The changes of one report as a single one, the text between them kept. */
function mergedFix(fix: Fix, source: string): TextFix | undefined {
  const result = fix(fixer);
  if (!result) return undefined;
  if ('range' in result) return result;
  const changes = [...result].filter(Boolean).sort(byPosition);
  if (changes.length === 0) return undefined;
  const start = changes[0].range[0];
  let end = start;
  let text = '';
  for (const change of changes) {
    if (change.range[0] < end) {
      throw new Error('The changes of one fix must not overlap.');
    }
    text += source.slice(end, change.range[0]) + change.text;
    end = change.range[1];
  }
  return { range: [start, end], text };
}

const byPosition = (a: TextFix, b: TextFix) =>
  a.range[0] - b.range[0] || a.range[1] - b.range[1];

/** One pass of fixes; one that touches the previous waits for the next pass. */
function applyFixes(source: string, messages: readonly RuleMessage[]): string {
  let output = '';
  let last = -1;
  for (const { range, text } of messages
    .flatMap((message) => message.fix ?? [])
    .sort(byPosition)) {
    if (last >= range[0]) continue;
    output += source.slice(Math.max(last, 0), range[0]) + text;
    last = range[1];
  }
  return output + source.slice(Math.max(last, 0));
}
