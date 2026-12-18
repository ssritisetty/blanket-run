import { defineFunction } from '@aws-amplify/backend';

export const updateDelivery = defineFunction({
  name: 'update-delivery',
  entry: './handler.ts',
  runtime: 20,
  resourceGroupName: 'data',
});
