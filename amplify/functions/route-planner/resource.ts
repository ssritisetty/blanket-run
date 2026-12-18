import { defineFunction } from '@aws-amplify/backend';

export const routePlanner = defineFunction({
  name: 'route-planner',
  entry: './handler.ts',
  runtime: 20,
  resourceGroupName: 'data',
});
