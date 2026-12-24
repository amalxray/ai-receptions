import { ExternalAccountClient } from 'google-auth-library';
import { getVercelOidcToken } from '@vercel/oidc';

const GCP_PROJECT_ID = 'ai-receptions-512806';
const GCP_PROJECT_NUMBER = '978109978083';
const WORKLOAD_POOL_ID = 'dentairec-vercel';
const WORKLOAD_PROVIDER_ID = 'dentairec-production';
const GA4_READ_ONLY_SCOPE = 'https://www.googleapis.com/auth/analytics.readonly';

function googleProviderResourceName(): string {
  return `//iam.googleapis.com/projects/${GCP_PROJECT_NUMBER}/locations/global/workloadIdentityPools/${WORKLOAD_POOL_ID}/providers/${WORKLOAD_PROVIDER_ID}`;
}

function getVercelOidcAudience(): string {
  return (
    process.env.GCP_AUDIENCE?.trim()
    || `https://iam.googleapis.com/projects/${GCP_PROJECT_NUMBER}/locations/global/workloadIdentityPools/${WORKLOAD_POOL_ID}/providers/${WORKLOAD_PROVIDER_ID}`
  );
}

export function getGoogleServiceAccountEmail(): string {
  const email = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL?.trim();
  if (!email) {
    throw new Error('GOOGLE_SERVICE_ACCOUNT_EMAIL is not configured');
  }
  return email;
}

export async function getGoogleExternalAccountClient() {
  const serviceAccountEmail = getGoogleServiceAccountEmail();

  const client = ExternalAccountClient.fromJSON({
    type: 'external_account',
    audience: googleProviderResourceName(),
    subject_token_type: 'urn:ietf:params:oauth:token-type:jwt',
    token_url: 'https://sts.googleapis.com/v1/token',
    scopes: [GA4_READ_ONLY_SCOPE],
    service_account_impersonation_url:
      `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${serviceAccountEmail}:generateAccessToken`,
    subject_token_supplier: {
      getSubjectToken: async () => getVercelOidcToken({ audience: getVercelOidcAudience() }),
    },
  });

  if (!client) {
    throw new Error('Unable to create Google external account client');
  }
  return client;
}

export function getGoogleProjectId(): string {
  return GCP_PROJECT_ID;
}
