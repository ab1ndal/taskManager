"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ChevronRight, ImagePlus, LoaderCircle, Plus, Trash2 } from "lucide-react";

import { GENERIC_ERROR } from "@/app/tasks/action-result";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Dialog } from "@/components/dialog";
import { ICON_SECONDARY, ICON_STROKE } from "@/components/icon";
import { toast } from "@/components/toaster";
import { addGroceryItem } from "./actions";
import { deleteRecipe, parseRecipe, saveRecipe } from "./recipe-actions";
import {
  checkRecipe,
  MAX_RECIPE_PHOTO_BYTES,
  MAX_RECIPE_PHOTOS,
  recipeDraftSchema,
  type Recipe,
  type RecipeDraft,
  type RecipeRow,
} from "./recipe-schema";
import { shrinkPhoto } from "./shrink-photo";
import type { GroceryItem } from "./types";

const control = "mt-1.5 block w-full min-w-0 min-h-11 rounded-lg border border-(--color-border) bg-(--color-surface) px-3 text-base";
const primary = "min-h-11 px-4 rounded-full bg-(--color-accent) text-(--color-text-on-accent) text-sm font-medium disabled:opacity-50";
const secondary = "min-h-11 px-3 text-sm text-(--color-text-secondary) disabled:opacity-50";

/** One dialog at a time. `recipeId` null in `edit` is a recipe that has not been saved yet. */
type OpenDialog =
  | { kind: "add" }
  | { kind: "edit"; recipeId: string | null; draft: RecipeDraft }
  | { kind: "view" | "delete"; recipeId: string };

