import { ScanCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { docClient, requireEnv, type WorkflowResult } from '../_shared/dynamo';

interface ExpiredBundleRow {
  id: string;
  claimExpiresAt?: string;
}

interface DeliveryRow {
  id: string;
}

/**
 * Releases any CLAIMED bundle whose 30-minute claimExpiresAt timestamp has passed.
 * Runs automatically every 5 minutes via EventBridge AND can be invoked on demand
 * via the `releaseExpiredClaims` AppSync mutation.
 */
export const handler = async (): Promise<WorkflowResult> => {
  const bundleTable = requireEnv('BUNDLE_TABLE');
  const deliveryTable = requireEnv('DELIVERY_TABLE');
  const now = new Date().toISOString();

  const expiredRes = await docClient.send(
    new ScanCommand({
      TableName: bundleTable,
      FilterExpression:
        '#status = :claimed AND attribute_exists(claimExpiresAt) AND claimExpiresAt <= :now',
      ExpressionAttributeNames: { '#status': 'status' },
      ExpressionAttributeValues: {
        ':claimed': 'CLAIMED',
        ':now': now,
      },
    }),
  );

  const expiredBundles = (expiredRes.Items ?? []) as ExpiredBundleRow[];
  let releasedCount = 0;

  for (const bundle of expiredBundles) {
    try {
      await docClient.send(
        new UpdateCommand({
          TableName: bundleTable,
          Key: { id: bundle.id },
          ConditionExpression: '#status = :claimed AND claimExpiresAt <= :now',
          UpdateExpression:
            'SET #status = :available, #version = if_not_exists(#version, :zero) + :one, updatedAt = :now REMOVE claimedBy, claimExpiresAt',
          ExpressionAttributeNames: {
            '#status': 'status',
            '#version': 'version',
          },
          ExpressionAttributeValues: {
            ':claimed': 'CLAIMED',
            ':available': 'AVAILABLE',
            ':zero': 0,
            ':one': 1,
            ':now': now,
          },
        }),
      );
      releasedCount += 1;

      // Cancel matching CLAIMED delivery records for this bundle
      const deliveriesRes = await docClient.send(
        new ScanCommand({
          TableName: deliveryTable,
          FilterExpression: 'bundleId = :bid AND #status = :claimed',
          ExpressionAttributeNames: { '#status': 'status' },
          ExpressionAttributeValues: {
            ':bid': bundle.id,
            ':claimed': 'CLAIMED',
          },
        }),
      );

      for (const del of (deliveriesRes.Items ?? []) as DeliveryRow[]) {
        await docClient.send(
          new UpdateCommand({
            TableName: deliveryTable,
            Key: { id: del.id },
            ConditionExpression: '#status = :claimed',
            UpdateExpression: 'SET #status = :cancelled, updatedAt = :now',
            ExpressionAttributeNames: { '#status': 'status' },
            ExpressionAttributeValues: {
              ':claimed': 'CLAIMED',
              ':cancelled': 'CANCELLED',
              ':now': now,
            },
          }),
        );
      }
    } catch (err) {
      // If a volunteer picked it up right as the sweep ran, ConditionalCheckFailedException skips safely
      if ((err as { name?: string })?.name !== 'ConditionalCheckFailedException') {
        throw err;
      }
    }
  }

  console.log(JSON.stringify({ event: 'EXPIRE_CLAIMS_SWEEP', releasedCount, at: now }));

  return {
    ok: true,
    code: 'EXPIRED_SWEEP',
    message:
      releasedCount > 0
        ? `Returned ${releasedCount} expired claim(s) to AVAILABLE.`
        : 'No expired claims found.',
    occurredAt: now,
  };
};
