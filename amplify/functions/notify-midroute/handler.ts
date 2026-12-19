import { PublishCommand, SNSClient, SubscribeCommand } from '@aws-sdk/client-sns';
import type { AppSyncResolverEvent } from 'aws-lambda';
import { getCognitoCallerId, getFieldName, requireEnv, type WorkflowResult } from '../_shared/dynamo';

interface SubscribeArgs {
  channel: string;
  endpoint: string;
}

interface NotifyArgs {
  shelterId: string;
  shelterName: string;
  itemType: string;
  newQuantityNeeded: number;
  affectedVolunteerCount: number;
}

const sns = new SNSClient({});

/**
 * Handles WhatsApp-style alert subscriptions and mid-route shelter change broadcasts via Amazon SNS.
 */
export const handler = async (
  event: AppSyncResolverEvent<SubscribeArgs | NotifyArgs>,
): Promise<WorkflowResult> => {
  const topicArn = requireEnv('SNS_TOPIC_ARN');
  const callerId = getCognitoCallerId(event.identity);
  const fieldName = getFieldName(event);
  const now = new Date().toISOString();

  if (fieldName === 'subscribeAlerts') {
    const { channel, endpoint } = event.arguments as SubscribeArgs;
    const protocol = channel.toUpperCase() === 'SMS' ? 'sms' : 'email';
    const cleanEndpoint = endpoint.trim();

    if (!cleanEndpoint) {
      return { ok: false, code: 'INVALID_INPUT', message: 'Please enter an email or phone number.' };
    }
    if (protocol === 'sms' && !/^\+\d{8,15}$/.test(cleanEndpoint)) {
      return {
        ok: false,
        code: 'INVALID_PHONE',
        message: 'Phone number must be in E.164 format (e.g. +919876543210).',
      };
    }

    try {
      await sns.send(
        new SubscribeCommand({
          TopicArn: topicArn,
          Protocol: protocol,
          Endpoint: cleanEndpoint,
        }),
      );
      return {
        ok: true,
        code: 'SNS_SUBSCRIBED',
        message:
          protocol === 'email'
            ? `Subscribed ${cleanEndpoint} via Amazon SNS! Check your inbox to confirm.`
            : `Subscribed ${cleanEndpoint} for SMS alerts via Amazon SNS.`,
        actorId: callerId,
        occurredAt: now,
      };
    } catch (err) {
      return {
        ok: false,
        code: 'SNS_ERROR',
        message: `Amazon SNS subscription failed: ${(err as Error).message}`,
      };
    }
  }

  if (fieldName === 'notifyMidRouteChange') {
    const { shelterId, shelterName, itemType, newQuantityNeeded, affectedVolunteerCount } =
      event.arguments as NotifyArgs;

    const text = `[Blanket Run Alert] ${shelterName} updated ${itemType.toLowerCase()} need to ${newQuantityNeeded}. ${affectedVolunteerCount} active run(s) may have surplus—open Blanket Run to redirect to the next best shelter.`;

    try {
      await sns.send(
        new PublishCommand({
          TopicArn: topicArn,
          Subject: `Blanket Run Mid-Route Alert: ${shelterName}`,
          Message: text,
        }),
      );
    } catch (err) {
      console.warn('SNS Publish warning:', (err as Error).message);
    }

    console.log(
      JSON.stringify({
        event: 'MID_ROUTE_SNS_ALERT',
        shelterId,
        shelterName,
        itemType,
        newQuantityNeeded,
        affectedVolunteerCount,
      }),
    );

    return {
      ok: true,
      code: 'MID_ROUTE_ALERT',
      message: text,
      shelterId,
      actorId: callerId,
      occurredAt: now,
    };
  }

  return { ok: false, code: 'UNKNOWN_OPERATION', message: `Unsupported operation: ${fieldName}` };
};
