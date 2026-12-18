// Minimal structural types for the Cloudflare D1 binding.
//
// The app only uses prepare/bind/all/first/run, so these narrow interfaces
// avoid pulling in the whole @cloudflare/workers-types package while still
// type-checking the queries. The real `D1Database` binding satisfies them.

export interface D1Result<T> {
  results: T[];
  success: boolean;
  meta: { changes?: number; [key: string]: unknown };
}

export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  first<T = unknown>(): Promise<T | null>;
  run(): Promise<D1Result<never>>;
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch<T = Record<string, unknown>>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]>;
}
