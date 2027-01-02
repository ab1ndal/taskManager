"use client";

import { useState, useTransition } from "react";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { Dialog } from "@/components/dialog";
import { toast } from "@/components/toaster";
import { deleteEntry, updateEntry } from "./actions";
import { formatCents, parseAmount } from "./amount";
import { INCOME_SOURCES, MONEY_CATEGORIES, type Claim, type IncomeSource, type MoneyCategory } from "./categories";
import type { EntryInput } from "./entry-schema";
import { shortDay } from "./months";
import type { Card, Entry, Member } from "./types";
import { dialogBox, field, label, primaryButton, quietButton } from "./ui";

const LOST = "No connection. Nothing was changed. Try again.";

export function EditDialog({
  workspaceId, entry, cards, members, onClose,
}: {
  workspaceId: string;
  entry: Entry;
  cards: readonly Card[];
  members: readonly Member[];
  onClose: () => void;
}) {
  const expense = entry.kind === "expense" ? entry : null;
  const [date, setDate] = useState(entry.date);
  const [amount, setAmount] = useState((entry.amountCents / 100).toFixed(2));
  const [description, setDescription] = useState(entry.description);
  const [memberId, setMemberId] = useState(entry.memberId ?? "");
  const [category, setCategory] = useState<MoneyCategory>(expense?.category ?? "other");
  const [incomeSource, setIncomeSource] = useState<IncomeSource>(entry.kind === "income" ? entry.incomeSource : "other");
  const [claim, setClaim] = useState<Claim | null>(entry.claim);
  const [cardId, setCardId] = useState(expense?.cardId ?? "");
  const [isUnplanned, setIsUnplanned] = useState(expense?.isUnplanned ?? false);
  const [isMajor, setIsMajor] = useState(expense?.isMajor ?? false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const canClaim = expense !== null || incomeSource === "reimbursement";
  const enteredBy = members.find((m) => m.id === entry.enteredById)?.name;

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const amountCents = parseAmount(amount);
    if (amountCents === null) return setError("That amount does not work out. Check it.");
    const common = { date, amountCents, description, memberId: memberId || null, claim: canClaim ? claim : null };
    const next: EntryInput = expense
      ? { ...common, kind: "expense", category, cardId: cardId || null, isUnplanned, isMajor }
      : { ...common, kind: "income", incomeSource };
    startTransition(async () => {
      const result = await updateEntry({ workspaceId, entryId: entry.id, entry: next }).catch(() => ({ ok: false as const, error: LOST }));
      if (!result.ok) return setError(result.error.replace(/^Invalid input: /, ""));
      toast("Saved");
      onClose();
    });
  };

  const handleDelete = () => {
    setConfirming(false);
    startTransition(async () => {
      const result = await deleteEntry({ workspaceId, entryId: entry.id }).catch(() => ({ ok: false as const, error: LOST }));
      if (!result.ok) return setError(result.error);
      toast(`Deleted “${entry.description}”`);
      onClose();
    });
  };

  return (
    <Dialog open onClose={onClose} dismissible={!isPending} ariaLabelledBy="money-edit-title" className={dialogBox}>
      <form onSubmit={handleSave} className="flex flex-col gap-3">
        <h2 id="money-edit-title" className="text-base font-semibold">{expense ? "Edit expense" : "Edit money in"}</h2>
        <label className={label}>What was it
          <input className={field} value={description} onChange={(e) => setDescription(e.target.value)} required maxLength={200} />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className={label}>Amount
            <input className={field} value={amount} onChange={(e) => setAmount(e.target.value)} required autoComplete="off" />
          </label>
          <label className={label}>Date
            <input type="date" className={field} value={date} onChange={(e) => setDate(e.target.value)} required />
          </label>
          {expense ? (
            <label className={label}>Category
              <select className={field} value={category} onChange={(e) => setCategory(e.target.value as MoneyCategory)}>
                {MONEY_CATEGORIES.map((c) => <option key={c.slug} value={c.slug}>{c.label}</option>)}
              </select>
            </label>
          ) : (
            <label className={label}>Source
              <select className={field} value={incomeSource} onChange={(e) => setIncomeSource(e.target.value as IncomeSource)}>
                {INCOME_SOURCES.map((s) => <option key={s.slug} value={s.slug}>{s.label}</option>)}
              </select>
            </label>
          )}
          {!expense && (
            <label className={label}>Received by
              <select className={field} value={memberId} onChange={(e) => setMemberId(e.target.value)}>
                <option value="">Not set</option>
                {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            </label>
          )}
          {expense && (
            <label className={label}>Card
              <select className={field} value={cardId} onChange={(e) => setCardId(e.target.value)}>
                <option value="">No card</option>
                {cards.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                {expense.cardId && !cards.some((c) => c.id === expense.cardId) && <option value={expense.cardId}>Old card</option>}
              </select>
            </label>
          )}
          {canClaim && (
            <label className={label}>{expense ? "Claim it back from" : "Repays"}
              <select className={field} value={claim ?? ""} onChange={(e) => setClaim((e.target.value || null) as Claim | null)}>
                <option value="">{expense ? "Nobody" : "Something else"}</option>
                <option value="office">Office</option>
                <option value="medical">Medical</option>
              </select>
            </label>
          )}
        </div>
        {expense && (
          <div className="flex flex-wrap gap-x-5">
            <label className="inline-flex min-h-11 items-center gap-2 text-sm">
              <input type="checkbox" className="size-5 accent-(--color-accent)" checked={isUnplanned} onChange={(e) => setIsUnplanned(e.target.checked)} /> Unplanned
            </label>
            <label className="inline-flex min-h-11 items-center gap-2 text-sm">
              <input type="checkbox" className="size-5 accent-(--color-accent)" checked={isMajor} onChange={(e) => setIsMajor(e.target.checked)} /> From savings, not this month
            </label>
          </div>
        )}
        <p className="text-sm text-(--color-text-secondary)">
          Added {enteredBy ? `by ${enteredBy} ` : ""}on {shortDay(entry.enteredAt.slice(0, 10))}, {entry.enteredAt.slice(0, 4)}.
        </p>
        {error && <p role="alert" className="rounded-sm bg-(--color-danger-surface) px-3 py-2 text-sm text-(--color-danger-text)">{error}</p>}
        <div className="flex items-center gap-2">
          <button type="button" className={`${quietButton} mr-auto text-(--color-danger-text)`} disabled={isPending} onClick={() => setConfirming(true)}>Delete</button>
          <button type="button" className={quietButton} disabled={isPending} onClick={onClose}>Cancel</button>
          <button className={primaryButton} disabled={isPending}>{isPending ? "Saving…" : "Save"}</button>
        </div>
      </form>
      <ConfirmDialog
        open={confirming}
        id="money-delete-confirm"
        title={<>Delete “{entry.description}”?</>}
        body={`${formatCents(entry.amountCents)} on ${shortDay(entry.date)} will be gone for everyone in the household.`}
        confirmLabel="Delete"
        confirmAriaLabel={`Confirm deleting ${entry.description}`}
        cancelAriaLabel="Keep the entry"
        onConfirm={handleDelete}
        onCancel={() => setConfirming(false)}
      />
    </Dialog>
  );
}
