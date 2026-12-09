export type ComponentMigrationDiagnosticCode =
  | 'NAME_NOT_DEDUCIBLE'
  | 'TEMPLATE_MERGE_MANUAL'
  | 'COMPONENT_CONFIG_MANUAL'
  | 'PROVIDER_OPERATOR_MANUAL';

export type ComponentMigrationDiagnostic = {
  code: ComponentMigrationDiagnosticCode;
  filePath: string;
  message: string;
  manual: true;
};
