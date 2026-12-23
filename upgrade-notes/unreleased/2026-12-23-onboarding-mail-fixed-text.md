---
issue: 13976
---

## Onboarding mails no longer repeat the names from the sign-up form (#13976)

The confirmation mail and the workspace ready mail use fixed text. The keys `onboarding.email.greeting`, `onboarding.email.body`, `onboarding.readyEmail.greeting` and `onboarding.readyEmail.body` no longer get `{firstName}` and `{organizationName}`.

If your app overrides one of these keys, remove the placeholders from your text. They would show up as they are in the mail.
