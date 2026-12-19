import { defineFunction } from '@aws-amplify/backend';

export const demoTools = defineFunction({
  name: 'demo-tools',
  entry: './handler.ts',
  runtime: 20,
  timeoutSeconds: 30,
  resourceGroupName: 'data',
});
