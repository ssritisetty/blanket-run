import { randomUUID } from 'node:crypto';
import { GetCommand, PutCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import type { AppSyncResolverEvent } from 'aws-lambda';
import {
  docClient,
  getCognitoCallerId,
  getCognitoCallerLabel,
  requireEnv,
  type WorkflowResult,
} from '../_shared/dynamo';

interface ClaimBundleArgs {
  bundleId: string;
  shelterId: string;
  claimerTag?: string;
}

const CLAIM_TTL_MINUTES = 30;

/**
 * Collision-proof bundle claim using a DynamoDB Conditional Write.
 * Only succeeds if the Bundle exists and status === 'AVAILABLE'.
 * If two volunteers claim simultaneously, DynamoDB guarantees exactly one wins.
 */
export const handler = async (
  event: AppSyncResolverEvent<ClaimBundleArgs>,
): Promise<WorkflowResult> => {
  const bundleTable = requireEnv('BUNDLE_TABLE');
  const deliveryTable = requireEnv('DELIVERY_TABLE');
  const baseCallerId = getCognitoCallerId(event.identity);
  const baseCallerLabel = getCognitoCallerLabel(event.identity);

  const { bundleId, shelterId, claimerTag } = event.arguments;
  const cleanTag = claimerTag?.trim();
  const volunteerId = cleanTag ? `${baseCallerId}#${cleanTag}` : baseCallerId;
  const volunteerLabel = cleanTag || baseCallerLabel;

  if (!bundleId || !shelterId) {
    return {
      ok: false,
      code: 'INVALID_INPUT',
      message: 'Both bundleId and shelterId are required.',
    };
  }

  const nowDate = new Date();
  const now = nowDate.toISOString();
  const expiresAt = new Date(nowDate.getTime() + CLAIM_TTL_MINUTES * 60_000).toISOString();

  try {
    await docClient.send(
      new UpdateCommand({
        TableName: bundleTable,
        Key: { id: bundleId },
        // THE CORE CONCURRENCY GUARD:
        // Rejects atomically at the DynamoDB storage layer if another volunteer claimed first.
        ConditionExpression: 'attribute_exists(id) AND #status = :available',
        UpdateExpression:
          'SET #status = :claimed, claimedBy = :volunteerId, claimExpiresAt = :expiresAt, #version = if_not_exists(#version, :zero) + :one, updatedAt = :now',
        ExpressionAttributeNames: {
          '#status': 'status',
          '#version': 'version',
        },
        ExpressionAttributeValues: {
          ':available': 'AVAILABLE',
          ':claimed': 'CLAIMED',
          ':volunteerId': volunteerId,
          ':expiresAt': expiresAt,
          ':zero': 0,
          ':one': 1,
          ':now': now,
        },
        ReturnValues: 'ALL_NEW',
      }),
    );
  } catch (err) {
    const errorName = (err as { name?: string })?.name;
    if (errorName === 'ConditionalCheckFailedException') {
      const current = await docClient.send(
        new GetCommand({ TableName: bundleTable, Key: { id: bundleId } }),
      );
      const existing = current.Item as { status?: string; claimedBy?: string } | undefined;
      if (!existing) {
        return {
          ok: false,
          code: 'NOT_FOUND',
          message: 'Bundle was not found.',
          bundleId,
        };
      }
      const bySelf = existing.claimedBy === volunteerId;
      const winnerLabel = existing.claimedBy?.includes('#')
        ? existing.claimedBy.split('#').slice(1).join('#')
        : 'another volunteer';
      return {
        ok: false,
        code: 'ALREADY_CLAIMED',
        message: bySelf
          ? 'You have already claimed this bundle.'
          : `Already claimed by ${winnerLabel} (status: ${existing.status ?? 'CLAIMED'}).`,
        bundleId,
        actorId: volunteerId,
        occurredAt: now,
      };
    }
    throw err;
  }

  const deliveryId = randomUUID();
  await docClient.send(
    new PutCommand({
      TableName: deliveryTable,
      Item: {
        id: deliveryId,
        __typename: 'Delivery',
        bundleId,
        volunteerId,
        volunteerLabel,
        shelterId,
        status: 'CLAIMED',
        createdAt: now,
        updatedAt: now,
      },
    }),
  );

  console.log(
    JSON.stringify({
      event: 'BUNDLE_CLAIMED',
      bundleId,
      deliveryId,
      shelterId,
      volunteerId,
      volunteerLabel,
      claimExpiresAt: expiresAt,
    }),
  );

  return {
    ok: true,
    code: 'CLAIMED',
    message: `${volunteerLabel} claimed bundle! Pick up within 30 minutes.`,
    bundleId,
    deliveryId,
    shelterId,
    actorId: volunteerId,
    occurredAt: now,
  };
};
