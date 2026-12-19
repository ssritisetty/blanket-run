import { GetCommand, TransactWriteCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import type { AppSyncIdentityCognito, AppSyncResolverEvent } from 'aws-lambda';
import {
  docClient,
  getCognitoCallerId,
  getFieldName,
  requireEnv,
  type WorkflowResult,
} from '../_shared/dynamo';

interface UpdateDeliveryArgs {
  deliveryId: string;
  newShelterId?: string;
}

interface DeliveryRow {
  id: string;
  bundleId: string;
  volunteerId: string;
  shelterId?: string;
  status: string;
}

function isOwnerOrCoordinator(
  deliveryVolunteerId: string,
  callerId: string,
  identity: unknown,
): boolean {
  if (deliveryVolunteerId === callerId || deliveryVolunteerId.startsWith(`${callerId}#`)) {
    return true;
  }
  const cognito = identity as Partial<AppSyncIdentityCognito> | undefined;
  const groups = cognito?.groups;
  return Array.isArray(groups) && groups.includes('coordinator');
}

/**
 * Handles volunteer status transitions before final drop-off:
 * - markPickedUp: CLAIMED -> PICKED_UP (atomically updates Delivery + Bundle)
 * - redirectDelivery: switches target shelter mid-route when shelter needs change
 * - cancelClaim: releases a CLAIMED bundle back to AVAILABLE (useful to re-run concurrency tests)
 */
export const handler = async (
  event: AppSyncResolverEvent<UpdateDeliveryArgs>,
): Promise<WorkflowResult> => {
  const bundleTable = requireEnv('BUNDLE_TABLE');
  const deliveryTable = requireEnv('DELIVERY_TABLE');
  const volunteerId = getCognitoCallerId(event.identity);
  const fieldName = getFieldName(event);
  const { deliveryId, newShelterId } = event.arguments;

  if (!deliveryId) {
    return { ok: false, code: 'INVALID_INPUT', message: 'deliveryId is required.' };
  }

  const res = await docClient.send(
    new GetCommand({ TableName: deliveryTable, Key: { id: deliveryId } }),
  );
  const delivery = res.Item as DeliveryRow | undefined;

  if (!delivery) {
    return { ok: false, code: 'NOT_FOUND', message: 'Delivery record not found.' };
  }
  if (!isOwnerOrCoordinator(delivery.volunteerId, volunteerId, event.identity)) {
    return {
      ok: false,
      code: 'FORBIDDEN',
      message: 'Only the volunteer who claimed this bundle (or a coordinator) can update it.',
    };
  }

  const now = new Date().toISOString();

  if (fieldName === 'markPickedUp') {
    if (delivery.status !== 'CLAIMED') {
      return {
        ok: false,
        code: 'INVALID_STATE',
        message: `Cannot mark picked up from status ${delivery.status}.`,
        bundleId: delivery.bundleId,
        deliveryId,
      };
    }

    try {
      await docClient.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Update: {
                TableName: deliveryTable,
                Key: { id: deliveryId },
                ConditionExpression: '#status = :claimed AND volunteerId = :vid',
                UpdateExpression:
                  'SET #status = :pickedUp, pickedUpAt = :now, updatedAt = :now',
                ExpressionAttributeNames: { '#status': 'status' },
                ExpressionAttributeValues: {
                  ':claimed': 'CLAIMED',
                  ':pickedUp': 'PICKED_UP',
                  ':vid': delivery.volunteerId,
                  ':now': now,
                },
              },
            },
            {
              Update: {
                TableName: bundleTable,
                Key: { id: delivery.bundleId },
                ConditionExpression: '#status = :claimed AND claimedBy = :vid',
                UpdateExpression:
                  'SET #status = :pickedUp, #version = if_not_exists(#version, :zero) + :one, updatedAt = :now REMOVE claimExpiresAt',
                ExpressionAttributeNames: { '#status': 'status', '#version': 'version' },
                ExpressionAttributeValues: {
                  ':claimed': 'CLAIMED',
                  ':pickedUp': 'PICKED_UP',
                  ':vid': delivery.volunteerId,
                  ':zero': 0,
                  ':one': 1,
                  ':now': now,
                },
              },
            },
          ],
        }),
      );
    } catch (err) {
      if ((err as { name?: string })?.name === 'TransactionCanceledException') {
        return {
          ok: false,
          code: 'STATE_CONFLICT',
          message: 'Claim expired or changed before pickup was confirmed.',
          bundleId: delivery.bundleId,
          deliveryId,
        };
      }
      throw err;
    }

    console.log(JSON.stringify({ event: 'BUNDLE_PICKED_UP', deliveryId, bundleId: delivery.bundleId, volunteerId: delivery.volunteerId }));
    return {
      ok: true,
      code: 'PICKED_UP',
      message: 'Marked as picked up. Head to the shelter to complete delivery.',
      bundleId: delivery.bundleId,
      deliveryId,
      shelterId: delivery.shelterId,
      actorId: delivery.volunteerId,
      occurredAt: now,
    };
  }

  if (fieldName === 'redirectDelivery') {
    if (!newShelterId) {
      return { ok: false, code: 'INVALID_INPUT', message: 'newShelterId is required.' };
    }
    if (delivery.status !== 'CLAIMED' && delivery.status !== 'PICKED_UP') {
      return {
        ok: false,
        code: 'INVALID_STATE',
        message: `Cannot redirect delivery in status ${delivery.status}.`,
      };
    }

    await docClient.send(
      new UpdateCommand({
        TableName: deliveryTable,
        Key: { id: deliveryId },
        ConditionExpression: 'volunteerId = :vid AND (#status = :claimed OR #status = :pickedUp)',
        UpdateExpression: 'SET shelterId = :newShelterId, updatedAt = :now',
        ExpressionAttributeNames: { '#status': 'status' },
        ExpressionAttributeValues: {
          ':vid': delivery.volunteerId,
          ':claimed': 'CLAIMED',
          ':pickedUp': 'PICKED_UP',
          ':newShelterId': newShelterId,
          ':now': now,
        },
      }),
    );

    console.log(
      JSON.stringify({
        event: 'DELIVERY_REDIRECTED',
        deliveryId,
        bundleId: delivery.bundleId,
        fromShelterId: delivery.shelterId,
        toShelterId: newShelterId,
      }),
    );
    return {
      ok: true,
      code: 'REDIRECTED',
      message: 'Delivery destination updated to the new shelter.',
      bundleId: delivery.bundleId,
      deliveryId,
      shelterId: newShelterId,
      actorId: delivery.volunteerId,
      occurredAt: now,
    };
  }

  if (fieldName === 'cancelClaim') {
    if (delivery.status !== 'CLAIMED') {
      return {
        ok: false,
        code: 'INVALID_STATE',
        message: `Only CLAIMED bundles can be released (current: ${delivery.status}).`,
      };
    }

    try {
      await docClient.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Update: {
                TableName: deliveryTable,
                Key: { id: deliveryId },
                ConditionExpression: '#status = :claimed',
                UpdateExpression: 'SET #status = :cancelled, updatedAt = :now',
                ExpressionAttributeNames: { '#status': 'status' },
                ExpressionAttributeValues: {
                  ':claimed': 'CLAIMED',
                  ':cancelled': 'CANCELLED',
                  ':now': now,
                },
              },
            },
            {
              Update: {
                TableName: bundleTable,
                Key: { id: delivery.bundleId },
                ConditionExpression: '#status = :claimed',
                UpdateExpression:
                  'SET #status = :available, #version = if_not_exists(#version, :zero) + :one, updatedAt = :now REMOVE claimedBy, claimExpiresAt',
                ExpressionAttributeNames: { '#status': 'status', '#version': 'version' },
                ExpressionAttributeValues: {
                  ':claimed': 'CLAIMED',
                  ':available': 'AVAILABLE',
                  ':zero': 0,
                  ':one': 1,
                  ':now': now,
                },
              },
            },
          ],
        }),
      );
    } catch (err) {
      if ((err as { name?: string })?.name === 'TransactionCanceledException') {
        return {
          ok: false,
          code: 'STATE_CONFLICT',
          message: 'Bundle state changed before release.',
        };
      }
      throw err;
    }

    return {
      ok: true,
      code: 'CLAIM_RELEASED',
      message: 'Bundle released back to AVAILABLE.',
      bundleId: delivery.bundleId,
      deliveryId,
      occurredAt: now,
    };
  }

  return { ok: false, code: 'UNKNOWN_OPERATION', message: `Unsupported operation: ${fieldName}` };
};
