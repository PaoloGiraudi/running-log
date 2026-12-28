// The Cloudflare adapter (SvelteKit 3) exposes Worker bindings through the
// `cloudflare:workers` module, in dev (via wrangler's platform proxy) and in
// production. Only the keys this app reads are typed; everything else stays
// unknown rather than pulling in @cloudflare/workers-types.
declare module "cloudflare:workers" {
  export const env: {
    DB?: import("./lib/server/d1.js").D1Database;
    ACCESS_TEAM_DOMAIN?: string;
    ACCESS_AUD?: string;
    MOCK_DATA?: string;
    DEFAULT_SHOE_TARGET_KM?: string;
    [key: string]: unknown;
  };
}
