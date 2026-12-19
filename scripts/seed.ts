import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  AdminAddUserToGroupCommand,
  AdminCreateUserCommand,
  AdminGetUserCommand,
  AdminSetUserPasswordCommand,
  CognitoIdentityProviderClient,
} from '@aws-sdk/client-cognito-identity-provider';
import { Amplify } from 'aws-amplify';
import { fetchAuthSession, signIn, signOut } from 'aws-amplify/auth';

interface AmplifyOutputs {
  auth: {
    aws_region: string;
    user_pool_id: string;
    user_pool_client_id: string;
  };
  data: {
    url: string;
  };
}

const DEMO_PASSWORD = process.env.DEMO_PASSWORD ?? 'WinterRun#2026';

const DEMO_USERS = [
  { email: 'coordinator@blanketrun.test', group: 'coordinator' },
  { email: 'volunteer1@blanketrun.test', group: 'volunteer' },
  { email: 'volunteer2@blanketrun.test', group: 'volunteer' },
] as const;

function loadOutputs(): AmplifyOutputs {
  const path = resolve(process.cwd(), 'amplify_outputs.json');
  return JSON.parse(readFileSync(path, 'utf8')) as AmplifyOutputs;
}

async function ensureDemoUsers(outputs: AmplifyOutputs) {
  const cognito = new CognitoIdentityProviderClient({ region: outputs.auth.aws_region });
  const userPoolId = outputs.auth.user_pool_id;

  for (const u of DEMO_USERS) {
    let exists = false;
    try {
      await cognito.send(new AdminGetUserCommand({ UserPoolId: userPoolId, Username: u.email }));
      exists = true;
    } catch (err) {
      if ((err as { name?: string })?.name !== 'UserNotFoundException') {
        throw err;
      }
    }

    if (!exists) {
      await cognito.send(
        new AdminCreateUserCommand({
          UserPoolId: userPoolId,
          Username: u.email,
          UserAttributes: [
            { Name: 'email', Value: u.email },
            { Name: 'email_verified', Value: 'true' },
          ],
          MessageAction: 'SUPPRESS',
        }),
      );
      console.log(`Created user: ${u.email}`);
    }

    await cognito.send(
      new AdminSetUserPasswordCommand({
        UserPoolId: userPoolId,
        Username: u.email,
        Password: DEMO_PASSWORD,
        Permanent: true,
      }),
    );

    await cognito.send(
      new AdminAddUserToGroupCommand({
        UserPoolId: userPoolId,
        Username: u.email,
        GroupName: u.group,
      }),
    );
    console.log(`Confirmed ${u.email} in group "${u.group}"`);
  }
}

async function graphql<T>(
  url: string,
  token: string,
  query: string,
  variables: Record<string, unknown> = {},
): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: token,
    },
    body: JSON.stringify({ query, variables }),
  });
  const json = (await res.json()) as { data?: T; errors?: { message: string }[] };
  if (json.errors?.length) {
    throw new Error(json.errors.map((e) => e.message).join('; '));
  }
  return json.data as T;
}

const CREATE_POINT = /* GraphQL */ `
  mutation CreatePoint($input: CreateCollectionPointInput!) {
    createCollectionPoint(input: $input) {
      id
      name
      area
    }
  }
`;

const CREATE_BUNDLE = /* GraphQL */ `
  mutation CreateBundle($input: CreateBundleInput!) {
    createBundle(input: $input) {
      id
      itemType
      quantity
      status
    }
  }
`;

const CREATE_SHELTER = /* GraphQL */ `
  mutation CreateShelter($input: CreateShelterInput!) {
    createShelter(input: $input) {
      id
      name
      area
    }
  }
`;

const CREATE_NEED = /* GraphQL */ `
  mutation CreateNeed($input: CreateShelterNeedInput!) {
    createShelterNeed(input: $input) {
      id
      itemType
      quantityNeeded
    }
  }
`;

const LIST_POINTS = /* GraphQL */ `
  query ListPoints {
    listCollectionPoints {
      items {
        id
        name
      }
    }
  }
`;

