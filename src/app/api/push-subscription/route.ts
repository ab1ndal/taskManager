import { subscribeToPush } from "@/app/settings/notification-actions";

/**
 * The same write as the `subscribeToPush` Server Action, reachable by `fetch`. `PushUpkeep` runs
 * each time the app comes to the foreground, and Next runs Server Actions one at a time, so sending
 * it as an action made the user's first tap wait for it.
 */
export async function POST(request: Request) {
  const result = await subscribeToPush(await request.json().catch(() => null));
  return Response.json(result, { status: result.error ? 400 : 200 });
}
