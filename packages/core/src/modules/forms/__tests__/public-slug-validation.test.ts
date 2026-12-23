/** @jest-environment node */
import type { EntityManager } from '@mikro-orm/postgresql'
import { DistributionService } from '../services/distribution-service'

type DistributionServiceDeps = ConstructorParameters<typeof DistributionService>[0]

function createService() {
  const findOne = jest.fn(async () => null)
  const service = new DistributionService({
    emFactory: () => ({ findOne }) as unknown as EntityManager,
  } as unknown as DistributionServiceDeps)
  return { service, findOne }
}

describe('public distribution slug validation', () => {
  it.each(['\u0000', 'public\u0000slug', '', 'a b', 'x'.repeat(201)])(
    'treats the malformed slug %j as unknown without a database read',
    async (slug) => {
      const { service, findOne } = createService()

      await expect(service.resolveBySlug(slug)).rejects.toMatchObject({ code: 'NOT_FOUND', httpStatus: 404 })
      await expect(service.getEmbedPolicyBySlug(slug)).resolves.toEqual({
        frameAncestors: "frame-ancestors 'none'",
        embeddable: false,
      })
      expect(findOne).not.toHaveBeenCalled()
    },
  )

  it('looks up a well formed slug', async () => {
    const { service, findOne } = createService()

    await expect(service.resolveBySlug('Ab3_x-9')).rejects.toMatchObject({ code: 'NOT_FOUND' })
    expect(findOne).toHaveBeenCalledTimes(1)
  })
})
