import { defineFunction } from '@aws-amplify/backend';

export const aiIntake = defineFunction({
  name: 'ai-intake',
  entry: './handler.ts',
  runtime: 20,
  timeoutSeconds: 30,
  resourceGroupName: 'data',
});
