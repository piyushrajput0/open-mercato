import { CronExpressionParser } from 'cron-parser'
import { MAX_CRON_EXPRESSION_LENGTH } from '@open-mercato/shared/lib/schedule/cron'
import { scheduleCreateSchema, scheduleUpdateSchema } from '../../data/validators'
import { getNextOccurrences, parseCronExpression, validateCron, validateCronExpression } from '../cronParser'

const range = (from: number, to: number) => (
  Array.from({ length: to - from + 1 }, (_unused, index) => from + index).join(',')
)
const everyValueListed = [range(0, 59), range(0, 23), range(1, 31), range(1, 12), range(0, 6)].join(' ')

const update = (scheduleValue: string) => scheduleUpdateSchema.safeParse({
  id: '22222222-2222-4222-8222-222222222222',
  scheduleType: 'cron',
  scheduleValue,
})
const create = (scheduleValue: string) => scheduleCreateSchema.safeParse({
  name: 'Nightly',
  scopeType: 'system',
  scheduleType: 'cron',
  scheduleValue,
  targetType: 'queue',
  targetQueue: 'jobs',
})
const invalidFields = (result: ReturnType<typeof create> | ReturnType<typeof update>) => (
  result.error?.issues.map((issue) => issue.path.join('.')) ?? []
)

describe('cron expression length', () => {
  it.each([
    ['a long list', `${'*,'.repeat(5000)}* * * * *`],
    ['a padded number', `${'0'.repeat(10_000)} 0 * * *`],
    ['padded whitespace', `0${' '.repeat(10_000)}0 * * *`],
  ])('refuses %s without parsing it', (_label, oversized) => {
    const parse = jest.spyOn(CronExpressionParser, 'parse')

    expect(parseCronExpression(oversized)).toMatchObject({ isValid: false, error: expect.any(String) })
    expect(getNextOccurrences(oversized, 3)).toEqual([])
    expect(validateCronExpression(oversized)).toMatchObject({ ok: false, error: expect.any(String) })
    expect(validateCron(oversized)).toBe(false)
    expect(invalidFields(create(oversized))).toContain('scheduleValue')
    expect(invalidFields(update(oversized))).toContain('scheduleValue')
    expect(parse).not.toHaveBeenCalled()

    parse.mockRestore()
  })

  it('accepts an expression that lists every value of every field', () => {
    expect(everyValueListed.length).toBeLessThan(MAX_CRON_EXPRESSION_LENGTH)
    expect(validateCron(everyValueListed)).toBe(true)
    expect(invalidFields(create(everyValueListed))).not.toContain('scheduleValue')
    expect(invalidFields(update(everyValueListed))).not.toContain('scheduleValue')
  })
})
