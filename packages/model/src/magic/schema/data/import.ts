import { z } from 'zod';

const sourceIds = ['magic/gatherer', 'magic/scryfall', 'magic/mtgch', 'magic/mtgjson'] as const;
const entityTypes = ['card', 'cardLocalization', 'cardPart', 'cardPartLocalization', 'print', 'printPart'] as const;
const fieldGroups = [
  'structure',
  'oracle',
  'gameplay',
  'localization',
  'print_display',
  'print_metadata',
  'classification',
  'legality',
  'image',
  'external_id',
  'art',
] as const;
const coverageStates = ['supported', 'conditional', 'unsupported'] as const;
const strategies = ['overwrite', 'ignore', 'overwrite_when_matched', 'approval_required'] as const;
const decisionModes = ['auto_apply', 'batch_review', 'manual_review'] as const;
const riskLevels = ['low', 'medium', 'high'] as const;
const fieldStates = ['provided', 'explicit_null', 'not_provided', 'not_applicable', 'parse_failed'] as const;
const matcherOperators = ['is_null', 'is_empty_string', 'equals', 'in', 'contains_any'] as const;

export const importSourceId = z.enum(sourceIds);
export const importEntityType = z.enum(entityTypes);
export const importFieldGroup = z.enum(fieldGroups);
export const importCoverageState = z.enum(coverageStates);
export const importStrategy = z.enum(strategies);
export const importDecisionMode = z.enum(decisionModes);
export const importRiskLevel = z.enum(riskLevels);
export const importFieldState = z.enum(fieldStates);
export const importMatcherOperator = z.enum(matcherOperators);
export const importFallbackAction = z.enum(['ignore', 'manual_review']);
export const importSourceStatus = z.enum(['enabled', 'candidate', 'reconcile_only']);
export const importTrustLevel = z.enum(['high', 'medium']);

export type ImportSourceId = z.infer<typeof importSourceId>;
export type ImportEntityType = z.infer<typeof importEntityType>;
export type ImportFieldGroup = z.infer<typeof importFieldGroup>;
export type ImportCoverageState = z.infer<typeof importCoverageState>;
export type ImportStrategy = z.infer<typeof importStrategy>;
export type ImportDecisionMode = z.infer<typeof importDecisionMode>;
export type ImportRiskLevel = z.infer<typeof importRiskLevel>;
export type ImportFieldState = z.infer<typeof importFieldState>;
export type ImportMatcherOperator = z.infer<typeof importMatcherOperator>;

export const importSource = z.strictObject({
  sourceId:            importSourceId,
  name:                z.string(),
  summary:             z.string(),
  role:                z.string(),
  official:            z.boolean(),
  url:                 z.url(),
  trustLevel:          importTrustLevel,
  status:              importSourceStatus,
  defaultStrategy:     importStrategy,
  defaultDecisionMode: importDecisionMode,
  majorFieldGroups:    z.string().array(),
  notes:               z.string().array(),
});

export const importEntity = z.strictObject({
  entityType: importEntityType,
  label:      z.string(),
  targetKey:  z.string().array(),
  matchKeys:  z.string().array(),
});

export const importField = z.strictObject({
  fieldPath:   z.string(),
  label:       z.string(),
  entityType:  importEntityType,
  group:       importFieldGroup,
  riskLevel:   importRiskLevel,
  placeholder: z.boolean(),
  nullable:    z.boolean(),
  lockable:    z.boolean(),
});

export const importFieldStateRule = z.strictObject({
  state:           importFieldState,
  generatesChange: z.boolean(),
  description:     z.string(),
});

export const importCoverageCell = z.strictObject({
  sourceId:  importSourceId,
  coverage:  importCoverageState,
  note:      z.string(),
  condition: z.string().optional(),
});

export const importFieldCoverage = z.strictObject({
  fieldPath:   z.string(),
  label:       z.string(),
  entityType:  importEntityType,
  group:       importFieldGroup,
  riskLevel:   importRiskLevel,
  placeholder: z.boolean(),
  sources:     importCoverageCell.array(),
});

export const sourceFieldPolicyView = z.strictObject({
  sourceId:          importSourceId,
  entityType:        importEntityType,
  fieldPath:         z.string(),
  label:             z.string(),
  group:             importFieldGroup,
  coverage:          importCoverageState,
  coverageNote:      z.string(),
  coverageCondition: z.string().optional(),
  strategy:          importStrategy,
  decisionMode:      importDecisionMode,
  riskLevel:         importRiskLevel,
  matcherSummary:    z.string().optional(),
  fallbackAction:    importFallbackAction.optional(),
  batchGroupBy:      z.string().array(),
  reasonCode:        z.string(),
  allowExplicitNull: z.boolean(),
});

export const importBoundaryTable = z.strictObject({
  schema:        z.enum(['magic', 'magic_data', 'magic_app']),
  table:         z.string(),
  role:          z.string(),
  authoritative: z.boolean(),
});

export const importBoundary = z.strictObject({
  dataTables:    importBoundaryTable.array(),
  appTables:     importBoundaryTable.array(),
  domainTables:  importBoundaryTable.array(),
  derivedFields: z.string().array(),
});

export const importP1Input = z.strictObject({
  schema:         z.enum(['magic_data', 'magic_app']),
  table:          z.string(),
  purpose:        z.string(),
  requiredFields: z.string().array(),
});

export const importPolicySnapshot = z.strictObject({
  version:             z.string(),
  publishedAt:         z.string(),
  sources:             importSource.array(),
  entities:            importEntity.array(),
  fields:              importField.array(),
  fieldStates:         importFieldStateRule.array(),
  matcherOperators:    importMatcherOperator.array(),
  fieldCoverageMatrix: importFieldCoverage.array(),
  policies:            sourceFieldPolicyView.array(),
  filterOptions:       z.strictObject({
    sourceIds:      importSourceId.array(),
    entityTypes:    importEntityType.array(),
    fieldGroups:    importFieldGroup.array(),
    coverageStates: importCoverageState.array(),
    decisionModes:  importDecisionMode.array(),
    riskLevels:     importRiskLevel.array(),
  }),
  metadata: z.strictObject({
    generatedBy: z.string(),
    source:      z.string(),
    summary:     z.string(),
    totals:      z.strictObject({
      sources:      z.number().int().nonnegative(),
      fields:       z.number().int().nonnegative(),
      policies:     z.number().int().nonnegative(),
      autoApply:    z.number().int().nonnegative(),
      batchReview:  z.number().int().nonnegative(),
      manualReview: z.number().int().nonnegative(),
    }),
    validation: z.strictObject({
      fieldPathRegistry: z.string(),
      matcher:           z.string(),
      riskBoundary:      z.string(),
      unsupportedPolicy: z.string(),
      explicitNull:      z.string(),
    }),
  }),
  boundary: importBoundary,
  p1Inputs: z.strictObject({
    tables:                importP1Input.array(),
    reservedStorageFields: z.string().array(),
  }),
});

export type ImportSource = z.infer<typeof importSource>;
export type ImportEntity = z.infer<typeof importEntity>;
export type ImportField = z.infer<typeof importField>;
export type ImportFieldCoverage = z.infer<typeof importFieldCoverage>;
export type SourceFieldPolicyView = z.infer<typeof sourceFieldPolicyView>;
export type ImportPolicySnapshot = z.infer<typeof importPolicySnapshot>;
