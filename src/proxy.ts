import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

export async function proxy(request: NextRequest) {
  // These endpoints authenticate independently or must be public for push registration. The
  // manifest belongs here because browsers request it with credentials omitted: behind auth it
  // redirects to /login on every install, and the install silently falls back to defaults instead
  // of `display: standalone` and `start_url`.
  if (
    request.nextUrl.pathname === "/api/cron/reminders" ||
    request.nextUrl.pathname === "/sw.js" ||
    request.nextUrl.pathname === "/manifest.webmanifest"
  ) {
    return NextResponse.next();
  }

  // Forwarded so the root layout's Server Component render can tell /login apart from a protected
  // route without independently parsing the URL — it has no other way to read the request path.
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-pathname", request.nextUrl.pathname);

  let supabaseResponse = NextResponse.next({ request: { headers: requestHeaders } });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );
          // `requestHeaders` was copied before the refresh. Without this the render downstream gets
          // the old cookie and refreshes the already-rotated token a second time.
          requestHeaders.set("cookie", request.headers.get("cookie") ?? "");
          supabaseResponse = NextResponse.next({ request: { headers: requestHeaders } });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  // Page loads are verified locally against the project's signing key; see getUser in
  // lib/supabase/server.ts. Server actions ask the Auth server, so a revoked session is turned away
  // here. Let through, it would fail in requireUser, which clears the cookies, and the root layout
  // re-rendered in that same response would redirect to /login in an endless loop.
  const isServerAction = request.headers.has("next-action");
  const { signedIn, error } = isServerAction
    ? await supabase.auth.getUser().then(({ data, error }) => ({ signedIn: Boolean(data.user), error }))
    : await supabase.auth.getClaims().then(({ data, error }) => ({ signedIn: Boolean(data?.claims), error }));

  if (error) {
    console.error("proxy: reading the session failed", {
      isServerAction,
      pathname: request.nextUrl.pathname,
      error: error.message,
    });
  }

  const { pathname } = request.nextUrl;
  const isAuthRoute =
    pathname.startsWith("/login") || pathname.startsWith("/auth");

  if (!signedIn && !isAuthRoute) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }

  const isResetMode =
    request.nextUrl.searchParams.get("mode") === "reset";

  if (signedIn && pathname === "/login" && !isResetMode) {
    const url = request.nextUrl.clone();
    url.pathname = "/tasks";
    return NextResponse.redirect(url);
  }

  return supabaseResponse;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
