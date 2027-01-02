/** Slugs are duplicated in migration 039's check constraints; categories.test.ts fails on drift. */
export const MONEY_CATEGORIES = [
  { slug: "rent", label: "Rent" },
  { slug: "groceries", label: "Groceries" },
  { slug: "restaurants", label: "Restaurants" },
  { slug: "car", label: "Car" },
  { slug: "transit", label: "Rides and transit" },
  { slug: "utilities", label: "Utilities and phone" },
  { slug: "subscriptions", label: "Subscriptions" },
  { slug: "medical", label: "Medical" },
  { slug: "wellness", label: "Wellness" },
  { slug: "shopping", label: "Shopping" },
  { slug: "home", label: "Home" },
  { slug: "entertainment", label: "Entertainment" },
  { slug: "gifts", label: "Gifts" },
  { slug: "education", label: "Education" },
  { slug: "travel", label: "Travel" },
  { slug: "fees", label: "Fees and taxes" },
  { slug: "office", label: "Office" },
  { slug: "other", label: "Other" },
] as const;

export type MoneyCategory = (typeof MONEY_CATEGORIES)[number]["slug"];
export const MONEY_CATEGORY_SLUGS = MONEY_CATEGORIES.map((c) => c.slug) as [MoneyCategory, ...MoneyCategory[]];

export const INCOME_SOURCES = [
  { slug: "salary", label: "Salary" },
  { slug: "reimbursement", label: "Repayment" },
  { slug: "refund", label: "Refund" },
  { slug: "other", label: "Other" },
] as const;

export type IncomeSource = (typeof INCOME_SOURCES)[number]["slug"];
export const INCOME_SOURCE_SLUGS = INCOME_SOURCES.map((s) => s.slug) as [IncomeSource, ...IncomeSource[]];

export const CLAIMS = ["office", "medical"] as const;
export type Claim = (typeof CLAIMS)[number];

/** A claim a person set by hand outlives a change of category; one that came with the category follows it. */
export function claimAfter(entry: { category: MoneyCategory; claim: Claim | null }, next: MoneyCategory): Claim | null {
  return entry.claim === defaultClaim(entry.category) ? defaultClaim(next) : entry.claim;
}

export function categoryLabel(slug: MoneyCategory): string {
  return MONEY_CATEGORIES.find((c) => c.slug === slug)!.label;
}

export function incomeSourceLabel(slug: IncomeSource): string {
  return INCOME_SOURCES.find((s) => s.slug === slug)!.label;
}

/** Office and medical costs are usually claimed back, so choosing either marks the claim. */
export function defaultClaim(category: MoneyCategory): Claim | null {
  return category === "office" || category === "medical" ? category : null;
}
