import { randomUUID } from 'node:crypto';
import {
  AdminAddUserToGroupCommand,
  AdminCreateUserCommand,
  AdminGetUserCommand,
  AdminSetUserPasswordCommand,
  CognitoIdentityProviderClient,
} from '@aws-sdk/client-cognito-identity-provider';
import { PublishCommand, SNSClient } from '@aws-sdk/client-sns';
import { DeleteCommand, GetCommand, PutCommand, ScanCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import type { AppSyncResolverEvent } from 'aws-lambda';
import { docClient, getCognitoCallerId, getFieldName, requireEnv, type WorkflowResult } from '../_shared/dynamo';

interface BootstrapArgs {
  reset?: boolean;
}

interface SimulateMidRouteArgs {
  shelterId: string;
  itemType: string;
  newQuantityNeeded: number;
}

const DEMO_PASSWORD = process.env.DEMO_PASSWORD ?? 'WinterRun#2026';

const DEMO_USERS = [
  { email: 'coordinator@blanketrun.test', group: 'coordinator' },
  { email: 'volunteer1@blanketrun.test', group: 'volunteer' },
  { email: 'volunteer2@blanketrun.test', group: 'volunteer' },
] as const;

const cognito = new CognitoIdentityProviderClient({});
const sns = new SNSClient({});

async function ensureDemoCognitoUsers(userPoolId: string): Promise<void> {
  for (const u of DEMO_USERS) {
    let exists = false;
    try {
      await cognito.send(new AdminGetUserCommand({ UserPoolId: userPoolId, Username: u.email }));
      exists = true;
    } catch (err) {
      if ((err as { name?: string })?.name !== 'UserNotFoundException') {
        throw err;
      }
    }

    if (!exists) {
      await cognito.send(
        new AdminCreateUserCommand({
          UserPoolId: userPoolId,
          Username: u.email,
          UserAttributes: [
            { Name: 'email', Value: u.email },
            { Name: 'email_verified', Value: 'true' },
          ],
          MessageAction: 'SUPPRESS',
        }),
      );
    }

    await cognito.send(
      new AdminSetUserPasswordCommand({
        UserPoolId: userPoolId,
        Username: u.email,
        Password: DEMO_PASSWORD,
        Permanent: true,
      }),
    );

    await cognito.send(
      new AdminAddUserToGroupCommand({
        UserPoolId: userPoolId,
        Username: u.email,
        GroupName: u.group,
      }),
    );
  }
}

async function clearTable(tableName: string): Promise<void> {
  const scan = await docClient.send(
    new ScanCommand({ TableName: tableName, ProjectionExpression: 'id' }),
  );
  for (const item of scan.Items ?? []) {
    if (typeof item.id === 'string') {
      await docClient.send(new DeleteCommand({ TableName: tableName, Key: { id: item.id } }));
    }
  }
}

async function seedHyderabadData(tables: {
  pointTable: string;
  bundleTable: string;
  shelterTable: string;
  needTable: string;
  deliveryTable: string;
}, reset: boolean): Promise<{ seeded: boolean; summary: string }> {
  if (reset) {
    await Promise.all([
      clearTable(tables.deliveryTable),
      clearTable(tables.bundleTable),
      clearTable(tables.needTable),
      clearTable(tables.shelterTable),
      clearTable(tables.pointTable),
    ]);
  } else {
    const existing = await docClient.send(
      new ScanCommand({ TableName: tables.pointTable, Limit: 1, ProjectionExpression: 'id' }),
    );
    if ((existing.Items?.length ?? 0) > 0) {
      return { seeded: false, summary: 'Demo users verified; sample data already present.' };
    }
  }

  const now = new Date().toISOString();

  const points = [
    { name: 'Ameerpet Community Hall', area: 'Ameerpet', latitude: 17.4375, longitude: 78.4483 },
    { name: 'Madhapur Tech Park Dropoff', area: 'Madhapur', latitude: 17.4483, longitude: 78.3915 },
    { name: 'Secunderabad Station Hub', area: 'Secunderabad', latitude: 17.4399, longitude: 78.4983 },
    { name: 'Koti College Relief Desk', area: 'Koti', latitude: 17.385, longitude: 78.4867 },
  ];

  const pointIds: Record<string, string> = {};
  for (const p of points) {
    const id = randomUUID();
    pointIds[p.area] = id;
    await docClient.send(
      new PutCommand({
        TableName: tables.pointTable,
        Item: { id, __typename: 'CollectionPoint', ...p, createdAt: now, updatedAt: now },
      }),
    );
  }

  const shelters = [
    { name: 'Night Shelter Begumpet', area: 'Begumpet', latitude: 17.4436, longitude: 78.4663 },
    { name: 'Nampally Railway Night Shelter', area: 'Nampally', latitude: 17.3924, longitude: 78.4683 },
    { name: 'Charminar Old City Shelter', area: 'Charminar', latitude: 17.3616, longitude: 78.4747 },
    { name: 'Kukatpally Labour Camp', area: 'Kukatpally', latitude: 17.4849, longitude: 78.4138 },
    { name: 'Jubilee Hills Rain Shelter', area: 'Jubilee Hills', latitude: 17.4319, longitude: 78.4071 },
  ];

  const shelterIds: Record<string, string> = {};
  for (const s of shelters) {
    const id = randomUUID();
    shelterIds[s.area] = id;
    await docClient.send(
      new PutCommand({
        TableName: tables.shelterTable,
        Item: { id, __typename: 'Shelter', ...s, createdAt: now, updatedAt: now },
      }),
    );
  }

  const needs = [
    { shelterId: shelterIds['Begumpet'], itemType: 'BLANKET', quantityNeeded: 30, quantityFulfilled: 0 },
    { shelterId: shelterIds['Begumpet'], itemType: 'JACKET', quantityNeeded: 15, quantityFulfilled: 0 },
    { shelterId: shelterIds['Nampally'], itemType: 'BLANKET', quantityNeeded: 40, quantityFulfilled: 0 },
    { shelterId: shelterIds['Charminar'], itemType: 'BLANKET', quantityNeeded: 35, quantityFulfilled: 0 },
    { shelterId: shelterIds['Charminar'], itemType: 'JACKET', quantityNeeded: 20, quantityFulfilled: 0 },
    { shelterId: shelterIds['Kukatpally'], itemType: 'JACKET', quantityNeeded: 24, quantityFulfilled: 0 },
    { shelterId: shelterIds['Kukatpally'], itemType: 'BLANKET', quantityNeeded: 20, quantityFulfilled: 0 },
    { shelterId: shelterIds['Jubilee Hills'], itemType: 'BLANKET', quantityNeeded: 25, quantityFulfilled: 0 },
    { shelterId: shelterIds['Jubilee Hills'], itemType: 'JACKET', quantityNeeded: 18, quantityFulfilled: 0 },
  ];

  for (const n of needs) {
    await docClient.send(
      new PutCommand({
        TableName: tables.needTable,
        Item: { id: randomUUID(), __typename: 'ShelterNeed', ...n, createdAt: now, updatedAt: now },
      }),
    );
  }

  const bundles = [
    { collectionPointId: pointIds['Ameerpet'], itemType: 'BLANKET', size: 'Single Wool', quantity: 25 },
    { collectionPointId: pointIds['Ameerpet'], itemType: 'JACKET', size: 'Adult L', quantity: 15 },
    { collectionPointId: pointIds['Ameerpet'], itemType: 'BLANKET', size: 'Heavy Quilt', quantity: 20 },
    { collectionPointId: pointIds['Secunderabad'], itemType: 'BLANKET', size: 'Double Fleece', quantity: 30 },
    { collectionPointId: pointIds['Secunderabad'], itemType: 'JACKET', size: 'Adult M', quantity: 16 },
    { collectionPointId: pointIds['Koti'], itemType: 'BLANKET', size: 'Mixed Wool', quantity: 20 },
    { collectionPointId: pointIds['Koti'], itemType: 'JACKET', size: 'Kids / Youth', quantity: 12 },
    { collectionPointId: pointIds['Koti'], itemType: 'BLANKET', size: 'Thermal Fleece', quantity: 18 },
    { collectionPointId: pointIds['Madhapur'], itemType: 'JACKET', size: 'Adult XL', quantity: 18 },
    { collectionPointId: pointIds['Madhapur'], itemType: 'BLANKET', size: 'Double Wool', quantity: 22 },
  ];

  for (const b of bundles) {
    await docClient.send(
      new PutCommand({
        TableName: tables.bundleTable,
        Item: {
          id: randomUUID(),
          __typename: 'Bundle',
          ...b,
          status: 'AVAILABLE',
          version: 1,
          createdAt: now,
          updatedAt: now,
        },
      }),
    );
  }

  return {
    seeded: true,
    summary: 'Seeded 4 collection points, 5 shelters with needs, and 10 bundles around Hyderabad.',
  };
}

export const handler = async (
  event: AppSyncResolverEvent<BootstrapArgs | SimulateMidRouteArgs>,
): Promise<WorkflowResult> => {
  const fieldName = getFieldName(event);
  const now = new Date().toISOString();

  if (fieldName === 'bootstrapDemo') {
    const userPoolId = requireEnv('USER_POOL_ID');
    const pointTable = requireEnv('COLLECTION_POINT_TABLE');
    const bundleTable = requireEnv('BUNDLE_TABLE');
    const shelterTable = requireEnv('SHELTER_TABLE');
    const needTable = requireEnv('SHELTER_NEED_TABLE');
    const deliveryTable = requireEnv('DELIVERY_TABLE');

    const { reset = false } = (event.arguments ?? {}) as BootstrapArgs;

    await ensureDemoCognitoUsers(userPoolId);
    const result = await seedHyderabadData(
      { pointTable, bundleTable, shelterTable, needTable, deliveryTable },
      Boolean(reset),
    );

    return {
      ok: true,
      code: result.seeded ? 'DEMO_SEEDED' : 'DEMO_READY',
      message: result.summary,
      occurredAt: now,
    };
  }

  if (fieldName === 'simulateMidRouteDrop') {
    const callerId = getCognitoCallerId(event.identity);
    const shelterTable = requireEnv('SHELTER_TABLE');
    const needTable = requireEnv('SHELTER_NEED_TABLE');
    const topicArn = process.env.SNS_TOPIC_ARN;
    const { shelterId, itemType, newQuantityNeeded } = event.arguments as SimulateMidRouteArgs;

    if (!shelterId || !itemType) {
      return { ok: false, code: 'INVALID_INPUT', message: 'shelterId and itemType are required.' };
    }

    const shelterRes = await docClient.send(
      new GetCommand({ TableName: shelterTable, Key: { id: shelterId } }),
    );
    const shelterName = (shelterRes.Item as { name?: string } | undefined)?.name ?? 'Target shelter';

    const needsRes = await docClient.send(
      new ScanCommand({
        TableName: needTable,
        FilterExpression: 'shelterId = :sid AND itemType = :itype',
        ExpressionAttributeValues: { ':sid': shelterId, ':itype': itemType },
      }),
    );
    const need = (needsRes.Items ?? [])[0] as
      | { id: string; quantityNeeded: number; quantityFulfilled: number }
      | undefined;

    if (!need) {
      return {
        ok: false,
        code: 'NOT_FOUND',
        message: `${shelterName} has no ${itemType.toLowerCase()} need record to update.`,
        shelterId,
      };
    }

    const safeNeeded = Math.max(need.quantityFulfilled, Math.max(0, Math.round(newQuantityNeeded)));

    await docClient.send(
      new UpdateCommand({
        TableName: needTable,
        Key: { id: need.id },
        UpdateExpression: 'SET quantityNeeded = :q, updatedAt = :now',
        ExpressionAttributeValues: { ':q': safeNeeded, ':now': now },
      }),
    );

    const text = `[Blanket Run Mid-Route Alert] ${shelterName} lowered ${itemType.toLowerCase()} need from ${need.quantityNeeded} to ${safeNeeded}. Redirect active runs to the next best shelter!`;

    if (topicArn) {
      try {
        await sns.send(
          new PublishCommand({
            TopicArn: topicArn,
            Subject: `Blanket Run Mid-Route Alert: ${shelterName}`,
            Message: text,
          }),
        );
      } catch (err) {
        console.warn('SNS publish warning:', (err as Error).message);
      }
    }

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
