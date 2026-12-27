import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { cache } from "react";

export async function createClient() {
  const cookieStore = await cookies();

  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            );
          } catch {
            // Called from a Server Component — safe to ignore
          }
        },
      },
    }
  );
}

/** The parts of the signed-in user a render needs, all of which the access token carries. */
export type SessionUser = {
  id: string;
  email?: string;
  user_metadata: { name?: string };
};

/**
 * Who is signed in, for rendering. Verifies the access token's signature locally against the
 * project's public key (`getClaims`) instead of asking the Auth server, so it costs no round trip.
 *
 * The trade is that a session revoked elsewhere still renders until its token expires. Writes do
 * not accept that: `requireUser` in `lib/auth.ts` asks the Auth server every time.
 *
 * `cache()` memoizes this per request-render, so the layout and the page it wraps always agree on
 * whether there is a session.
 */
export const getUser = cache(async () => {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  const claims = data?.claims;
  const user: SessionUser | null = claims
    ? { id: claims.sub, email: claims.email, user_metadata: claims.user_metadata ?? {} }
    : null;
  return { data: { user }, error };
});
