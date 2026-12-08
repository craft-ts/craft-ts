import type {
  ResumeRecipeDetail,
  ResumeRecipeRunSummary,
} from '../../shared/data-access/session-archive.service';
import { i18n } from '../../shared/util/catalog';
import { isRecord } from '../../shared/util/replay-model';
import { RECIPE_RUN_STATUS } from '../../shared/util/session-lineage';

const dateTime = new Intl.DateTimeFormat('fr-FR', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

type RecipeStep = Readonly<Record<string, unknown>>;

const ARGUMENT_TEXT_LIMIT = 60;

/** The segments of a primitive address, without host ordinals nor kinds. */
function addressNames(address: string): string[] {
  return address
    .split(' / ')
    .map((segment) => segment.replace(/#\d+$/, '').replace(/^[\w-]+:/, ''))
    .filter((name, index, names) => name !== '' && name !== names[index - 1]);
}

/**
 * A primitive as a person reads it: the last two names of its ordinal-free
 * address (`service:cart / state:cartLines / state:cartLines` → `cart / cartLines`).
 */
export function shortAddress(address: string): string {
  return addressNames(address).slice(-2).join(' / ');
}

function valueText(value: unknown): string {
  if (typeof value === 'string') return `« ${value} »`;
  const text = JSON.stringify(value) ?? String(value);
  return text.length > ARGUMENT_TEXT_LIMIT
    ? `${text.slice(0, ARGUMENT_TEXT_LIMIT - 1)}…`
    : text;
}

/** `croissant × 2` for a line of a cart, the compact value otherwise. */
function argumentText(value: unknown): string {
  if (!isRecord(value)) return valueText(value);
  const id = ['productId', 'id', 'sku', 'name']
    .map((key) => value[key])
    .find((item) => typeof item === 'string' || typeof item === 'number');
  const quantity = ['quantity', 'qty', 'count']
    .map((key) => value[key])
    .find((item) => typeof item === 'number');
  if (id === undefined) return valueText(value);
  return quantity === undefined ? String(id) : `${String(id)} × ${quantity}`;
}

function comparisonText(
  subject: string,
  condition: Readonly<Record<string, unknown>>,
): string {
  if (Object.hasOwn(condition, 'equals'))
    return i18n.t('conditionEquals', {
      subject,
      value: valueText(condition['equals']),
    });
  if (Object.hasOwn(condition, 'notEquals'))
    return i18n.t('conditionNotEquals', {
      subject,
      value: valueText(condition['notEquals']),
    });
  if (typeof condition['matches'] === 'string')
    return i18n.t('conditionMatches', {
      subject,
      value: condition['matches'],
    });
  if (condition['unmasked'] === true)
    return i18n.t('conditionUnmasked', { subject });
  return i18n.t(
    condition['exists'] === false ? 'conditionMissing' : 'conditionExists',
    { subject },
  );
}

function conditionText(condition: unknown): string {
  if (!isRecord(condition)) return JSON.stringify(condition);
  const visible = condition['text'] ?? condition['visibleText'];
  if (typeof visible === 'string')
    return i18n.t('conditionVisibleText', { detail: visible });
  if (typeof condition['route'] === 'string')
    return i18n.t('conditionRoute', { detail: condition['route'] });
  const path =
    typeof condition['path'] === 'string' && condition['path'] !== '.'
      ? condition['path']
      : undefined;
  if (typeof condition['address'] === 'string') {
    const owner = shortAddress(condition['address']);
    return comparisonText(
      path
        ? i18n.t('conditionOfSubject', { detail: path, subject: owner })
        : owner,
      condition,
    );
  }
  if (typeof condition['response'] === 'string' && path)
    return comparisonText(
      i18n.t('conditionOfResponse', {
        detail: path,
        subject: condition['response'],
      }),
      condition,
    );
  return JSON.stringify(condition);
}

/** `Appeler add (cartLines) : croissant × 2`, or `Créer avec …`. */
function callText(step: RecipeStep, create: boolean): string | undefined {
  const address = step['address'] ?? step['function'];
  if (typeof address !== 'string' || address === '') return undefined;
  const names = addressNames(address);
  const name = names.at(-1) ?? address;
  const owner = address.includes(' / ') ? names.at(-2) : undefined;
  const call = owner
    ? i18n.t(create ? 'recipeStepCreateOn' : 'recipeStepInvokeOn', {
        name,
        owner,
      })
    : i18n.t(create ? 'recipeStepCreate' : 'recipeStepInvoke', { name });
  const args = Array.isArray(step['args'])
    ? step['args']
    : step['input'] === undefined
      ? []
      : [step['input']];
  return args.length
    ? i18n.t('recipeStepArgs', {
        detail: call,
        value: args.map(argumentText).join(', '),
      })
    : call;
}

function actionText(action: unknown): string | undefined {
  if (!isRecord(action)) return undefined;
  if (typeof action['goto'] === 'string')
    return i18n.t('recipeStepGoto', { detail: action['goto'] });
  if (typeof action['id'] !== 'string') return undefined;
  const name = action['id'];
  if (Object.hasOwn(action, 'fill'))
    return i18n.t('recipeStepFill', { name, value: valueText(action['fill']) });
  if (typeof action['press'] === 'string')
    return i18n.t('recipeStepPress', { name, value: action['press'] });
  return i18n.t('recipeStepClick', { name });
}

function thenWait(step: RecipeStep, text: string): string {
  return step['waitFor'] === undefined
    ? text
    : i18n.t('recipeStepThenWait', {
        detail: text,
        subject: conditionText(step['waitFor']),
      });
}

function handoffText(step: RecipeStep): string {
  const message =
    typeof step['message'] === 'string' && step['message'].trim() !== ''
      ? step['message'].trim()
      : undefined;
  if (step['until'] === undefined)
    return i18n.t('recipeStepHandoff', {
      detail: message ?? i18n.t('recipeStepHandoffDefault'),
    });
  const until = conditionText(step['until']);
  return message
    ? i18n.t('recipeStepHandoffUntil', { detail: message, subject: until })
    : i18n.t('recipeStepWaitPerson', { subject: until });
}

function knownStepText(step: RecipeStep): string | undefined {
  switch (step['type']) {
    case 'network':
      return step['mode'] === 'mocked'
        ? i18n.t('recipeStepMockedNetwork')
        : i18n.t('recipeStepRealNetwork');
    case 'goto':
      return typeof step['route'] === 'string'
        ? i18n.t('recipeStepGoto', { detail: step['route'] })
        : undefined;
    case 'handoff':
      return handoffText(step);
    case 'invoke': {
      const text = callText(step, false);
      return text === undefined ? undefined : thenWait(step, text);
    }
    case 'create':
      return callText(step, true);
    case 'act': {
      const text = actionText(step['action'] ?? step);
      return text === undefined ? undefined : thenWait(step, text);
    }
    case 'ensure':
      return i18n.t('recipeStepEnsure', {
        detail: conditionText(step['condition']),
      });
    case 'expect':
      return i18n.t(
        step['level'] === 'essential'
          ? 'recipeStepExpectEssential'
          : 'recipeStepExpect',
        { detail: conditionText(step['condition']) },
      );
    case 'checkpoint':
      return i18n.t('recipeStepCheckpoint');
    default:
      return undefined;
  }
}

/** One recipe step in business words; the raw step stays at hand. */
export function recipeStepText(step: RecipeStep): string {
  const known = knownStepText(step);
  if (known !== undefined) return known;
  const { type, ...rest } = step;
  return `${String(type)} ${JSON.stringify(rest)}`;
}

export function recipeStepView(
  step: RecipeStep,
): Readonly<{ text: string; raw: string }> {
  return { text: recipeStepText(step), raw: JSON.stringify(step, null, 2) };
}

export function recipeRunText(run: ResumeRecipeRunSummary): string {
  return [
    dateTime.format(new Date(run.startedAt)),
    RECIPE_RUN_STATUS[run.status] ?? run.status,
    ...(run.currentStep === undefined
      ? []
      : [i18n.t('recipeRunStep', { count: run.currentStep + 1 })]),
    ...(run.failure ? [run.failure.detail] : []),
  ].join(' · ');
}

export function recipeValidationIssues(
  item: ResumeRecipeDetail | undefined,
): string {
  if (!item) return '';
  const issues = [...item.validation.issues];
  const failure = item.runs[0]?.failure;
  if (failure) {
    const step = i18n.t('recipeFailureStep', {
      count: (failure.step ?? 0) + 1,
      detail: failure.detail,
    });
    const repeated = issues.indexOf(failure.detail);
    if (repeated >= 0) issues[repeated] = step;
    else if (!issues.includes(step)) issues.push(step);
  }
  return issues.join(' · ');
}
