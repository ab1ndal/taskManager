"use client";

import { useState, useTransition } from "react";
import { Check, Pencil, ListPlus, Minus, Plus, Trash2, X } from "lucide-react";

import { ICON_SECONDARY, ICON_STROKE } from "@/components/icon";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { RowMenu } from "@/components/row-menu";
import { toast } from "@/components/toaster";
import { GENERIC_ERROR, type ActionResult } from "@/app/tasks/action-result";
import { discardLot, extendLot, finishItem, forgetItem } from "./actions";
import { addDays, categoryLabel, formatExpiry, shelfLifeDays } from "./categories";
import { saveTaps, tapNeeded, tapQuantity } from "./pending-taps";
import { isExpired } from "./sort";
import { PurchaseDialog } from "./purchase-dialog";
import { EditItemDialog } from "./edit-item-dialog";
import type { GroceryItem } from "./types";

/**
 * Shared by PantryRow and ShoppingRow: both wrap every action call the same way, so `call` lives
 * once here rather than being copy-pasted per row. It has to live inside a component because it
 * closes over `startTransition`.
 *
 * A rejected `work()` (dropped connection, mid-flight navigation, a server crash) used to be
 * unhandled — no toast, no state change, no log. The try/catch below gives it the same toast a
 * returned `{ ok: false }` gets, and still logs the real error for diagnosis.
 *
 * Taps still waiting to be saved go first. When they fail, `work` is dropped: it was chosen looking
 * at a row that is about to change back, and the failure has already been reported.
 *
 * `pending` therefore means "an action that may remove this row is running", never "a tap is being
 * saved", which is why it can disable the stepper without slowing it down.
 */
function useActionCall(itemId: string) {
  const [pending, startTransition] = useTransition();

  const call = (work: () => Promise<ActionResult>) =>
    startTransition(async () => {
      try {
        if (!(await saveTaps(itemId))) return;
        const result = await work();
        if (!result.ok) toast(result.error, "error");
      } catch (error) {
        console.error("grocery action call rejected", error);
        toast(GENERIC_ERROR, "error");
      }
    });

  return { pending, call };
}

type RowDialog = "edit" | "purchase" | "forget";

/**
 * Forget is the one grocery action with no way back: it deletes the row, its stock and the name
 * autocomplete would have offered. It sits in the same menu as the reversible "Remove from list",
 * one slot below it, which on a phone is a single mis-tap away — so it asks first.
 */
