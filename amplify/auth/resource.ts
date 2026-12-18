import { defineAuth } from '@aws-amplify/backend';

/**
 * Login for Blanket Run (Amazon Cognito).
 * People sign in with email. Two groups decide what they can do:
 *  - coordinator: adds collection points, bundles, shelters and needs
 *  - volunteer:   sees stock and (later) claims pickups
 */
export const auth = defineAuth({
  loginWith: {
    email: true,
  },
  groups: ['coordinator', 'volunteer'],
});
