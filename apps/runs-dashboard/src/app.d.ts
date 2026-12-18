import type { D1Database } from "#lib/server/d1.js";
import type { Identity } from "#lib/server/access.js";
import type { Settings } from "#lib/server/settings.js";

// See https://svelte.dev/docs/kit/types#app.d.ts
declare global {
  namespace App {
    interface Locals {
      /** Cloudflare D1 binding, resolved once in hooks.server.ts. */
      db: D1Database;
      /** Identity from the verified Cloudflare Access JWT. */
      user: Identity;
      /** Per-account display preferences, created on first request. */
      settings: Settings;
    }
  }
}

export {};
