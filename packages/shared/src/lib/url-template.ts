const TOKEN_PATTERN = /\{\{([^}]+)\}\}/g
const INSERTED_VALUE_MARK = '\u0000'
const EMPTY_OR_DOT_SEGMENT = /^(?:\.|%2e){0,2}$/i

export type UrlTemplateValue = {
  value: unknown
  /** Insert the value as it is. Only for values that a user cannot supply, such as a configured base address. */
  trusted?: boolean
}

export class UnsafeUrlTemplateValueError extends Error {
  constructor() {
    super('[internal] A value inserted into a URL path must not be empty, "." or ".."')
    this.name = 'UnsafeUrlTemplateValueError'
  }
}

/**
 * Fills `{{token}}` placeholders in a URL so that an inserted value stays inside
 * the path segment or query value it was written into and cannot change the
 * fixed part of the address. A token the resolver answers with `undefined` is
 * left in place.
 */
export function fillUrlTemplate(
  template: string,
  resolveToken: (token: string, offset: number) => UrlTemplateValue | undefined,
): string {
  const marked = template
    .replaceAll(INSERTED_VALUE_MARK, '')
    .replace(TOKEN_PATTERN, (placeholder: string, token: string, offset: number) => {
      const resolved = resolveToken(token, offset)
      if (!resolved) return placeholder
      const text = String(resolved.value)
      return resolved.trusted ? text : `${INSERTED_VALUE_MARK}${encodeURIComponent(text)}`
    })

  const [path] = marked.split(/[?#]/, 1)
  const hasUnsafeSegment = path
    .split(/[\\/]/)
    .some((segment) => (
      segment.includes(INSERTED_VALUE_MARK)
      && EMPTY_OR_DOT_SEGMENT.test(segment.replaceAll(INSERTED_VALUE_MARK, ''))
    ))
  if (hasUnsafeSegment) throw new UnsafeUrlTemplateValueError()

  return marked.replaceAll(INSERTED_VALUE_MARK, '')
}