function ForgetConfirm({ item, onConfirm, onCancel }: { item: GroceryItem; onConfirm: () => void; onCancel: () => void }) {
  return (
    <ConfirmDialog
      open
      id={`forget-${item.id}`}
      title={<>Forget &quot;{item.name}&quot;?</>}
      body="This removes it from the pantry, the list and suggestions. It cannot be undone."
      confirmLabel="Forget"
      confirmAriaLabel={`Confirm forget "${item.name}"`}
      cancelAriaLabel="Cancel forget"
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}

const CATEGORY_TAG =
  "text-2xs font-medium px-2 py-0.5 rounded-full bg-(--color-surface-sunken) " +
  "text-(--color-text-secondary)";

/**
 * Grocery expiry deliberately avoids the danger/warning/success trio task-card.tsx uses for
 * deadlines: if a bag of spinach turns a row red, red stops meaning "this task is late". Expiry is
 * muted text, and the single loud state — expired — gets the amber surface only.
 */
function ExpiryLine({ item, today }: { item: GroceryItem; today: string }) {
  if (item.expiresOn === null) return null;

  const expired = isExpired(item.expiresOn, today);
  const label = `${item.expiryIsEstimate ? "~" : ""}${formatExpiry(item.expiresOn, today)}`;

  return (
    <span className="text-2xs text-(--color-text-muted)">
      {expired ? (
        <span className="font-medium px-2 py-0.5 rounded-full bg-(--color-warning-surface) text-(--color-warning-text)">
          expired
        </span>
      ) : (
        label
      )}
    </span>
  );
}

export function PantryRow({ item, today }: { item: GroceryItem; today: string }) {
  const { pending, call } = useActionCall(item.id);
  const [dialog, setDialog] = useState<RowDialog | null>(null);
  const { lotId } = item;
  const expired = isExpired(item.expiresOn, today);

  return (
    <li className="px-3 py-1 border-b border-(--color-border)">
      <div className="flex items-center gap-3 min-h-11">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-sm font-medium wrap-break-word text-(--color-text-primary)">
            {item.name}
          </span>
          <span className={CATEGORY_TAG}>{categoryLabel(item.category)}</span>
        </div>
        <div className="flex items-center gap-x-2 flex-wrap">
          <ExpiryLine item={item} today={today} />
          {item.quantity !== null && (
            <span className="flex items-center gap-1">
              <button
                type="button"
                aria-label={`One fewer ${item.name}`}
                disabled={pending}
                onClick={() => tapQuantity(item, -1)}
                className="inline-flex items-center justify-center size-11 rounded-full text-(--color-text-secondary)"
              >
                <Minus size={ICON_SECONDARY} strokeWidth={ICON_STROKE} />
              </button>
              <span className="text-sm tabular-nums w-5 text-center">{item.quantity}</span>
              <button
                type="button"
                aria-label={`One more ${item.name}`}
                disabled={pending}
                onClick={() => tapQuantity(item, 1)}
                className="inline-flex items-center justify-center size-11 rounded-full text-(--color-text-secondary)"
              >
                <Plus size={ICON_SECONDARY} strokeWidth={ICON_STROKE} />
              </button>
            </span>
          )}
          {/* Expired stock is resolved right on its row, so it never needs a second listing. */}
          {expired && lotId !== null && (
            <span className="flex items-center gap-1">
              <button
                type="button"
                disabled={pending}
                onClick={() => call(() => extendLot({
                  lotId,
                  expiresOn: addDays(today, shelfLifeDays(item.category) ?? 7),
                  expectedVersion: item.lotVersion,
                }))}
                className="inline-flex items-center min-h-11 px-2 text-xs text-(--color-accent-text)"
              >
                Still good
              </button>
              <button
                type="button"
                disabled={pending}
                onClick={() => call(() => discardLot({ lotId, keepOnList: true, expectedVersion: item.lotVersion }))}
                className="inline-flex items-center min-h-11 px-2 text-xs text-(--color-text-secondary)"
              >
                Gone
              </button>
            </span>
          )}
        </div>
      </div>

      {/* The low-stock gesture: one tap, no dialog. A dialog here is the step people skip. */}
      <button
        type="button"
        aria-pressed={item.needed}
        disabled={pending}
        onClick={() => tapNeeded(item, !item.needed)}
        className={`shrink-0 inline-flex items-center min-h-11 px-3 rounded-full text-xs font-medium ${
          item.needed
            ? "bg-(--color-accent) text-(--color-text-on-accent)"
            : "border border-(--color-border) text-(--color-text-secondary)"
        }`}
      >
        Need
      </button>

      <RowMenu
        label={`Actions for ${item.name}`}
        items={[
          { label: "Record purchase", onSelect: () => setDialog("purchase"), icon: <Plus size={ICON_SECONDARY} strokeWidth={ICON_STROKE} aria-hidden="true" /> },
          { label: "Edit item", onSelect: () => setDialog("edit"), icon: <Pencil size={ICON_SECONDARY} strokeWidth={ICON_STROKE} aria-hidden="true" /> },
          {
            label: "Finished — add to list",
            onSelect: () => call(() => finishItem({ itemId: item.id, keepOnList: true })),
            icon: <ListPlus size={ICON_SECONDARY} strokeWidth={ICON_STROKE} aria-hidden="true" />,
          },
          {
            label: "Finished — just remove",
            onSelect: () => call(() => finishItem({ itemId: item.id, keepOnList: false })),
            icon: <Check size={ICON_SECONDARY} strokeWidth={ICON_STROKE} aria-hidden="true" />,
          },
          {
            label: "Forget this item",
            onSelect: () => setDialog("forget"),
            icon: <Trash2 size={ICON_SECONDARY} strokeWidth={ICON_STROKE} aria-hidden="true" />,
            danger: true,
          },
        ]}
      />
      </div>
      {dialog === "forget" && (
        <ForgetConfirm
          item={item}
          onCancel={() => setDialog(null)}
          onConfirm={() => { setDialog(null); call(() => forgetItem({ itemId: item.id })); }}
        />
      )}
      {dialog === "purchase" && <PurchaseDialog item={item} onClose={() => setDialog(null)} />}
      {dialog === "edit" && <EditItemDialog item={item} onClose={() => setDialog(null)} />}
    </li>
  );
}

export function ShoppingRow({ item, onPurchase }: { item: GroceryItem; onPurchase: (item: GroceryItem) => void }) {
  const { pending, call } = useActionCall(item.id);
  const [dialog, setDialog] = useState<Exclude<RowDialog, "purchase"> | null>(null);

  return (
    <li className="border-b border-(--color-border)">
      <div className="flex items-center gap-3">
        {/* The whole row is the target, not just the circle: this is tapped one-handed in a shop. */}
        <button
          type="button"
          aria-label={`Bought ${item.name}`}
          disabled={pending}
          onClick={() => onPurchase(item)}
          className="flex-1 flex items-center gap-3 min-h-11 px-3 py-2 text-left"
        >
          <span className="shrink-0 inline-flex items-center justify-center size-6 rounded-full border border-(--color-control-idle)">
            {pending && <Check size={ICON_SECONDARY} strokeWidth={ICON_STROKE} />}
          </span>
          <span className="min-w-0">
            <span className="flex items-center gap-2 flex-wrap">
              <span className="text-sm font-medium wrap-break-word text-(--color-text-primary)">
                {item.name}
              </span>
            </span>
            {/* What the shopper actually wants at the shelf: how much is already at home. */}
            {item.inStock && item.quantity !== null && (
              <span className="block text-2xs text-(--color-text-muted)">
                have {item.quantity}
              </span>
            )}
          </span>
        </button>

        <RowMenu
          label={`Actions for ${item.name}`}
          items={[
            { label: "Edit item", onSelect: () => setDialog("edit"), icon: <Pencil size={ICON_SECONDARY} strokeWidth={ICON_STROKE} aria-hidden="true" /> },
            {
              label: "Remove from list",
              onSelect: () => tapNeeded(item, false),
              icon: <X size={ICON_SECONDARY} strokeWidth={ICON_STROKE} aria-hidden="true" />,
            },
            {
              label: "Forget this item",
              onSelect: () => setDialog("forget"),
              icon: <Trash2 size={ICON_SECONDARY} strokeWidth={ICON_STROKE} aria-hidden="true" />,
              danger: true,
            },
          ]}
        />
      </div>
      {dialog === "edit" && <EditItemDialog shopping item={item} onClose={() => setDialog(null)} />}
      {dialog === "forget" && (
        <ForgetConfirm
          item={item}
          onCancel={() => setDialog(null)}
          onConfirm={() => { setDialog(null); call(() => forgetItem({ itemId: item.id })); }}
        />
      )}
    </li>
  );
}
