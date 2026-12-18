import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Amplify } from 'aws-amplify';
import { fetchAuthSession, signIn, signOut } from 'aws-amplify/auth';

interface AmplifyOutputs {
  data: {
    url: string;
  };
}

const DEMO_PASSWORD = process.env.DEMO_PASSWORD ?? 'WinterRun#2026';

function loadOutputs(): AmplifyOutputs {
  const path = resolve(process.cwd(), 'amplify_outputs.json');
  return JSON.parse(readFileSync(path, 'utf8')) as AmplifyOutputs;
}

async function getToken(email: string): Promise<string> {
  try {
    await signOut();
  } catch {
    // ignore
  }
  await signIn({ username: email, password: DEMO_PASSWORD });
  const session = await fetchAuthSession();
  const token = session.tokens?.accessToken.toString();
  await signOut();
  if (!token) throw new Error(`Failed to sign in as ${email}`);
  return token;
}

async function gql<T>(
  url: string,
  token: string,
  query: string,
  variables: Record<string, unknown> = {},
): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: token },
    body: JSON.stringify({ query, variables }),
  });
  const json = (await res.json()) as { data?: T; errors?: { message: string }[] };
  if (json.errors?.length) {
    throw new Error(json.errors.map((e) => e.message).join('; '));
  }
  return json.data as T;
}

const LIST_AVAILABLE = /* GraphQL */ `
  query ListAvailable {
    listBundles(filter: { status: { eq: AVAILABLE } }) {
      items {
        id
        itemType
        quantity
        status
      }
    }
    listShelters {
      items {
        id
        name
      }
    }
  }
`;

const CLAIM_MUTATION = /* GraphQL */ `
  mutation ClaimBundle($bundleId: ID!, $shelterId: ID!) {
    claimBundle(bundleId: $bundleId, shelterId: $shelterId) {
      ok
      code
      message
      bundleId
      deliveryId
      actorId
    }
  }
`;

interface ClaimResponse {
  claimBundle: {
    ok: boolean;
    code: string;
    message: string;
    bundleId?: string;
    deliveryId?: string;
    actorId?: string;
  };
}

async function main() {
  const outputs = loadOutputs();
  Amplify.configure(outputs);

  console.log('Signing in as two separate volunteers...');
  const [token1, token2] = [
    await getToken('volunteer1@blanketrun.test'),
    await getToken('volunteer2@blanketrun.test'),
  ];

  const data = await gql<{
    listBundles: { items: { id: string; itemType: string; quantity: number }[] };
    listShelters: { items: { id: string; name: string }[] };
  }>(outputs.data.url, token1, LIST_AVAILABLE);

  const bundle = data.listBundles.items[0];
  const shelter = data.listShelters.items[0];

  if (!bundle || !shelter) {
    throw new Error('No AVAILABLE bundle or Shelter found. Run `npm run seed` first.');
  }

  console.log(
    `\nTarget bundle: ${bundle.id} (${bundle.quantity} x ${bundle.itemType}) -> Shelter: ${shelter.name}`,
  );
  console.log('Firing TWO concurrent claimBundle calls via Promise.all()...\n');

  const [res1, res2] = await Promise.all([
    gql<ClaimResponse>(outputs.data.url, token1, CLAIM_MUTATION, {
      bundleId: bundle.id,
      shelterId: shelter.id,
    }),
    gql<ClaimResponse>(outputs.data.url, token2, CLAIM_MUTATION, {
      bundleId: bundle.id,
      shelterId: shelter.id,
    }),
  ]);

  console.log('Volunteer 1 result:', res1.claimBundle);
  console.log('Volunteer 2 result:', res2.claimBundle);

  const successes = [res1.claimBundle, res2.claimBundle].filter((r) => r.ok);
  const rejections = [res1.claimBundle, res2.claimBundle].filter((r) => !r.ok);

  console.log('\n--- SUMMARY ---');
  console.log(`Succeeded: ${successes.length}`);
  console.log(`Rejected:  ${rejections.length}`);

  if (successes.length !== 1 || rejections.length !== 1) {
    throw new Error(
      `Expected exactly 1 success and 1 rejection, got ${successes.length} successes and ${rejections.length} rejections.`,
    );
  }

  console.log('PASS: DynamoDB conditional write allowed exactly 1 volunteer to claim the bundle!');
}

main().catch((err) => {
  console.error('Double-claim test failed:', err);
  process.exit(1);
});
