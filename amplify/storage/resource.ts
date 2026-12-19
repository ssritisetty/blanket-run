import { defineStorage } from '@aws-amplify/backend';

/**
 * S3 storage bucket for:
 * - proof-photos/: volunteer proof-of-delivery photos shown on Dashboard
 * - voice-requests/: shelter Telugu/Hindi audio recordings for Amazon Transcribe
 */
export const storage = defineStorage({
  name: 'blanketRunMedia',
  access: (allow) => ({
    'proof-photos/*': [
      allow.authenticated.to(['read', 'write']),
      allow.groups(['coordinator', 'volunteer']).to(['read', 'write']),
    ],
    'voice-requests/*': [
      allow.authenticated.to(['read', 'write']),
      allow.groups(['coordinator', 'volunteer']).to(['read', 'write']),
    ],
  }),
});
