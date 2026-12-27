/**
 * @jest-environment node
 *
 * The manifest must stay reachable without a session. Browsers fetch `/manifest.webmanifest` with
 * credentials omitted, so the Supabase cookie is never sent and an authenticated-only manifest
 * redirects to /login on every install — silently dropping `display: standalone`, `start_url` and
 * the icon list.
 */
import { NextRequest } from "next/server";

const getClaims = jest.fn();
const getUser = jest.fn();
let cookieAdapter: { setAll: (cookies: { name: string; value: string; options: object }[]) => void };

jest.mock("@supabase/ssr", () => ({
  createServerClient: (_url: string, _key: string, options: { cookies: typeof cookieAdapter }) => {
    cookieAdapter = options.cookies;
    return { auth: { getClaims, getUser } };
  },
}));

import { proxy } from "./proxy";

function request(path: string) {
  return new NextRequest(new URL(`https://hearth.test${path}`));
}

beforeEach(() => {
  jest.clearAllMocks();
  getClaims.mockResolvedValue({ data: null, error: null });
});

describe("proxy", () => {
  it("serves the manifest to a signed-out request", async () => {
    const response = await proxy(request("/manifest.webmanifest"));

    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
  });

  it("still redirects a signed-out request for an app route", async () => {
    const response = await proxy(request("/tasks"));

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("https://hearth.test/login");
  });

  it("serves the service worker to a signed-out request", async () => {
    const response = await proxy(request("/sw.js"));

    expect(response.status).toBe(200);
  });

  it("sends a signed-in visitor away from /login", async () => {
    getClaims.mockResolvedValue({ data: { claims: { sub: "u1" } }, error: null });

    const response = await proxy(request("/login"));

    expect(response.headers.get("location")).toBe("https://hearth.test/tasks");
  });

  it("does not call the Auth server for a page load", async () => {
    getClaims.mockResolvedValue({ data: { claims: { sub: "u1" } }, error: null });

    const response = await proxy(request("/tasks"));

    expect(response.status).toBe(200);
    expect(getUser).not.toHaveBeenCalled();
  });

  // The token still verifies locally for up to an hour after the session is revoked.
  it("turns away a server action whose session was revoked", async () => {
    jest.spyOn(console, "error").mockImplementationOnce(() => {});
    getClaims.mockResolvedValue({ data: { claims: { sub: "u1" } }, error: null });
    getUser.mockResolvedValue({ data: { user: null }, error: new Error("session_not_found") });

    const response = await proxy(
      new NextRequest("https://hearth.test/tasks", {
        method: "POST",
        headers: { "next-action": "abc" },
      })
    );

    expect(response.headers.get("location")).toBe("https://hearth.test/login");
  });

  it("lets a server action with a live session through", async () => {
    getUser.mockResolvedValue({ data: { user: { id: "u1" } }, error: null });

    const response = await proxy(
      new NextRequest("https://hearth.test/tasks", {
        method: "POST",
        headers: { "next-action": "abc" },
      })
    );

    expect(response.status).toBe(200);
  });

  // A stale cookie downstream makes the render refresh a token that has already been rotated.
  it("forwards the refreshed session cookie to the render", async () => {
    getClaims.mockImplementation(async () => {
      cookieAdapter.setAll([{ name: "sb-auth", value: "fresh", options: {} }]);
      return { data: { claims: { sub: "u1" } }, error: null };
    });

    const response = await proxy(
      new NextRequest("https://hearth.test/tasks", { headers: { cookie: "sb-auth=stale" } })
    );

    expect(response.headers.get("x-middleware-request-cookie")).toBe("sb-auth=fresh");
  });
});
