export class RequestError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
export class SessionExpired extends Error {}
export async function api<T>(
  path: string,
  options: {
    method?: "PUT" | "DELETE";
    token?: string;
    body?: unknown;
    signal?: AbortSignal;
  } = {},
): Promise<T> {
  const { token, body, signal } = options;
  const response = await fetch("/api/" + path, {
    signal,
    method: options.method ?? (body ? "POST" : "GET"),
    headers: {
      ...(token ? { Authorization: "Bearer " + token } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: JSON.stringify(body),
  });
  if (token && response.status === 401) throw new SessionExpired();
  if (response.status === 204) return undefined as T;
  const data = await response.json().catch(() => null);
  if (!response.ok || data === null)
    throw new RequestError(
      response.status,
      typeof data?.detail === "string"
        ? data.detail
        : Array.isArray(data?.detail)
          ? data.detail
              .map((issue: { loc?: string[]; msg: string }) =>
                [issue.loc?.at(-1), issue.msg].filter(Boolean).join(": "),
              )
              .join(". ")
          : "Request failed. Please try again.",
    );
  return data;
}
export function expiry(token: string) {
  try {
    const { exp } = JSON.parse(
      atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")),
    );
    return Number.isFinite(exp) ? exp * 1000 : 0;
  } catch {
    return 0;
  }
}
