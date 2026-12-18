import { generateClient } from 'aws-amplify/data';
import type { Schema } from '../amplify/data/resource';

// One shared, typed client for talking to the database.
export const client = generateClient<Schema>();
export type { Schema };
