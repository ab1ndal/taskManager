import { z } from "zod";

import { adjustQuantity, setNeeded } from "@/app/groceries/actions";
import { adjustQuantitySchema, setNeededSchema } from "@/app/groceries/schemas";
import { GENERIC_ERROR } from "@/app/tasks/action-result";

const tapsSchema = z.object({
  itemId: adjustQuantitySchema.shape.itemId,
  taps: z
    .array(z.union([adjustQuantitySchema.pick({ delta: true }), setNeededSchema.pick({ needed: true })]))
    .min(1)
    .max(100),
});

/**
 * Saves a burst of grocery taps (see pending-taps.ts).
 *
 * A route rather than a server action because the row shows a tap as done before it is saved, so
 * the save has to survive a reload or a closed tab. Browsers cancel a server action's request on
 * unload, and Next offers no way to send one with `keepalive`. The session and membership checks
 * are the actions' own; nothing is written here directly.
 */
export async function POST(request: Request) {
  const input = tapsSchema.safeParse(await request.json().catch(() => null));
  if (!input.success) return Response.json({ ok: false, error: GENERIC_ERROR }, { status: 400 });

  const { itemId, taps } = input.data;
  for (const tap of taps) {
    const result = "delta" in tap
      ? await adjustQuantity({ itemId, delta: tap.delta })
      : await setNeeded({ itemId, needed: tap.needed });
    if (!result.ok) return Response.json({ ok: false, error: result.error });
  }
  return Response.json({ ok: true });
}