export function RecipesView({ workspaceId, recipes, items }: {
  workspaceId: string;
  /** Null when they could not be loaded, which must not take the shopping list down with it. */
  recipes: Recipe[] | null;
  items: GroceryItem[];
}) {
  const [dialog, setDialog] = useState<OpenDialog | null>(null);
  const close = () => setDialog(null);
  // Read from the props each time, so an edit or the other phone's delete shows without reopening.
  const open = dialog?.kind === "view" || dialog?.kind === "delete"
    ? recipes?.find((recipe) => recipe.id === dialog.recipeId)
    : undefined;

  async function remove(recipeId: string) {
    close();
    try {
      const result = await deleteRecipe({ workspaceId, recipeId });
      toast(result.ok ? "Recipe deleted" : result.error, result.ok ? undefined : "error");
    } catch (error) {
      console.error("recipe delete rejected", error);
      toast(GENERIC_ERROR, "error");
    }
  }

  return (
    <>
      <div className="px-3 py-2">
        <button type="button" onClick={() => setDialog({ kind: "add" })} className={`${primary} inline-flex items-center gap-1.5`}>
          <Plus size={ICON_SECONDARY} strokeWidth={ICON_STROKE} aria-hidden />
          Add recipe
        </button>
      </div>

      {recipes === null ? (
        <p role="alert" className="px-3 py-8 text-sm text-(--color-danger-text)">
          Couldn&rsquo;t load your recipes. Reopen the app to try again.
        </p>
      ) : recipes.length === 0 ? (
        <p className="px-3 py-8 text-sm text-(--color-text-secondary)">
          No recipes yet. Add one from a screenshot and see what you need to buy.
        </p>
      ) : (
        <ul>
          {recipes.map((recipe) => {
            const toBuy = checkRecipe(recipe.ingredients, items).buy.filter((row) => row.ticked).length;
            return (
              <li key={recipe.id} className="border-b border-(--color-border)">
                <button
                  type="button"
                  onClick={() => setDialog({ kind: "view", recipeId: recipe.id })}
                  className="flex w-full min-h-14 items-center gap-3 px-3 py-2 text-left"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block text-base break-words">{recipe.name}</span>
                    <span className="block text-xs text-(--color-text-secondary)">
                      {toBuy === 0 ? "Nothing to buy" : `${toBuy} to buy`}
                      {recipe.servings && ` · serves ${recipe.servings}`}
                    </span>
                  </span>
                  <ChevronRight size={ICON_SECONDARY} strokeWidth={ICON_STROKE} aria-hidden className="shrink-0 text-(--color-text-muted)" />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {dialog?.kind === "add" && (
        <AddRecipeDialog
          workspaceId={workspaceId}
          onClose={close}
          onRead={(draft) => setDialog({ kind: "edit", recipeId: null, draft })}
        />
      )}
      {dialog?.kind === "edit" && (
        <EditRecipeDialog workspaceId={workspaceId} recipeId={dialog.recipeId} draft={dialog.draft} onClose={close} />
      )}
      {dialog?.kind === "view" && open && (
        <RecipeDialog
          workspaceId={workspaceId}
          recipe={open}
          items={items}
          onClose={close}
          onEdit={() => setDialog({ kind: "edit", recipeId: open.id, draft: open })}
          onDelete={() => setDialog({ kind: "delete", recipeId: open.id })}
        />
      )}
      {dialog?.kind === "delete" && open && (
        <ConfirmDialog
          open
          id="delete-recipe"
          title={`Delete ${open.name}?`}
          body="This deletes the recipe for everyone in your household. Your pantry and shopping list stay as they are."
          confirmLabel="Delete"
          confirmAriaLabel={`Delete ${open.name}`}
          cancelAriaLabel="Keep recipe"
          onCancel={() => setDialog({ kind: "view", recipeId: open.id })}
          onConfirm={() => void remove(open.id)}
        />
      )}
    </>
  );
}

function AddRecipeDialog({ workspaceId, onClose, onRead }: {
  workspaceId: string;
  onClose: () => void;
  onRead: (draft: RecipeDraft) => void;
}) {
  const titleId = useId();
  const photoInput = useRef<HTMLInputElement>(null);
  const [photos, setPhotos] = useState<File[]>([]);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  // Cancel works while reading, so a late reply must not reopen what was just closed.
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  async function read() {
    setError(null);
    setReading(true);
    let failure = GENERIC_ERROR;
    try {
      const images = await Promise.all(photos.map(shrinkPhoto));
      if (images.reduce((sum, image) => sum + image.size, 0) > MAX_RECIPE_PHOTO_BYTES) {
        failure = "Those screenshots are too large together. Try fewer.";
      } else {
        const formData = new FormData();
        formData.append("workspaceId", workspaceId);
        formData.append("note", note);
        for (const image of images) formData.append("image", image);
        const result = await parseRecipe(formData);
        if (!mounted.current) return;
        if (result.ok) { onRead(result.draft); return; }
        failure = result.error;
      }
    } catch (cause) {
      console.error("recipe reading failed", cause);
    }
    if (!mounted.current) return;
    setError(failure);
    setReading(false);
  }

  return (
    <Dialog open onClose={onClose} dismissible={!reading} ariaLabelledBy={titleId}>
      <h2 id={titleId} className="text-lg font-semibold mb-4">Add recipe</h2>
      <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); if (!reading) void read(); }}>
        <div>
          <button
            type="button"
            disabled={reading}
            onClick={() => photoInput.current?.click()}
            className="inline-flex w-full items-center justify-center gap-2 min-h-14 rounded-lg border border-dashed border-(--color-border) text-sm disabled:opacity-50"
          >
            <ImagePlus size={ICON_SECONDARY} strokeWidth={ICON_STROKE} aria-hidden />
            {photos.length === 0 ? "Choose screenshots" : `${photos.length} screenshot${photos.length === 1 ? "" : "s"} chosen`}
          </button>
          <input
            ref={photoInput}
            type="file"
            accept="image/*"
            multiple
            hidden
            aria-label="Recipe screenshots"
            onChange={(event) => {
              const chosen = [...(event.target.files ?? [])];
              event.target.value = "";
              if (chosen.length === 0) return;
              setPhotos(chosen.slice(0, MAX_RECIPE_PHOTOS));
              setError(chosen.length > MAX_RECIPE_PHOTOS ? `Only the first ${MAX_RECIPE_PHOTOS} screenshots will be read.` : null);
            }}
          />
          <p className="mt-1.5 text-xs text-(--color-text-secondary)">
            Up to {MAX_RECIPE_PHOTOS}, all of the same recipe. They&rsquo;re read once and not kept.
          </p>
        </div>
        <label className="block text-sm">Note (optional)
          <textarea className={`${control} py-2`} rows={2} maxLength={500} value={note} disabled={reading}
            onChange={(event) => setNote(event.target.value)} />
        </label>
        {error && <p role="alert" className="text-sm text-(--color-danger-text)">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={secondary}>Cancel</button>
          <button type="submit" disabled={reading || photos.length === 0} className={`${primary} inline-flex items-center gap-1.5`}>
            {reading && <LoaderCircle size={ICON_SECONDARY} aria-hidden className="motion-safe:animate-spin" />}
            {reading ? "Reading…" : "Read recipe"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

type IngredientField = { id: number; name: string; amount: string; staple: boolean };

function EditRecipeDialog({ workspaceId, recipeId, draft, onClose }: {
  workspaceId: string;
  recipeId: string | null;
  draft: RecipeDraft;
  onClose: () => void;
}) {
  const titleId = useId();
  const [name, setName] = useState(draft.name);
  const [servings, setServings] = useState(draft.servings ?? "");
  const [note, setNote] = useState(draft.note ?? "");
  const [steps, setSteps] = useState(draft.steps ?? "");
  const [rows, setRows] = useState<IngredientField[]>(() =>
    draft.ingredients.map((row, id) => ({ ...row, id, amount: row.amount ?? "" })));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const editRow = (id: number, patch: Partial<IngredientField>) =>
    setRows((current) => current.map((row) => (row.id === id ? { ...row, ...patch } : row)));

  async function save() {
    const parsed = recipeDraftSchema.safeParse({
      name, servings, note, steps,
      // A row left completely empty was never an ingredient.
      ingredients: rows.filter((row) => row.name.trim() || row.amount.trim())
        .map((row) => ({ name: row.name, amount: row.amount, staple: row.staple })),
    });
    if (!parsed.success) { setError(parsed.error.issues[0].message); return; }
    setError(null);
    setSaving(true);
    try {
      const result = await saveRecipe({ workspaceId, recipeId, draft: parsed.data });
      if (result.ok) { toast("Recipe saved"); onClose(); return; }
      setError(result.error);
    } catch (cause) {
      console.error("recipe save rejected", cause);
      setError(GENERIC_ERROR);
    }
    setSaving(false);
  }

  return (
    // Not dismissible: a stray tap outside would throw away a recipe that took a scan to fill in.
    <Dialog open onClose={onClose} dismissible={false} ariaLabelledBy={titleId}>
      <h2 id={titleId} className="text-lg font-semibold mb-4">{recipeId ? "Edit recipe" : "Check the recipe"}</h2>
      <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); if (!saving) void save(); }}>
        <fieldset disabled={saving} className="space-y-4 min-w-0">
          <label className="block text-sm">Name
            <input className={control} value={name} maxLength={120} onChange={(event) => setName(event.target.value)} />
          </label>
          <label className="block text-sm">Serves
            <input className={control} value={servings} maxLength={40} onChange={(event) => setServings(event.target.value)} />
          </label>
          <label className="block text-sm">Note
            <textarea className={`${control} py-2`} rows={2} maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} />
          </label>
          <fieldset className="min-w-0">
            <legend className="text-sm">Ingredients</legend>
            <p className="text-xs text-(--color-text-secondary)">Use the same name as in your pantry so they match.</p>
            <ul>
              {rows.map((row) => (
                <li key={row.id} className="flex items-end gap-2">
                  <input aria-label="Ingredient" placeholder="Ingredient" className={`${control} flex-[3]`} value={row.name} maxLength={100}
                    onChange={(event) => editRow(row.id, { name: event.target.value })} />
                  <input aria-label={`Amount of ${row.name || "ingredient"}`} placeholder="Amount" className={`${control} flex-[2]`} value={row.amount} maxLength={60}
                    onChange={(event) => editRow(row.id, { amount: event.target.value })} />
                  <button type="button" aria-label={`Remove ${row.name || "ingredient"}`}
                    onClick={() => setRows((current) => current.filter((other) => other.id !== row.id))}
                    className="shrink-0 inline-flex items-center justify-center size-11 text-(--color-text-secondary)">
                    <Trash2 size={ICON_SECONDARY} strokeWidth={ICON_STROKE} aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
            <button type="button" className={secondary}
              onClick={() => setRows((current) => [...current, { id: Math.max(-1, ...current.map((row) => row.id)) + 1, name: "", amount: "", staple: false }])}>
              Add ingredient
            </button>
          </fieldset>
          <label className="block text-sm">Steps, one per line
            <textarea className={`${control} py-2`} rows={6} maxLength={8000} value={steps} onChange={(event) => setSteps(event.target.value)} />
          </label>
        </fieldset>
        {error && <p role="alert" className="text-sm text-(--color-danger-text)">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" disabled={saving} onClick={onClose} className={secondary}>Cancel</button>
          <button type="submit" disabled={saving} className={primary}>{saving ? "Saving…" : "Save recipe"}</button>
        </div>
      </form>
    </Dialog>
  );
}

function RecipeDialog({ workspaceId, recipe, items, onClose, onEdit, onDelete }: {
  workspaceId: string;
  recipe: Recipe;
  items: GroceryItem[];
  onClose: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const titleId = useId();
  // Only the ticks the person changed; everything else follows the pantry as it is now.
  const [changed, setChanged] = useState<Record<string, boolean>>({});
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { buy, have } = checkRecipe(recipe.ingredients, items);
  const isTicked = (row: RecipeRow) => !row.onList && (changed[row.name] ?? row.ticked);
  const chosen = [...new Set([...buy, ...have].filter(isTicked).map((row) => row.listName))];

  async function addToList() {
    setError(null);
    setAdding(true);
    const results = await Promise.all(chosen.map(async (name) => {
      try {
        return { name, ok: (await addGroceryItem({ workspaceId, name, target: "list" })).ok };
      } catch (cause) {
        console.error("recipe add to list rejected", cause);
        return { name, ok: false };
      }
    }));
    const failed = results.filter((result) => !result.ok).map((result) => result.name);
    if (failed.length === 0) {
      toast(`Added ${chosen.length} item${chosen.length === 1 ? "" : "s"} to your shopping list`);
      onClose();
      return;
    }
    setError(`Couldn't add ${failed.join(", ")}. Try again.`);
    setAdding(false);
  }

  const section = (title: string, rows: RecipeRow[]) => rows.length > 0 && (
    <section>
      <h3 className="text-xs font-semibold text-(--color-text-secondary) uppercase tracking-wider">{title}</h3>
      <ul>
        {rows.map((row, index) => (
          <li key={`${row.name}-${index}`}>
            <label className="flex min-h-11 items-center gap-3 py-1">
              <input type="checkbox" className="size-5 shrink-0 accent-(--color-accent)" disabled={adding || row.onList}
                checked={isTicked(row)}
                onChange={(event) => setChanged((current) => ({ ...current, [row.name]: event.target.checked }))} />
              <span className="min-w-0 flex-1 text-base break-words">
                {row.name}
                {row.onList && <span className="block text-xs text-(--color-text-secondary)">Already on your list</span>}
              </span>
              {row.amount && <span className="max-w-[45%] text-right text-sm text-(--color-text-secondary) break-words">{row.amount}</span>}
            </label>
          </li>
        ))}
      </ul>
    </section>
  );

  return (
    <Dialog open onClose={onClose} dismissible={!adding} ariaLabelledBy={titleId}>
      <div className="space-y-4">
        <div>
          <h2 id={titleId} className="text-lg font-semibold break-words">{recipe.name}</h2>
          {recipe.servings && <p className="text-sm text-(--color-text-secondary)">Serves {recipe.servings}</p>}
          {recipe.note && <p className="mt-1 text-sm whitespace-pre-line break-words">{recipe.note}</p>}
        </div>
        {section("Buy", buy)}
        {section("You have", have)}
        {error && <p role="alert" className="text-sm text-(--color-danger-text)">{error}</p>}
        <button type="button" disabled={adding || chosen.length === 0} onClick={() => void addToList()} className={`${primary} w-full`}>
          {adding ? "Adding…" : chosen.length === 0 ? "Nothing ticked to add" : `Add ${chosen.length} to shopping list`}
        </button>
        {recipe.steps && (
          <section>
            <h3 className="text-xs font-semibold text-(--color-text-secondary) uppercase tracking-wider">Steps</h3>
            <ol className="mt-1 list-decimal space-y-2 pl-5 text-base">
              {recipe.steps.split("\n").filter((step) => step.trim()).map((step, index) => <li key={index} className="break-words">{step}</li>)}
            </ol>
          </section>
        )}
        <div className="flex gap-2 border-t border-(--color-border) pt-2">
          <button type="button" disabled={adding} onClick={onDelete} className="mr-auto min-h-11 pr-3 text-sm text-(--color-danger-text) disabled:opacity-50">Delete</button>
          <button type="button" disabled={adding} onClick={onEdit} className={secondary}>Edit</button>
          <button type="button" disabled={adding} onClick={onClose} className={secondary}>Close</button>
        </div>
      </div>
    </Dialog>
  );
}
