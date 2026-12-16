import 'dotenv/config';
import { createKippsClient } from '../src/services/kippsClient.js';

async function detectWorkingAuth() {
  const apiKey = process.env.KIPPS_API_KEY;
  if (!apiKey) {
    return createKippsClient();
  }

  const prefixes = [
    process.env.KIPPS_AUTH_PREFIX || 'Bearer',
    'Raw',
    'Api-Key',
    'Token',
  ];
  const uniquePrefixes = [...new Set(prefixes)];

  for (const prefix of uniquePrefixes) {
    const client = createKippsClient({ authPrefix: prefix });
    const res = await client.request('/api/v1/contacts/custom-fields/');
    if (res.ok) {
      console.log(`✅ Authenticated with KIPPS_AUTH_PREFIX=${prefix}`);
      return client;
    }
  }

  // Also test X-API-Key directly in case Developers key uses a separate header
  const baseUrl = (process.env.KIPPS_BASE_URL || 'https://backend.kipps.ai').replace(/\/$/, '');
  const xApiKeyRes = await fetch(`${baseUrl}/api/v1/contacts/custom-fields/`, {
    headers: { 'X-API-Key': apiKey, 'Content-Type': 'application/json' },
  });
  if (xApiKeyRes.ok) {
    console.log('✅ Authenticated with X-API-Key header!');
  }

  return createKippsClient();
}

async function main() {
  const kipps = await detectWorkingAuth();

  if (!kipps.isConfigured()) {
    console.error('Please set KIPPS_API_KEY (or KIPPS_USERNAME & KIPPS_PASSWORD) in .env first.');
    process.exit(1);
  }

  console.log('Checking Kipps contacts/custom-fields access...');
  const check = await kipps.request('/api/v1/contacts/custom-fields/');
  if (!check.ok) {
    console.error('❌ Auth failed:', JSON.stringify(check, null, 2));
    console.error(
      '\nTip: Check the Developers page in Kipps for the exact header format, OR set KIPPS_USERNAME and KIPPS_PASSWORD (leaving KIPPS_API_KEY blank) in .env to use /api/login/ JWT auth.'
    );
    process.exit(1);
  }

  console.log('Ensuring SupportFlow AI custom fields and tags in Kipps CMS...');
  const result = await kipps.ensureCmsSchema();
  console.log(JSON.stringify(result, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
