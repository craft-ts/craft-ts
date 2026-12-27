export type ComponentMigrationDiagnosticCode =
  | 'NAME_NOT_DEDUCIBLE'
  | 'TEMPLATE_MERGE_MANUAL'
  | 'COMPONENT_CONFIG_MANUAL'
  | 'PROVIDER_OPERATOR_MANUAL'
  | 'ANGULAR_DECORATOR_MANUAL';

export type ComponentMigrationDiagnostic = {
  code: ComponentMigrationDiagnosticCode;
  filePath: string;
  line?: number;
  message: string;
  manual: true;
};
