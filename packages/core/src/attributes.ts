export type AttributeValidator = (value: unknown) => void
export type AttributeCleaner = (value: unknown) => unknown

export interface CleanAttribute {
  validate: AttributeValidator
  clean: AttributeCleaner
}

export interface DefaultedCleanAttribute extends CleanAttribute {
  default: unknown
}

const LABEL = Symbol.for('viveeditor.validatorLabel')

const labelled = (validate: AttributeValidator, what: string): AttributeValidator =>
  Object.defineProperty(validate, LABEL, { value: what })

export function validatorLabel(validate: unknown): string | null {
  if (typeof validate !== 'function') return null
  const label: unknown = Reflect.get(validate, LABEL)
  return typeof label === 'string' ? label : null
}

export function attributeValidator(
  accepts: (value: unknown) => boolean,
  what: string,
): AttributeValidator {
  return labelled((value) => {
    if (!accepts(value)) throw new RangeError(`Invalid ${what}.`)
  }, what)
}

export const nullOr =
  (accepts: (value: unknown) => boolean) =>
  (value: unknown): boolean =>
    value === null || accepts(value)

export function exactValidator(clean: AttributeCleaner, what: string): AttributeValidator {
  return labelled((value) => {
    const cleaned = clean(value)
    if (cleaned === null || cleaned === undefined || !Object.is(cleaned, value)) {
      throw new RangeError(`Invalid ${what}.`)
    }
  }, what)
}

export function cleanAttribute(clean: AttributeCleaner, what: string): CleanAttribute
export function cleanAttribute(
  clean: AttributeCleaner,
  what: string,
  fallback: unknown,
): DefaultedCleanAttribute
export function cleanAttribute(
  clean: AttributeCleaner,
  what: string,
  ...fallback: [] | [unknown]
): CleanAttribute | DefaultedCleanAttribute {
  const exact = exactValidator(clean, what)
  if (fallback.length === 0) return { validate: exact, clean }
  const [initial] = fallback
  return {
    default: initial,
    clean,
    validate: labelled((value) => {
      if (!Object.is(value, initial)) exact(value)
    }, what),
  }
}
