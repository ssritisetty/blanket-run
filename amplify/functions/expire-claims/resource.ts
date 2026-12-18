import { defineFunction } from '@aws-amplify/backend';

export const expireClaims = defineFunction({
  name: 'expire-claims',
  entry: './handler.ts',
  runtime: 20,
  schedule: 'every 5m',
  resourceGroupName: 'data',
});
