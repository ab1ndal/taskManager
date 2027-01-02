import {
  Banknote, Briefcase, Car, Clapperboard, Gift, GraduationCap, HeartPulse, House, Landmark, Plane, Plug, Repeat,
  Shapes, ShoppingBag, ShoppingBasket, Sofa, Stethoscope, TrainFront, Utensils, type LucideIcon,
} from "lucide-react";
import type { CSSProperties } from "react";

import { ICON_STROKE } from "@/components/icon";
import type { MoneyCategory } from "./categories";
import styles from "./money.module.css";
import type { Entry } from "./types";

/** One colour and icon per category, the same in the bar, the list and the totals. The icon tells near hues apart. */
export const LOOK: Record<MoneyCategory, { hue: number; Icon: LucideIcon }> = {
  rent: { hue: 265, Icon: House },
  groceries: { hue: 145, Icon: ShoppingBasket },
  restaurants: { hue: 45, Icon: Utensils },
  car: { hue: 230, Icon: Car },
  transit: { hue: 205, Icon: TrainFront },
  utilities: { hue: 90, Icon: Plug },
  subscriptions: { hue: 310, Icon: Repeat },
  medical: { hue: 15, Icon: Stethoscope },
  wellness: { hue: 165, Icon: HeartPulse },
  shopping: { hue: 345, Icon: ShoppingBag },
  home: { hue: 70, Icon: Sofa },
  entertainment: { hue: 290, Icon: Clapperboard },
  gifts: { hue: 0, Icon: Gift },
  education: { hue: 250, Icon: GraduationCap },
  travel: { hue: 220, Icon: Plane },
  fees: { hue: 110, Icon: Landmark },
  office: { hue: 190, Icon: Briefcase },
  other: { hue: 325, Icon: Shapes },
};

export const hueStyle = (hue: number) => ({ "--own-hue": hue }) as CSSProperties;

export function CategoryIcon({ of, size = 32 }: { of: MoneyCategory | Entry; size?: number }) {
  const look = typeof of === "string" ? LOOK[of] : of.kind === "expense" ? LOOK[of.category] : { hue: 150, Icon: Banknote };
  return (
    <span aria-hidden className={`${styles.chip} grid shrink-0 place-items-center rounded-sm`} style={{ ...hueStyle(look.hue), width: size, height: size }}>
      <look.Icon size={Math.round(size * 0.56)} strokeWidth={ICON_STROKE} />
    </span>
  );
}
