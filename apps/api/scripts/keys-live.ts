/**
 * Keys per project against the real services (079): Pono's own adapters make a key, the key is
 * used, a wider use is refused, the key is revoked, and its use after is refused. Prints statuses
 * only, never a key. Run from apps/api with the keys, NEON_ORG_ID, NEON_PROJECT and RESEND_DOMAIN in the environment.
 */
import { cloudflareKeys } from '../src/infrastructure/providers/cloudflare.js';
import { neonKeys } from '../src/infrastructure/providers/neon.js';
import { resendMail } from '../src/infrastructure/providers/resend.js';

const env = process.env;
const status = async (url: string, token: string, init: RequestInit = {}) =>
  (
    await fetch(url, {
      ...init,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    })
  ).status;
const say = (line: string) => console.log(line);

async function resend() {
  const minter = resendMail(fetch);
  const made = await minter.mint(env.RESEND_API_KEY!, { name: 'keys-live', databaseRef: null });
  say('resend mint: ok');
  say(
    `resend use (send to the test sink): ${await status(
      'https://api.resend.com/emails',
      made.secret,
      {
        method: 'POST',
        body: JSON.stringify({
          from: `Pono <keys@${env.RESEND_DOMAIN}>`,
          to: 'delivered@resend.dev',
          subject: 'Pono 079',
          text: 'Key per project.',
        }),
      },
    )}`,
  );
  say(
    `resend wider use (list domains): ${await status('https://api.resend.com/domains', made.secret)}`,
  );
  await minter.revoke(env.RESEND_API_KEY!, made.externalId);
  say('resend revoke: ok');
  await new Promise((r) => setTimeout(r, 2000));
  say(`resend use after revoke: ${await status('https://api.resend.com/domains', made.secret)}`);
}

async function neon() {
  const token = env.NEON_PERSONAL_API_KEY!;
  const list = (await (
    await fetch(`https://console.neon.tech/api/v2/projects?org_id=${env.NEON_ORG_ID}`, {
      headers: { authorization: `Bearer ${token}` },
    })
  ).json()) as { projects: { id: string; name: string }[] };
  const mine = list.projects.find((p) => p.name === env.NEON_PROJECT)!;
  const other = list.projects.find((p) => p.name !== env.NEON_PROJECT)!;
  const minter = neonKeys(fetch);
  const made = await minter.mint(token, { name: 'keys-live', databaseRef: mine.id });
  say('neon mint: ok');
  const api = 'https://console.neon.tech/api/v2/projects/';
  say(`neon use (its project): ${await status(api + mine.id, made.secret)}`);
  say(`neon wider use (another project): ${await status(api + other.id, made.secret)}`);
  await minter.revoke(token, made.externalId);
  say('neon revoke: ok');
  say(`neon use after revoke: ${await status(api + mine.id, made.secret)}`);
}

async function cloudflare() {
  const acct = env.CLOUDFLARE_ACCOUNT_ID!;
  const credential = JSON.stringify({ token: env.CLOUDFLARE_API_TOKEN, accountId: acct });
  const minter = cloudflareKeys(fetch);
  const made = await minter.mint(credential, { name: 'keys-live', databaseRef: null });
  say('cloudflare mint: ok');
  const api = `https://api.cloudflare.com/client/v4/accounts/${acct}`;
  say(`cloudflare use (verify): ${await status(`${api}/tokens/verify`, made.secret)}`);
  say(`cloudflare use (Pages projects): ${await status(`${api}/pages/projects`, made.secret)}`);
  say(`cloudflare wider use (list tokens): ${await status(`${api}/tokens`, made.secret)}`);
  await minter.revoke(credential, made.externalId);
  say('cloudflare revoke: ok');
  say(`cloudflare use after revoke: ${await status(`${api}/tokens/verify`, made.secret)}`);
}

for (const run of [resend, neon, cloudflare])
  await run().catch((e: Error) => say(`${run.name} failed: ${e.message}`));
