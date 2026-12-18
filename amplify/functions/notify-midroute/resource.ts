import { defineFunction } from '@aws-amplify/backend';

export const notifyMidroute = defineFunction({
  name: 'notify-midroute',
  entry: './handler.ts',
  runtime: 20,
  resourceGroupName: 'data',
});
