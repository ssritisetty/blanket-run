import { defineFunction } from '@aws-amplify/backend';

export const confirmDelivery = defineFunction({
  name: 'confirm-delivery',
  entry: './handler.ts',
  runtime: 20,
  resourceGroupName: 'data',
});
