import { fillUrlTemplate, UnsafeUrlTemplateValueError } from '../url-template'

const fill = (template: string, values: Record<string, unknown>, trusted: string[] = []) => (
  fillUrlTemplate(template, (token) => (
    token in values ? { value: values[token], trusted: trusted.includes(token) } : undefined
  ))
)

describe('fillUrlTemplate', () => {
  it.each([
    ['/api/products/{{id}}', '8d1f6f0a-1c5b-4d0e-9a57-0f7f5f0d1c11', '/api/products/8d1f6f0a-1c5b-4d0e-9a57-0f7f5f0d1c11'],
    ['/api/products/{{id}}', '../../auth/users?pageSize=2', '/api/products/..%2F..%2Fauth%2Fusers%3FpageSize%3D2'],
    ['/api/products/{{id}}', '%2e%2e', '/api/products/%252e%252e'],
    ['/api/products/{{id}}', 'a#b\\c', '/api/products/a%23b%5Cc'],
    ['/api/products?search={{id}}', 'a&pageSize=100', '/api/products?search=a%26pageSize%3D100'],
    ['/api/products?search={{id}}', '..', '/api/products?search=..'],
    ['/api/products?search={{id}}', '', '/api/products?search='],
  ])('keeps the value in its place in %s', (template, id, expected) => {
    const filled = fill(template, { id })
    expect(filled).toBe(expected)
    expect(new URL(filled, 'https://app.example').pathname.startsWith('/api/products')).toBe(true)
  })

  it.each([
    ['/api/products/{{id}}', { id: '.' }],
    ['/api/products/{{id}}', { id: '..' }],
    ['/api/products/{{id}}/prices', { id: '' }],
    ['/api/products/{{id}}{{id}}', { id: '.' }],
    ['/api/products/.{{id}}', { id: '.' }],
    ['/api/products/%2e{{id}}', { id: '.' }],
    ['/api/products\\{{id}}', { id: '..' }],
    ['/api/products/{{id}}?view=full', { id: '..' }],
  ])('refuses a value that would change the fixed path of %s', (template, values) => {
    expect(() => fill(template, values)).toThrow(UnsafeUrlTemplateValueError)
  })

  it.each([
    ['/api/products/{{id}}', '8d1f/prices'],
    ['/api/products/{{id}}/prices', 'a\\b'],
  ])('can refuse a value that starts a new segment of %s once the path is decoded', (template, id) => {
    const resolve = () => ({ value: id })
    expect(() => fillUrlTemplate(template, resolve, { refusePathSeparators: true })).toThrow(UnsafeUrlTemplateValueError)
    expect(() => fillUrlTemplate(template, resolve)).not.toThrow()
    expect(fillUrlTemplate('/api/products?search={{id}}', resolve, { refusePathSeparators: true }))
      .toBe(`/api/products?search=${encodeURIComponent(id)}`)
  })

  it('inserts a trusted base address as it is and leaves unknown placeholders in place', () => {
    expect(fill('{{base}}/api/products/{{missing}}', { base: 'https://app.example/shop' }, ['base']))
      .toBe('https://app.example/shop/api/products/{{missing}}')
  })
})
