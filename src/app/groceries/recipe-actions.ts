"use server";

import { generateObject } from "ai";
import { openai } from "@ai-sdk/openai";
import { revalidatePath } from "next/cache";

import { assertHouseholdWorkspace, assertWorkspaceMember, requireUser } from "@/lib/auth";
import type { ActionResult } from "@/app/tasks/action-result";
import { assertNoError, run } from "@/app/tasks/action-run";
import { parseInput, ValidationError } from "@/app/tasks/schemas";
import { createAdminClient } from "@/lib/supabase/admin";
import { mapSdkError } from "./ai-sdk-errors";
import { OPENAI_TIMEOUT_MS, requireOpenAiKey } from "./openai-errors";
import { MAX_KNOWN_ITEMS } from "./receipt-schema";
import {
  buildRecipePrompt,
  deleteRecipeSchema,
  rawRecipeSchema,
  recipePhotosSchema,
  saveRecipeSchema,
  toRecipeDraft,
  type DeleteRecipeInput,
  type RecipeDraft,
  type SaveRecipeInput,
} from "./recipe-schema";

const RECIPE_GONE = "That recipe was deleted. Reopen Recipes to see the latest.";

/** Reads one recipe from its screenshots. Writes nothing, and the photos are never stored. */
export async function parseRecipe(formData: FormData): Promise<ActionResult<{ draft: RecipeDraft }>> {
  return run("parseRecipe", async () => {
    const { user } = await requireUser();
    const { workspaceId, note, images } = parseInput(recipePhotosSchema, {
      workspaceId: formData.get("workspaceId"),
      note: formData.get("note"),
      images: formData.getAll("image"),
    });
    await assertWorkspaceMember(workspaceId, user.id);
    await assertHouseholdWorkspace(workspaceId);
    requireOpenAiKey();

    const { data, error } = await createAdminClient()
      .from("grocery_items")
      .select("name")
      .eq("workspace_id", workspaceId)
      .order("times_added", { ascending: false })
      .limit(MAX_KNOWN_ITEMS);
    assertNoError("load grocery items for recipe", { error });

    const timeout = AbortSignal.timeout(OPENAI_TIMEOUT_MS);
    const { object } = await generateObject({
      model: openai("gpt-6-luna"),
      providerOptions: { openai: { reasoningEffort: "low" } },
      schema: rawRecipeSchema,
      schemaName: "Recipe",
      schemaDescription: "One recipe read from screenshots.",
      messages: [{
        role: "user",
        content: [
          { type: "text", text: buildRecipePrompt((data ?? []).map((row) => String(row.name)), note) },
          ...(await Promise.all(images.map(async (image) => ({
            type: "file" as const,
            mediaType: "image/jpeg",
            data: new Uint8Array(await image.arrayBuffer()),
          })))),
        ],
      }],
      maxRetries: 1,
      abortSignal: timeout,
    }).catch((cause: unknown) => {
      throw mapSdkError(cause, timeout);
    });

    const draft = toRecipeDraft(object, note);
    if (draft.ingredients.length === 0) {
      const message = "Couldn't find a recipe in that. Try a screenshot that shows the ingredients.";
      throw new ValidationError({ images: [message] }, message);
    }
    return { draft };
  });
}

export async function saveRecipe(input: SaveRecipeInput): Promise<ActionResult<{ recipeId: string }>> {
  return run("saveRecipe", async () => {
    const { user } = await requireUser();
    const { workspaceId, recipeId, draft } = parseInput(saveRecipeSchema, input);
    await assertWorkspaceMember(workspaceId, user.id);
    await assertHouseholdWorkspace(workspaceId);

    const admin = createAdminClient();
    if (recipeId) {
      // Scoped to the workspace just checked, so another household's id matches nothing.
      const { data, error } = await admin.from("recipes").update(draft)
        .eq("id", recipeId).eq("workspace_id", workspaceId).select("id").maybeSingle();
      assertNoError("update recipe", { error });
      if (!data) throw new ValidationError({}, RECIPE_GONE);
      revalidatePath("/groceries");
      return { recipeId };
    }

    const { data: member, error: memberError } = await admin.from("workspace_members").select("id")
      .eq("workspace_id", workspaceId).eq("auth_user_id", user.id).maybeSingle();
    assertNoError("load member row", { error: memberError });
    const { data, error } = await admin.from("recipes")
      .insert({ ...draft, workspace_id: workspaceId, added_by_member_id: member?.id ?? null })
      .select("id").single();
    assertNoError("insert recipe", { error });
    revalidatePath("/groceries");
    return { recipeId: String((data as { id: string }).id) };
  });
}

export async function deleteRecipe(input: DeleteRecipeInput): Promise<ActionResult> {
  return run("deleteRecipe", async () => {
    const { user } = await requireUser();
    const { workspaceId, recipeId } = parseInput(deleteRecipeSchema, input);
    await assertWorkspaceMember(workspaceId, user.id);

    const { error } = await createAdminClient().from("recipes").delete()
      .eq("id", recipeId).eq("workspace_id", workspaceId);
    assertNoError("delete recipe", { error });
    revalidatePath("/groceries");
    return {};
  });
}
