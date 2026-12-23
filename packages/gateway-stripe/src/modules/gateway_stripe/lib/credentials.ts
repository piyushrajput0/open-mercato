import type { EffectiveCredentialsValidator } from '@open-mercato/core/modules/integrations/lib/credentials-field-validation'
import { integration } from '../integration'

function isBlank(value: unknown): boolean {
  return typeof value !== 'string' || value.trim().length === 0
}

export function resolveStripeWebhookSecret(credentials: Readonly<Record<string, unknown>>): string | null {
  const secret = credentials.webhookSecret
  return typeof secret === 'string' && !isBlank(secret) ? secret.trim() : null
}

export const validateStripeCredentials: EffectiveCredentialsValidator = (credentials) => {
  const requiredFields = integration.credentials?.fields.filter((field) => field.required) ?? []
  if (requiredFields.some((field) => isBlank(credentials[field.key]))) {
    return { errorKey: 'gateway_stripe.errors.requiredCredentials' }
  }
  return { credentials: { ...credentials } }
}
