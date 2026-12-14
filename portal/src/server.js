// Mark7 Portal entry point.
import http from 'node:http';
import { config } from './config.js';
import { createApp } from './app.js';
import { createChatwootClient } from './chatwoot.js';
import { createRazorpayClient } from './razorpay.js';
import { createMailer } from './mailer.js';
import { createMemoryStore } from './store/memory.js';

let sessionSecret = config.sessionSecret;
if (!sessionSecret && config.store === 'memory') {
  sessionSecret = 'dev-only-secret-'.padEnd(48, 'x');
  console.warn('[portal] PORTAL_SESSION_SECRET not set; using a dev-only secret (memory store).');
}
let store;
if (config.store === 'pg') {
  const { createPgStore } = await import('./store/pg.js');
  store = createPgStore(config.databaseUrl);
} else {
  console.warn('[portal] Using the in-memory store: data is lost on restart. Set DATABASE_URL for production.');
  store = createMemoryStore();
}
await store.init();

const handler = createApp({
  config: { ...config, sessionSecret },
  store,
  chatwoot: createChatwootClient({ baseUrl: config.chatwoot.url, token: config.chatwoot.platformToken }),
  rzp: createRazorpayClient({ keyId: config.razorpay.keyId, keySecret: config.razorpay.keySecret }),
  mailer: createMailer(config.smtp),
});
const server = http.createServer(handler);
server.headersTimeout = 20000;
server.requestTimeout = 30000;
server.listen(config.port, () => console.log(`[portal] Mark7 Portal listening on :${config.port} (${config.baseUrl}); billing ${config.razorpay.keyId ? 'on' : 'not configured'}; inbox provisioning ${config.chatwoot.platformToken ? 'on' : 'not configured'}`));
const stop = () => server.close(() => store.close().finally(() => process.exit(0)));
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
