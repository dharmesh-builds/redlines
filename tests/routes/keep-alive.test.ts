import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "../../app/api/keep-alive/route";

const SECRET = "cron-secret-not-real";
const BASE = "https://example-project.supabase.co";

function call(authorization?: string) {
  const headers: Record<string, string> = {};
  if (authorization) headers.authorization = authorization;
  return GET(new Request("http://localhost/api/keep-alive", { headers }));
}

type Route = { status: number; body: unknown };

// Supabase is reached through fetch; that is the only thing stubbed here.
// `rpc` answers POST /rest/v1/rpc/keep_alive, `read` answers GET /rest/v1/documents.
function stubSupabase(routes: { rpc?: Route; read?: Route } = {}) {
  const rpc = routes.rpc ?? { status: 200, body: "2026-12-12T09:17:03.123+00:00" };
  const read = routes.read ?? { status: 200, body: [] };
  const fetchMock = vi.fn(async (input: string | URL | Request, _init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    const route = url.includes("/rest/v1/rpc/keep_alive") ? rpc : read;
    return Response.json(route.body, { status: route.status });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function urls(fetchMock: ReturnType<typeof stubSupabase>) {
  return fetchMock.mock.calls.map(([input]) => String(input instanceof Request ? input.url : input));
}

beforeEach(() => {
  vi.stubEnv("CRON_SECRET", SECRET);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", BASE);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "sb_publishable_not_real");
  vi.spyOn(console, "log").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("GET /api/keep-alive", () => {
  it("writes the heartbeat through keep_alive() with the anon key", async () => {
    const fetchMock = stubSupabase();
    const res = await call(`Bearer ${SECRET}`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, mode: "write", pingedAt: "2026-12-12T09:17:03.123+00:00" });
    expect(urls(fetchMock)).toEqual([`${BASE}/rest/v1/rpc/keep_alive`]);
    const init = fetchMock.mock.calls[0][1] as RequestInit;
    expect(init.method).toBe("POST");
    expect(new Headers(init.headers).get("apikey")).toBe("sb_publishable_not_real");
  });

  it("falls back to a read of documents when the migration isn't applied yet", async () => {
    const fetchMock = stubSupabase({
      rpc: { status: 404, body: { code: "PGRST202", message: "Could not find the function public.keep_alive" } },
    });
    const res = await call(`Bearer ${SECRET}`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, mode: "read" });
    const [, readUrl] = urls(fetchMock);
    expect(readUrl).toContain(`${BASE}/rest/v1/documents`);
    expect(readUrl).toContain("limit=1");
  });

  it("accepts a CRON_SECRET saved with stray whitespace", async () => {
    vi.stubEnv("CRON_SECRET", `${SECRET}\n`);
    stubSupabase();
    expect((await call(`Bearer ${SECRET}`)).status).toBe(200);
  });

  it("refuses a call without the cron secret and does not touch Supabase", async () => {
    const fetchMock = stubSupabase();
    expect((await call()).status).toBe(401);
    expect((await call("Bearer wrong")).status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses every call when CRON_SECRET is not set", async () => {
    vi.stubEnv("CRON_SECRET", "");
    const fetchMock = stubSupabase();
    expect((await call("Bearer ")).status).toBe(503);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reports a failed heartbeat instead of claiming success", async () => {
    const fetchMock = stubSupabase({ rpc: { status: 500, body: { code: "XX000", message: "boom" } } });
    const res = await call(`Bearer ${SECRET}`);
    expect(res.status).toBe(502);
    expect(await res.json()).toMatchObject({ ok: false, code: "XX000" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("reports a failed fallback read instead of claiming success", async () => {
    stubSupabase({
      rpc: { status: 404, body: { code: "PGRST202", message: "missing" } },
      read: { status: 500, body: { code: "XX000", message: "boom" } },
    });
    const res = await call(`Bearer ${SECRET}`);
    expect(res.status).toBe(502);
    expect((await res.json()).ok).toBe(false);
  });

  it("logs one line per call and never logs the secret", async () => {
    stubSupabase();
    await call(`Bearer ${SECRET}`);
    const lines = vi.mocked(console.log).mock.calls.map((args) => String(args[0]));
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0])).toMatchObject({ route: "keep-alive", status: 200, mode: "write" });
    expect(lines[0]).not.toContain(SECRET);
  });
});
