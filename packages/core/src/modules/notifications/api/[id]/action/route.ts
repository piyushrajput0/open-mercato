import { z } from 'zod'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi/types'
import { readJsonSafe } from '@open-mercato/shared/lib/http/readJsonSafe'
import { executeActionSchema } from '../../../data/validators'
import { actionConflictResponseSchema, actionResultResponseSchema, errorResponseSchema } from '../../openapi'
import {
  NOTIFICATION_RESOURCE_KIND,
  notificationCrudErrorResponse,
  notificationValidationErrorResponse,
  resolveNotificationContext,
  runGuardedNotificationWrite,
} from '../../../lib/routeHelpers'
import { getCommandInterceptorHttpRejection, isCommandInterceptorError } from '@open-mercato/shared/lib/commands/errors'
import { toRouteErrorResponse } from '@open-mercato/shared/lib/crud/route-error-response'
import { resolveTranslations } from '@open-mercato/shared/lib/i18n/server'
import { createLogger } from '@open-mercato/shared/lib/logger'
import { resolveNotificationActionHref, toSafeNotificationHref } from '../../../lib/safeHref'

export const metadata = {
  POST: { requireAuth: true },
}

const logger = createLogger('notifications').child({ component: 'action' })

const pathParamsSchema = z.object({ id: z.string().uuid() })

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const pathParams = pathParamsSchema.safeParse(await params)
  if (!pathParams.success) return notificationValidationErrorResponse(pathParams.error)
  const { id } = pathParams.data

  const { service, scope, ctx } = await resolveNotificationContext(req)
  if (scope.selectionRejected) {
    return Response.json({
      error: ctx.translate('api.errors.organizationSelectionInvalid', 'Your selected organization is no longer available. Please re-select an organization and try again.'),
      code: 'organization_selection_invalid',
    }, { status: 422 })
  }

  const body = await readJsonSafe<unknown>(req, {})
  const parsed = executeActionSchema.safeParse(body)
  if (!parsed.success) {
    return notificationValidationErrorResponse(parsed.error)
  }
  const input = parsed.data

  try {
    const guarded = await runGuardedNotificationWrite(
      ctx.container,
      scope,
      req,
      {
        resourceKind: NOTIFICATION_RESOURCE_KIND,
        resourceId: id,
        operation: 'custom',
        payload: input as Record<string, unknown>,
      },
      () => service.executeAction(id, input, {
        ...scope,
        request: req,
        actorRoles: ctx.auth?.roles,
      }),
    )
    if (!guarded.ok) return guarded.response
    const { notification, result } = guarded.result

    const action = notification.actionData?.actions?.find((a) => a.id === input.actionId)
    const href = toSafeNotificationHref(resolveNotificationActionHref(action?.href, notification.sourceEntityId)) ?? undefined

    return Response.json({
      ok: true,
      result,
      href,
    })
  } catch (error) {
    const errorResponse = notificationCrudErrorResponse(error)
    if (errorResponse) return errorResponse

    const interceptorRejection = getCommandInterceptorHttpRejection(error)
    if (interceptorRejection) return Response.json(interceptorRejection.body, { status: interceptorRejection.status })
    if (isCommandInterceptorError(error)) return Response.json({ error: error.message }, { status: 400 })

    logger.error('Failed to execute notification action', { err: error, notificationId: id })
    const { t } = await resolveTranslations()
    return toRouteErrorResponse(error, {
      request: req,
      module: 'notifications',
      code: 'notifications.action_failed',
      status: 400,
      body: () => ({ error: t('notifications.error.action', 'Failed to execute action') }),
    })
  }
}

export const openApi: OpenApiRouteDoc = {
  tag: 'Notifications',
  pathParams: pathParamsSchema,
  methods: {
    POST: {
      summary: 'Execute notification action',
      requestBody: { schema: executeActionSchema },
      responses: [
        { status: 200, description: 'Action executed successfully', schema: actionResultResponseSchema },
      ],
      errors: [
        { status: 400, description: 'Invalid payload or action could not execute', schema: errorResponseSchema },
        {
          status: 403,
          description: 'Command authorization failed (`code: notification_action_forbidden`), or a mutation guard refused the request',
          schema: actionConflictResponseSchema,
        },
        { status: 404, description: 'Notification not found', schema: errorResponseSchema },
        {
          status: 409,
          description: 'The action was already executed or changed, or a guard or command reported a conflict',
          schema: actionConflictResponseSchema,
        },
        { status: 422, description: 'The selected organization is invalid, or a mutation guard refused the action', schema: actionConflictResponseSchema },
        { status: 423, description: 'The notification or target resource is locked', schema: actionConflictResponseSchema },
      ],
    },
  },
}
