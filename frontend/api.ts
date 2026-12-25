import { native, mobileFetch } from "./platform";
import { useQuery, QueryClient } from "@tanstack/react-query";
export const client = new QueryClient({
  defaultOptions: {
    queries: { retry: false, refetchOnWindowFocus: true, staleTime: 5000 },
  },
});
let refresh: Promise<any> | null = null;
export async function api(
  path: string,
  body?: any,
  method = body ? "POST" : "GET",
  retry = true,
): Promise<any> {
  const file = body instanceof FormData;
  let r = native
    ? await mobileFetch(path, body, method)
    : await fetch("/api/v1/" + path, {
        method,
        headers: {
          "X-Pulse": "1",
          ...(file ? {} : { "Content-Type": "application/json" }),
        },
        body: file ? body : JSON.stringify(body),
      });
  if (
    r.status === 401 &&
    retry &&
    !["auth/login", "auth/refresh", "auth/register"].includes(path)
  ) {
    refresh ??= api("auth/refresh", {}).finally(() => (refresh = null));
    try {
      await refresh;
    } catch (e: any) {
      if (e.status !== 401 && e.status !== 403) throw e;
      if (native && !navigator.onLine) throw Error("Reconnect to continue.");
      client.clear();
      location.assign("/login");
      throw Error("Session expired");
    }
    return api(path, body, method, false);
  }
  const result = await r.json().catch(() => null);
  if (!r.ok)
    throw Object.assign(
      Error(result?.detail || "Service unavailable. Please try again."),
      { status: r.status },
    );
  if (native && path === "config")
    return { ...result, google: false, guest: false, previewLogin: false };
  return result;
}
export function useData(key: string, enabled = true) {
  return useQuery({ queryKey: [key], queryFn: () => api(key), enabled });
}
export function notify(message: string) {
  window.dispatchEvent(new CustomEvent("notice", { detail: message }));
}
export async function run(action: () => Promise<any>, message = "") {
  try {
    await action();
    await client.invalidateQueries();
    if (message) notify(message);
  } catch (e: any) {
    notify(e.message);
  }
}
export const form = (e: any) => {
  e.preventDefault();
  return Object.fromEntries(new FormData(e.currentTarget)) as Record<
    string,
    string
  >;
};
