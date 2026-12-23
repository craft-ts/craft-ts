export interface OxlintMessage {
  readonly filePath: string;
  readonly line?: number;
  readonly column?: number;
  readonly severity: string;
  readonly message: string;
  /** `craft-ts/no-throw`, as a config names it. */
  readonly ruleId?: string;
}

interface RawDiagnostic {
  readonly message?: unknown;
  readonly code?: unknown;
  readonly severity?: unknown;
  readonly filename?: unknown;
  readonly labels?: readonly {
    readonly span?: { readonly line?: number; readonly column?: number };
  }[];
}

/** What `oxlint --format json` printed, or `undefined` when it is no report. */
export function parseOxlintReport(output: string): OxlintMessage[] | undefined {
  let report: { readonly diagnostics?: unknown } | null;
  try {
    report = JSON.parse(output);
  } catch {
    return undefined;
  }
  if (!Array.isArray(report?.diagnostics)) return undefined;
  return report.diagnostics.map((raw: RawDiagnostic) => {
    const span = raw.labels?.[0]?.span;
    // Oxlint writes `plugin(rule)`.
    const code = /^(.+)\((.+)\)$/.exec(String(raw.code ?? ''));
    return {
      filePath: String(raw.filename ?? ''),
      line: span?.line,
      column: span?.column,
      severity: String(raw.severity ?? 'error'),
      message: String(raw.message ?? ''),
      ruleId: code ? `${code[1]}/${code[2]}` : undefined,
    };
  });
}
