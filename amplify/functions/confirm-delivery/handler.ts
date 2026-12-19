import { GetCommand, ScanCommand, TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import type { AppSyncResolverEvent } from 'aws-lambda';
import {
  docClient,
  getCognitoCallerId,
  requireEnv,
  type WorkflowResult,
} from '../_shared/dynamo';

interface ConfirmDeliveryArgs {
  deliveryId: string;
  shelterId?: string;
  proofPhotoKey?: string;
}

interface DeliveryRow {
  id: string;
  bundleId: string;
  volunteerId: string;
  shelterId?: string;
  status: string;
}

interface BundleRow {
  id: string;
  itemType: string;
  quantity: number;
  status: string;
}

interface ShelterNeedRow {
  id: string;
  shelterId: string;
  itemType: string;
  quantityNeeded: number;
  quantityFulfilled: number;
}

/**
 * Confirms delivery using a DynamoDB Transaction (TransactWriteCommand):
 * - Updates Delivery -> DELIVERED
 * - Updates Bundle -> DELIVERED
 * - Increments ShelterNeed.quantityFulfilled by min(bundle.quantity, remainingNeed)
 *   with a ConditionExpression ensuring quantityFulfilled NEVER exceeds quantityNeeded.
 */
export const handler = async (
  event: AppSyncResolverEvent<ConfirmDeliveryArgs>,
): Promise<WorkflowResult> => {
  const bundleTable = requireEnv('BUNDLE_TABLE');
  const deliveryTable = requireEnv('DELIVERY_TABLE');
  const shelterNeedTable = requireEnv('SHELTER_NEED_TABLE');
  const volunteerId = getCognitoCallerId(event.identity);
  const { deliveryId, shelterId, proofPhotoKey } = event.arguments;

  if (!deliveryId) {
    return { ok: false, code: 'INVALID_INPUT', message: 'deliveryId is required.' };
  }

  const deliveryRes = await docClient.send(
    new GetCommand({ TableName: deliveryTable, Key: { id: deliveryId } }),
  );
  const delivery = deliveryRes.Item as DeliveryRow | undefined;
  if (!delivery) {
    return { ok: false, code: 'NOT_FOUND', message: 'Delivery record not found.' };
  }
  if (delivery.volunteerId !== volunteerId && !delivery.volunteerId.startsWith(`${volunteerId}#`)) {
    return {
      ok: false,
      code: 'FORBIDDEN',
      message: 'Only the claiming volunteer can confirm this delivery.',
    };
  }
  if (delivery.status !== 'CLAIMED' && delivery.status !== 'PICKED_UP') {
    return {
      ok: false,
      code: 'INVALID_STATE',
      message: `Delivery is already ${delivery.status}.`,
    };
  }

  const targetShelterId = shelterId || delivery.shelterId;
  if (!targetShelterId) {
    return { ok: false, code: 'INVALID_INPUT', message: 'Target shelterId is required.' };
  }

  const bundleRes = await docClient.send(
    new GetCommand({ TableName: bundleTable, Key: { id: delivery.bundleId } }),
  );
  const bundle = bundleRes.Item as BundleRow | undefined;
  if (!bundle) {
    return { ok: false, code: 'NOT_FOUND', message: 'Bundle not found.' };
  }

  // Find matching ShelterNeed for (targetShelterId, bundle.itemType)
  const needsRes = await docClient.send(
    new ScanCommand({
      TableName: shelterNeedTable,
      FilterExpression: 'shelterId = :sid AND itemType = :itemType',
      ExpressionAttributeValues: {
        ':sid': targetShelterId,
        ':itemType': bundle.itemType,
      },
    }),
  );

  const matchingNeeds = (needsRes.Items ?? []) as ShelterNeedRow[];
  matchingNeeds.sort(
    (a, b) =>
      b.quantityNeeded - b.quantityFulfilled - (a.quantityNeeded - a.quantityFulfilled),
  );
  const need = matchingNeeds[0];

  if (!need) {
    return {
      ok: false,
      code: 'NEED_ALREADY_MET',
      message:
        'This shelter has no open need for this item type. Please choose the suggested next best shelter.',
      bundleId: bundle.id,
      deliveryId,
      shelterId: targetShelterId,
    };
  }

  const remaining = Math.max(0, need.quantityNeeded - need.quantityFulfilled);
  if (remaining <= 0) {
    return {
      ok: false,
      code: 'NEED_ALREADY_MET',
      message:
        'This shelter’s need is already fulfilled (or was reduced mid-route). Redirect to the next best shelter!',
      bundleId: bundle.id,
      deliveryId,
      shelterId: targetShelterId,
    };
  }

  const appliedQty = Math.min(bundle.quantity, remaining);
  const newFulfilled = need.quantityFulfilled + appliedQty;
  const surplus = bundle.quantity - appliedQty;
  const now = new Date().toISOString();

  try {
    await docClient.send(
      new TransactWriteCommand({
        TransactItems: [
          {
            Update: {
              TableName: deliveryTable,
              Key: { id: deliveryId },
              ConditionExpression:
                'volunteerId = :vid AND (#status = :claimed OR #status = :pickedUp)',
              UpdateExpression: proofPhotoKey
                ? 'SET #status = :delivered, shelterId = :sid, deliveredAt = :now, updatedAt = :now, proofPhotoKey = :photoKey'
                : 'SET #status = :delivered, shelterId = :sid, deliveredAt = :now, updatedAt = :now',
              ExpressionAttributeNames: { '#status': 'status' },
              ExpressionAttributeValues: {
                ':vid': delivery.volunteerId,
                ':claimed': 'CLAIMED',
                ':pickedUp': 'PICKED_UP',
                ':delivered': 'DELIVERED',
                ':sid': targetShelterId,
                ':now': now,
                ...(proofPhotoKey ? { ':photoKey': proofPhotoKey } : {}),
              },
            },
          },
          {
            Update: {
              TableName: bundleTable,
              Key: { id: bundle.id },
              ConditionExpression: '#status = :claimed OR #status = :pickedUp',
              UpdateExpression:
                'SET #status = :delivered, #version = if_not_exists(#version, :zero) + :one, updatedAt = :now REMOVE claimExpiresAt',
              ExpressionAttributeNames: { '#status': 'status', '#version': 'version' },
              ExpressionAttributeValues: {
                ':claimed': 'CLAIMED',
                ':pickedUp': 'PICKED_UP',
                ':delivered': 'DELIVERED',
                ':zero': 0,
                ':one': 1,
                ':now': now,
              },
            },
          },
          {
            Update: {
              TableName: shelterNeedTable,
              Key: { id: need.id },
              // Guarantees quantityFulfilled never exceeds quantityNeeded even under race conditions
              ConditionExpression:
                'quantityFulfilled = :expectedFulfilled AND quantityNeeded >= :newFulfilled',
              UpdateExpression: 'SET quantityFulfilled = :newFulfilled, updatedAt = :now',
              ExpressionAttributeValues: {
                ':expectedFulfilled': need.quantityFulfilled,
                ':newFulfilled': newFulfilled,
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
        code: 'CONFLICT_RETRY',
        message:
          'Shelter need or delivery changed during confirmation. Review the updated need and retry.',
        bundleId: bundle.id,
        deliveryId,
        shelterId: targetShelterId,
      };
    }
    throw err;
  }

  console.log(
    JSON.stringify({
      event: 'DELIVERY_CONFIRMED',
      deliveryId,
      bundleId: bundle.id,
      shelterId: targetShelterId,
      needId: need.id,
      appliedQty,
      surplus,
      newFulfilled,
      quantityNeeded: need.quantityNeeded,
    }),
  );

  return {
    ok: true,
    code: 'DELIVERED',
    message:
      surplus > 0
        ? `Delivered ${appliedQty} ${bundle.itemType.toLowerCase()}(s) (capped at shelter need; ${surplus} surplus noted).`
        : `Delivered all ${appliedQty} ${bundle.itemType.toLowerCase()}(s)!`,
    bundleId: bundle.id,
    deliveryId,
    shelterId: targetShelterId,
    actorId: volunteerId,
    occurredAt: now,
  };
};
