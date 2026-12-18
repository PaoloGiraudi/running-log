import { dev } from "$app/env";
import { env } from "cloudflare:workers";

/**
 * Deterministic fixture mode for pure UI work: `MOCK_DATA=1` in .env while
 * running `vp dev`. Never active in a deployed Worker, and writes are refused
 * in this mode because the fixtures are not backed by D1.
 */
export function isMockMode(): boolean {
  return dev && env.MOCK_DATA === "1";
}