async function main() {
  const outputs = loadOutputs();
  await ensureDemoUsers(outputs);

  Amplify.configure(outputs);
  try {
    await signOut();
  } catch {
    // ignore if not signed in
  }

  await signIn({ username: 'coordinator@blanketrun.test', password: DEMO_PASSWORD });
  const session = await fetchAuthSession();
  const token = session.tokens?.accessToken.toString();
  if (!token) throw new Error('Failed to obtain coordinator access token');

  const existing = await graphql<{ listCollectionPoints: { items: { id: string; name: string }[] } }>(
    outputs.data.url,
    token,
    LIST_POINTS,
  );

  if (existing.listCollectionPoints.items.length > 0 && !process.argv.includes('--force')) {
    console.log(
      `Found ${existing.listCollectionPoints.items.length} existing collection points. Skipping duplicate seed (pass --force to add anyway).`,
    );
    await signOut();
    return;
  }

  // Hyderabad collection points
  const pointsData = [
    { name: 'Ameerpet Community Hall', area: 'Ameerpet', latitude: 17.4375, longitude: 78.4483 },
    { name: 'Madhapur Tech Park Dropoff', area: 'Madhapur', latitude: 17.4483, longitude: 78.3915 },
    { name: 'Secunderabad Station Hub', area: 'Secunderabad', latitude: 17.4399, longitude: 78.4983 },
    { name: 'Koti College Relief Desk', area: 'Koti', latitude: 17.385, longitude: 78.4867 },
  ];

  const pointIds: Record<string, string> = {};
  for (const p of pointsData) {
    const res = await graphql<{ createCollectionPoint: { id: string; name: string } }>(
      outputs.data.url,
      token,
      CREATE_POINT,
      { input: p },
    );
    pointIds[p.area] = res.createCollectionPoint.id;
    console.log(`Seeded CollectionPoint: ${p.name}`);
  }

  // Shelters in Hyderabad
  const sheltersData = [
    { name: 'Night Shelter Begumpet', area: 'Begumpet', latitude: 17.4436, longitude: 78.4663 },
    { name: 'Nampally Railway Night Shelter', area: 'Nampally', latitude: 17.3924, longitude: 78.4683 },
    { name: 'Charminar Old City Shelter', area: 'Charminar', latitude: 17.3616, longitude: 78.4747 },
    { name: 'Kukatpally Labour Camp', area: 'Kukatpally', latitude: 17.4849, longitude: 78.4138 },
    { name: 'Jubilee Hills Rain Shelter', area: 'Jubilee Hills', latitude: 17.4319, longitude: 78.4071 },
  ];

  const shelterIds: Record<string, string> = {};
  for (const s of sheltersData) {
    const res = await graphql<{ createShelter: { id: string; name: string } }>(
      outputs.data.url,
      token,
      CREATE_SHELTER,
      { input: s },
    );
    shelterIds[s.area] = res.createShelter.id;
    console.log(`Seeded Shelter: ${s.name}`);
  }

  // Bundles
  const bundlesData = [
    { collectionPointId: pointIds['Ameerpet'], itemType: 'BLANKET', size: 'Single Wool', quantity: 25, status: 'AVAILABLE', version: 1 },
    { collectionPointId: pointIds['Ameerpet'], itemType: 'JACKET', size: 'Adult L', quantity: 15, status: 'AVAILABLE', version: 1 },
    { collectionPointId: pointIds['Ameerpet'], itemType: 'BLANKET', size: 'Heavy Quilt', quantity: 20, status: 'AVAILABLE', version: 1 },
    { collectionPointId: pointIds['Secunderabad'], itemType: 'BLANKET', size: 'Double Fleece', quantity: 30, status: 'AVAILABLE', version: 1 },
    { collectionPointId: pointIds['Secunderabad'], itemType: 'JACKET', size: 'Adult M', quantity: 16, status: 'AVAILABLE', version: 1 },
    { collectionPointId: pointIds['Koti'], itemType: 'BLANKET', size: 'Mixed Wool', quantity: 20, status: 'AVAILABLE', version: 1 },
    { collectionPointId: pointIds['Koti'], itemType: 'JACKET', size: 'Kids / Youth', quantity: 12, status: 'AVAILABLE', version: 1 },
    { collectionPointId: pointIds['Koti'], itemType: 'BLANKET', size: 'Thermal Fleece', quantity: 18, status: 'AVAILABLE', version: 1 },
    { collectionPointId: pointIds['Madhapur'], itemType: 'JACKET', size: 'Adult XL', quantity: 18, status: 'AVAILABLE', version: 1 },
    { collectionPointId: pointIds['Madhapur'], itemType: 'BLANKET', size: 'Double Wool', quantity: 22, status: 'AVAILABLE', version: 1 },
  ];

  for (const b of bundlesData) {
    await graphql(outputs.data.url, token, CREATE_BUNDLE, { input: b });
    console.log(`Seeded Bundle: ${b.quantity} x ${b.itemType}`);
  }

  // Shelter needs
  const needsData = [
    { shelterId: shelterIds['Begumpet'], itemType: 'BLANKET', quantityNeeded: 30, quantityFulfilled: 0 },
    { shelterId: shelterIds['Begumpet'], itemType: 'JACKET', quantityNeeded: 15, quantityFulfilled: 0 },
    { shelterId: shelterIds['Nampally'], itemType: 'BLANKET', quantityNeeded: 40, quantityFulfilled: 0 },
    { shelterId: shelterIds['Charminar'], itemType: 'BLANKET', quantityNeeded: 35, quantityFulfilled: 0 },
    { shelterId: shelterIds['Charminar'], itemType: 'JACKET', quantityNeeded: 20, quantityFulfilled: 0 },
    { shelterId: shelterIds['Kukatpally'], itemType: 'JACKET', quantityNeeded: 24, quantityFulfilled: 0 },
    { shelterId: shelterIds['Kukatpally'], itemType: 'BLANKET', quantityNeeded: 20, quantityFulfilled: 0 },
    { shelterId: shelterIds['Jubilee Hills'], itemType: 'BLANKET', quantityNeeded: 25, quantityFulfilled: 0 },
    { shelterId: shelterIds['Jubilee Hills'], itemType: 'JACKET', quantityNeeded: 18, quantityFulfilled: 0 },
  ];

  for (const n of needsData) {
    await graphql(outputs.data.url, token, CREATE_NEED, { input: n });
    console.log(`Seeded ShelterNeed: ${n.quantityNeeded} x ${n.itemType}`);
  }

  await signOut();
  console.log('\nSeed complete! Demo logins (password: ' + DEMO_PASSWORD + '):');
  for (const u of DEMO_USERS) {
    console.log(`  - ${u.email} (${u.group})`);
  }
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
