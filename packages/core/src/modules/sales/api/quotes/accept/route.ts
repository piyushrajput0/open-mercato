import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createRequestContainer } from '@open-mercato/shared/lib/di/container'
import type { CommandBus, CommandRuntimeContext } from '@open-mercato/shared/lib/commands'
import { resolveTranslations } from '@open-mercato/shared/lib/i18n/server'
import { CrudHttpError, isCrudHttpError, notFound } from '@open-mercato/shared/lib/crud/errors'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import type { EntityManager } from '@mikro-orm/postgresql'
import { LockMode } from '@mikro-orm/core'
import { getAuthFromRequest } from '@open-mercato/shared/lib/auth/server'
import { findOneWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import { readEndpointRateLimitConfig, readRateLimitEnabled } from '@open-mercato/shared/lib/ratelimit/config'
import {
  enforceIpRateLimit,
  RATE_LIMIT_FALLBACK_KEY,
  RATE_LIMIT_UNAVAILABLE_FALLBACK,
  RATE_LIMIT_UNAVAILABLE_KEY,
  rateLimitErrorSchema,
  rateLimitUnavailableResponse,
  resolveRateLimiterService,
  shouldBypassRateLimitInTestMode,
} from '@open-mercato/shared/lib/ratelimit/helpers'
import { recurringQuoteConversionErrorSchema } from '../../openapi'
import { validateSameOriginMutationRequest } from './originGuard'
import { hashAuthToken } from '../../../../auth/lib/tokenHash'
import { SalesOrder, SalesQuote } from '../../../data/entities'
import { quoteAcceptSchema } from '../../../data/validators'
import { resolveStatusEntryIdByValue } from '../../../lib/statusHelpers'
import {
  createQuoteApprovalLookup,
  evaluateQuoteApprovalGate,
  resolveEffectiveTenantId,
} from '../../../lib/publicQuoteTenantScope'
import { notificationTypes } from '../../../notifications'
import { resolveNotificationService } from '../../../../notifications/lib/notificationService'
import { buildFeatureNotificationFromType } from '../../../../notifications/lib/notificationBuilder'
import { createLogger } from '@open-mercato/shared/lib/logger'
import { reportTelemetryError } from '@open-mercato/shared/lib/telemetry/runtime'
import { getCommandInterceptorHttpRejection } from '@open-mercato/shared/lib/commands/errors'
import { getTelemetryRuntime, reportTelemetryError } from '@open-mercato/shared/lib/telemetry/runtime'

const logger = createLogger('sales')
let loggedMissingRateLimiter = false

function logMissingRateLimiterOnce(): void {
  if (loggedMissingRateLimiter) return
  loggedMissingRateLimiter = true
  logger.error('Rate limiter service is not registered — check RATE_LIMIT_* configuration; skipping rate limit check', {
    route: 'sales.quotes.accept',
  })
}

/** @internal Reset the one-time absent rate-limiter diagnostic flag in unit tests. */
export function resetMissingRateLimiterDiagnostic(): void {
  loggedMissingRateLimiter = false
}

type ConvertToOrderResult = {
  result?: { orderId?: string } | null
  orderId?: string
}

export const metadata = {
  POST: { requireAuth: false },
}

async function notifyStaffOfAcceptedQuote(
  container: Awaited<ReturnType<typeof createRequestContainer>>,
  quote: SalesQuote,
  order: { orderId: string; orderNumber: string },
): Promise<void> {
  try {
    const typeDef = notificationTypes.find((type) => type.type === 'sales.quote.accepted')
    if (!typeDef) return
    const notificationInput = buildFeatureNotificationFromType(typeDef, {
      requiredFeature: 'sales.quotes.manage',
      bodyVariables: { quoteNumber: quote.quoteNumber, orderNumber: order.orderNumber },
      sourceEntityType: 'sales:order',
      sourceEntityId: order.orderId,
      linkHref: `/backend/sales/orders/${order.orderId}`,
    })
    await resolveNotificationService(container).createForFeature(notificationInput, {
      tenantId: quote.tenantId,
      organizationId: quote.organizationId ?? null,
    })
  } catch (err) {
    logger.error('sales.quotes.accept staff notification failed', { err, orderId: order.orderId })
    reportTelemetryError(err, {
      module: 'sales',
      code: 'sales.quote_accepted_notification_failed',
      attributes: { orderId: order.orderId },
    })
  }
}

const quoteAcceptRateLimitConfig = readEndpointRateLimitConfig('SALES_QUOTES_ACCEPT', {
  points: 10,
  duration: 60,
  blockDuration: 300,
  keyPrefix: 'sales_quote_accept',
})

export async function POST(req: Request) {
  try {
    const { translate } = await resolveTranslations()
    const sameOriginViolation = validateSameOriginMutationRequest(req)
    if (sameOriginViolation) {
      return NextResponse.json(
        { error: translate('sales.quotes.accept.forbidden', 'Cross-site quote acceptance is not allowed.') },
        { status: 403 },
      )
    }

    let rateLimiterService: ReturnType<typeof resolveRateLimiterService> = null
    let checkedClientIp = false
    const rateLimitErrorMessage = translate('api.errors.rateLimit', 'Too many requests. Please try again later.')
    if (!shouldBypassRateLimitInTestMode(req) && readRateLimitEnabled()) {
      try {
        rateLimiterService = resolveRateLimiterService()
      } catch {
        try {
          const payload = new Error('[internal] Rate limiter unavailable')
          const attrs = { module: 'sales', code: 'sales.quotes_accept_rate_limit_unavailable' }
          if (typeof reportTelemetryError === 'function') {
            reportTelemetryError(payload, attrs)
          } else if (typeof getTelemetryRuntime === 'function') {
            getTelemetryRuntime()?.reportError(payload, attrs)
          }
        } catch {
          // Telemetry must never disrupt fail-closed 503 responses.
        }
        return rateLimitUnavailableResponse(
          translate(RATE_LIMIT_UNAVAILABLE_KEY, RATE_LIMIT_UNAVAILABLE_FALLBACK),
        )
      }
      if (!rateLimiterService) {
        logMissingRateLimiterOnce()
      }
    }
    const limitConfig = rateLimiterService?.sharedEnabled
      ? { ...quoteAcceptRateLimitConfig, requireShared: true }
      : quoteAcceptRateLimitConfig
    if (rateLimiterService) {
      const rateLimitResponse = await enforceIpRateLimit(req, limitConfig, {
        rateLimiterService,
        failClosed: true,
        errorMessage: rateLimitErrorMessage,
        telemetryModule: 'sales',
        telemetryCode: 'sales.quotes_accept_rate_limit_unavailable',
        key: (ip) => {
          if (!ip) return null
          checkedClientIp = true
          return ip
        },
      })
      if (rateLimitResponse) return rateLimitResponse
    }

    const { token } = quoteAcceptSchema.parse(await req.json().catch(() => ({})))
    const auth = await getAuthFromRequest(req)
    const container = await createRequestContainer()
    const em = (container.resolve('em') as EntityManager).fork()

    const hashedToken = hashAuthToken(token)
    const effectiveTenantId = resolveEffectiveTenantId(auth)
    // A session whose tenant cannot be resolved must not fall through to an unscoped lookup.
    // Anonymous callers (no auth) and tenant-less API keys stay unscoped by design.
    if (auth && effectiveTenantId === null && auth.isApiKey !== true) {
      throw new CrudHttpError(404, { error: translate('sales.quotes.accept.notFound', 'Quote not found.') })
    }
    const tenantScope = effectiveTenantId ? { tenantId: effectiveTenantId } : undefined

    const commandBus = container.resolve('commandBus') as CommandBus

    // Lock the quote, flip it to confirmed, and convert it to an order inside a
    // single transaction. The conversion command reuses this transaction (and its
    // PESSIMISTIC_WRITE lock) via ctx.transactionalEm, so the status flip and the
    // order creation are atomic: if conversion fails the whole transaction rolls
    // back, leaving the quote in its prior 'sent' state with no partial order and
    // no need for an out-of-band compensating write.
    const acceptance = await em.transactional(async (trx) => {
      const findQuoteByToken = (acceptanceToken: string) =>
        findOneWithDecryption(
          trx,
          SalesQuote,
          {
            acceptanceToken,
            ...(effectiveTenantId ? { tenantId: effectiveTenantId } : {}),
            deletedAt: null,
          },
          { lockMode: LockMode.PESSIMISTIC_WRITE },
          tenantScope,
        )
      const quote = await findQuoteByToken(hashedToken)
      if (rateLimiterService && !checkedClientIp) {
        const key = quote
          ? `quote:${quote.tenantId}:${quote.organizationId}:${quote.id}`
          : RATE_LIMIT_FALLBACK_KEY
        const rateLimitResponse = await enforceIpRateLimit(req, limitConfig, {
          rateLimiterService,
          failClosed: true,
          key,
          errorMessage: rateLimitErrorMessage,
          telemetryModule: 'sales',
          telemetryCode: 'sales.quotes_accept_rate_limit_unavailable',
        })
        if (rateLimitResponse) return { response: rateLimitResponse }
      }
      if (!quote) {
        throw notFound(translate('sales.quotes.accept.notFound', 'Quote not found.'))
      }

      const now = new Date()
      if (quote.validUntil && quote.validUntil.getTime() < now.getTime()) {
        throw new CrudHttpError(400, { error: translate('sales.quotes.accept.expired', 'This quote has expired.') })
      }

      if ((quote.status ?? null) !== 'sent') {
        throw new CrudHttpError(400, {
          error: translate('sales.quotes.accept.invalidStatus', 'This quote cannot be accepted in its current status.'),
        })
      }

      const rawRequirement = quote.approvalRequirement ?? null
      const gate = rawRequirement
        ? await evaluateQuoteApprovalGate({
            rawRequirement,
            quote,
            lookupApproval: createQuoteApprovalLookup(
              container,
              { tenantId: quote.tenantId, organizationId: quote.organizationId },
              trx,
            ),
          })
        : 'not_required'
      if (gate === 'unsatisfied') {
        throw new CrudHttpError(409, {
          error: translate(
            'sales.quotes.accept.requiresApproval',
            'This quote needs approval for its current total before it can be accepted. Please contact the seller.',
          ),
          code: 'quote_requires_approval',
        })
      }

      quote.status = 'confirmed'
      quote.statusEntryId = await resolveStatusEntryIdByValue(trx, {
        tenantId: quote.tenantId,
        organizationId: quote.organizationId,
        value: 'confirmed',
      })
      quote.updatedAt = now
      trx.persist(quote)
      await trx.flush()

      const ctx: CommandRuntimeContext = {
        container,
        auth: null,
        tenantId: quote.tenantId,
        organizationScope: null,
        selectedOrganizationId: quote.organizationId,
        organizationIds: [quote.organizationId],
        request: req,
        transactionalEm: trx,
      }

      const result = (await commandBus.execute('sales.quotes.convert_to_order', { input: { quoteId: quote.id }, ctx })) as ConvertToOrderResult | null
      const orderId = result?.result?.orderId ?? result?.orderId ?? quote.id

      return { quote, orderId }
    })

    if (acceptance.response) return acceptance.response
    const { quote, orderId } = acceptance
    const order = await findOneWithDecryption(em, SalesOrder, { id: orderId, deletedAt: null }, {}, tenantScope)
    const orderNumber = order?.orderNumber ?? orderId

    await notifyStaffOfAcceptedQuote(container, quote, { orderId, orderNumber })

    return NextResponse.json({ orderId, orderNumber })
  } catch (err) {
    if (isCrudHttpError(err)) {
      return NextResponse.json(err.body, { status: err.status })
    }
    const interceptorRejection = getCommandInterceptorHttpRejection(err)
    if (interceptorRejection) {
      return NextResponse.json(interceptorRejection.body, { status: interceptorRejection.status })
    }
    const { translate } = await resolveTranslations()
    logger.error('sales.quotes.accept failed', { err })
    return NextResponse.json({ error: translate('sales.quotes.accept.failed', 'Failed to accept quote.') }, { status: 400 })
  }
}

export const openApi: OpenApiRouteDoc = {
  tag: 'Sales',
  summary: 'Accept a quote (public)',
  methods: {
    POST: {
      summary: 'Accept quote and convert to order',
      requestBody: {
        contentType: 'application/json',
        schema: quoteAcceptSchema,
      },
      responses: [
        {
          status: 200,
          description: 'Quote accepted and order created',
          schema: z.object({ orderId: z.string().uuid(), orderNumber: z.string() }),
        },
        { status: 400, description: 'Invalid or expired quote', schema: z.object({ error: z.string() }) },
        { status: 403, description: 'Cross-site request rejected', schema: z.object({ error: z.string() }) },
        { status: 404, description: 'Quote not found', schema: z.object({ error: z.string() }) },
        {
          status: 409,
          description: 'The quote requires an approval that no longer covers it',
          schema: z.object({ error: z.string(), code: z.literal('quote_requires_approval') }),
        },
        {
          status: 422,
          description: 'Recurring quote has no lines or its start date has passed',
          schema: recurringQuoteConversionErrorSchema,
        },
        { status: 429, description: 'Too many requests', schema: rateLimitErrorSchema },
        { status: 503, description: 'Rate limiter unavailable', schema: rateLimitErrorSchema },
      ],
    },
  },
}
