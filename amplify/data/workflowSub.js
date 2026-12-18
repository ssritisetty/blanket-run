/**
 * AppSync JS pass-through handler for the `onWorkflowEvent` real-time subscription.
 * Whenever claimBundle, markPickedUp, redirectDelivery, confirmDelivery, or
 * releaseExpiredClaims succeeds, AppSync broadcasts the WorkflowResult over WebSockets.
 */
export function request() {
  return {};
}

export function response(ctx) {
  return ctx.result;
}
