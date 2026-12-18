import { GetCommand, TransactWriteCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import type { AppSyncResolverEvent } from 'aws-lambda';
import {
  docClient,
  getCognitoCallerId,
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

/**
 * Handles volunteer status transitions before final drop-off:
 * - markPickedUp: CLAIMED -> PICKED_UP (atomically updates Delivery + Bundle)
 * - redirectDelivery: switches target shelter mid-route when shelter needs change
 */
export const handler = async (
  event: AppSyncResolverEvent<UpdateDeliveryArgs>,
): Promise<WorkflowResult> => {
  const bundleTable = requireEnv('BUNDLE_TABLE');
  const deliveryTable = requireEnv('DELIVERY_TABLE');
  const volunteerId = getCognitoCallerId(event.identity);
  const fieldName = event.info.fieldName;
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
  if (delivery.volunteerId !== volunteerId) {
    return {
      ok: false,
      code: 'FORBIDDEN',
      message: 'Only the volunteer who claimed this bundle can update it.',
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
                  ':vid': volunteerId,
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
                  ':vid': volunteerId,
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

    console.log(JSON.stringify({ event: 'BUNDLE_PICKED_UP', deliveryId, bundleId: delivery.bundleId, volunteerId }));
    return {
      ok: true,
      code: 'PICKED_UP',
      message: 'Marked as picked up. Head to the shelter to complete delivery.',
      bundleId: delivery.bundleId,
      deliveryId,
      shelterId: delivery.shelterId,
      actorId: volunteerId,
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
          ':vid': volunteerId,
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
      actorId: volunteerId,
      occurredAt: now,
    };
  }

  return { ok: false, code: 'UNKNOWN_OPERATION', message: `Unsupported operation: ${fieldName}` };
};
