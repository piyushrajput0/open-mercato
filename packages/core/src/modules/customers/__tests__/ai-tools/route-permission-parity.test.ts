jest.mock('@open-mercato/shared/lib/encryption/find', () => ({
  findWithDecryption: jest.fn(),
  findOneWithDecryption: jest.fn(),
}))

jest.mock('@open-mercato/shared/lib/crud/custom-fields', () => ({
  loadCustomFieldValues: jest.fn(),
}))

import aiTools from '../../ai-tools'
import { metadata as activitiesRoute } from '../../api/activities/route'
import { metadata as addressesRoute } from '../../api/addresses/route'
import { metadata as commentsRoute } from '../../api/comments/route'
import { metadata as companiesRoute } from '../../api/companies/route'
import { metadata as dealsRoute } from '../../api/deals/route'
import { metadata as interactionsRoute } from '../../api/interactions/route'
import { metadata as peopleRoute } from '../../api/people/route'
import { metadata as pipelineStagesRoute } from '../../api/pipeline-stages/route'
import { metadata as addressFormatRoute } from '../../api/settings/address-format/route'
import { metadata as tagsRoute } from '../../api/tags/route'
import { metadata as todosRoute } from '../../api/todos/route'

type RouteGuard = { requireFeatures?: readonly string[] }

const matchingRoutes: Record<string, RouteGuard[]> = {
  'customers.list_people': [peopleRoute.GET],
  'customers.get_person': [peopleRoute.GET],
  'customers.list_companies': [companiesRoute.GET],
  'customers.get_company': [companiesRoute.GET],
  'customers.list_deals': [dealsRoute.GET],
  'customers.get_deal': [dealsRoute.GET],
  'customers.analyze_deals': [dealsRoute.GET],
  'customers.update_deal_stage': [dealsRoute.PUT],
  'customers.list_activities': [activitiesRoute.GET],
  'customers.list_tasks': [todosRoute.GET, interactionsRoute.GET],
  'customers.list_deal_comments': [commentsRoute.GET],
  'customers.list_record_comments': [commentsRoute.GET],
  'customers.manage_deal_comment': [commentsRoute.POST, commentsRoute.PUT, commentsRoute.DELETE],
  'customers.manage_record_comment': [commentsRoute.POST, commentsRoute.PUT, commentsRoute.DELETE],
  'customers.manage_deal_activity': [activitiesRoute.POST, activitiesRoute.PUT, activitiesRoute.DELETE],
  'customers.manage_record_activity': [activitiesRoute.POST, activitiesRoute.PUT, activitiesRoute.DELETE],
  'customers.list_addresses': [addressesRoute.GET],
  'customers.list_tags': [tagsRoute.GET],
  'customers.get_settings': [addressFormatRoute.GET],
  'customers.list_pipeline_stages': [pipelineStagesRoute.GET],
}

describe('customers AI tool permissions', () => {
  it('maps every tool to the API route that serves the same data', () => {
    expect(Object.keys(matchingRoutes).sort()).toEqual(aiTools.map((tool) => tool.name).sort())
  })

  it.each(aiTools.map((tool) => [tool.name, tool.requiredFeatures] as const))(
    '%s asks for the same permission as its API route',
    (name, requiredFeatures) => {
      for (const route of matchingRoutes[name]) {
        expect(requiredFeatures).toEqual(route.requireFeatures)
      }
    },
  )
})
