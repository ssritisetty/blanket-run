import { defineFunction } from '@aws-amplify/backend';

export const voiceRequest = defineFunction({
  name: 'voice-request',
  entry: './handler.ts',
  runtime: 20,
  timeoutSeconds: 45,
  resourceGroupName: 'data',
});
