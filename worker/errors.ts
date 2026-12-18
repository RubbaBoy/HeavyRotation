import type { ContentfulStatusCode } from "hono/utils/http-status";

/** The error codes in API responses. The response body is `{ error: { code, message } }`. */
export type ApiErrorCode =
  | "not_connected"
  | "session_expired"
  | "invalid_key"
  | "not_pro"
  | "user_not_found"
  | "server_misconfigured"
  | "rate_limited"
  | "upstream_error";

export class ApiError extends Error {
  readonly code: ApiErrorCode;
  readonly status: ContentfulStatusCode;

  constructor(code: ApiErrorCode, status: ContentfulStatusCode, message: string) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

/** Returns the value of a Worker secret. Throws `server_misconfigured` if the value is missing. */
export function requireEnv<K extends keyof Env>(env: Env, name: K): NonNullable<Env[K]> {
  const value = env[name];
  if (!value) throw new ApiError("server_misconfigured", 500, `${String(name)} is not configured on the server.`);
  return value as NonNullable<Env[K]>;
}
