import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import type { AppSyncIdentityCognito } from 'aws-lambda';

const client = new DynamoDBClient({});
export const docClient = DynamoDBDocumentClient.from(client, {
  marshallOptions: { removeUndefinedValues: true },
});

export interface WorkflowResult {
  ok: boolean;
  code: string;
  message: string;
  bundleId?: string;
  deliveryId?: string;
  shelterId?: string;
  actorId?: string;
  occurredAt?: string;
}

export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

export function getFieldName(event: unknown): string {
  if (!event || typeof event !== 'object') return '';
  const e = event as { fieldName?: string; info?: { fieldName?: string } };
  return e.fieldName ?? e.info?.fieldName ?? '';
}

export function getCognitoCallerId(identity: unknown): string {
  if (!identity || typeof identity !== 'object') {
    throw new Error('Unauthorized: missing caller identity');
  }
  const cognito = identity as Partial<AppSyncIdentityCognito>;
  const caller = cognito.sub || cognito.username;
  if (!caller) {
    throw new Error('Unauthorized: Cognito user identity required');
  }
  return caller;
}

export function getCognitoCallerLabel(identity: unknown): string {
  if (!identity || typeof identity !== 'object') {
    return 'Volunteer';
  }
  const cognito = identity as Partial<AppSyncIdentityCognito> & {
    claims?: Record<string, unknown>;
  };
  const email = cognito.claims?.email;
  if (typeof email === 'string' && email.trim()) return email.trim();
  const preferred = cognito.claims?.['cognito:username'];
  if (typeof preferred === 'string' && preferred.trim()) return preferred.trim();
  return cognito.username || cognito.sub || 'Volunteer';
}
