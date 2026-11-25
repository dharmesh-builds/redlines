import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "../../app/api/keep-alive/route";

const SECRET = "cron-secret-not-real";

function call(authorization?: string) {
  const headers: Record<string, string> = {};
  if (authorization) headers.authorization = authorization;
  return GET(new Request("http://localhost/api/keep-alive", { headers }));
}

// Supabase is reached through fetch; that is the only thing stubbed here.
function stubSupabase(status = 200) {
  const fetchMock = vi.fn(async () =>
    status === 200 ? Response.json([]) : Response.json({ message: "boom" }, { status }),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

beforeEach(() => {
  vi.stubEnv("CRON_SECRET", SECRET);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example-project.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "sb_publishable_not_real");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("GET /api/keep-alive", () => {
  it("runs one read against the documents table as the anonymous role", async () => {
    const fetchMock = stubSupabase();
    const res = await call(`Bearer ${SECRET}`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(String(url)).toContain("https://example-project.supabase.co/rest/v1/documents");
    expect(String(url)).toContain("limit=1");
    expect(new Headers(init.headers).get("apikey")).toBe("sb_publishable_not_real");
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

  it("reports a failed query instead of claiming success", async () => {
    stubSupabase(500);
    const res = await call(`Bearer ${SECRET}`);
    expect(res.status).toBe(502);
    expect((await res.json()).ok).toBe(false);
  });
});
