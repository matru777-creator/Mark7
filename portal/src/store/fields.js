// Business fields the app may update, camelCase -> column.
export const BUSINESS_FIELDS = {
  name: 'name', plan: 'plan', planStatus: 'plan_status', trialEndsAt: 'trial_ends_at',
  rzpSubscriptionId: 'rzp_subscription_id', currentPeriodEnd: 'current_period_end',
  inboxAccountId: 'inbox_account_id', inboxUserId: 'inbox_user_id', inboxStatus: 'inbox_status',
  inboxError: 'inbox_error', flowsRequestedAt: 'flows_requested_at', createdAt: 'created_at',
};
export class EmailTakenError extends Error { constructor() { super('EMAIL_TAKEN'); this.code = 'EMAIL_TAKEN'; } }
