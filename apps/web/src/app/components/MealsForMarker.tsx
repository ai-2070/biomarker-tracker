import { todayIso } from "@bt/shared/core/dates";
import { mealsRichIn } from "@bt/shared/core/intake";
import { adultReference, mealTotals, NUTRIENT_OF_KEY, shareOfReference } from "@bt/shared/core/meals";
import { directStatusMarker, type NutrientDef } from "@bt/shared/core/nutrients";
import { ageAt } from "@bt/shared/core/phenoageDraws";
import { safetyLabels, safetyNotes } from "@bt/shared/core/protocols";
import { formatValue } from "@bt/shared/core/units";
import { useFoodDb } from "../foodDb";
import { useMeals, useProfile, useProtocols } from "../hooks";
import { NUTRIENTS } from "../knowledge";
import { href } from "../router";
import { Card } from "./ui";

/** Vitamins and minerals whose own level this marker measures, with a food-table key (ferritin → iron). */
export function nutrientsMeasuredBy(markerId: string): { n: NutrientDef; key: string }[] {
  return NUTRIENTS.flatMap((n) => {
    const key = Object.keys(NUTRIENT_OF_KEY).find((k) => NUTRIENT_OF_KEY[k] === n.id);
    return key && directStatusMarker(n) === markerId ? [{ n, key }] : [];
  });
}

/**
 * On a marker page: which of the person's saved meals contain the most of the nutrient this marker
 * measures, from the food table. The table (~470 KB) is loaded only when there are meals to look at.
 * Meals hidden by the safety limits (vitamin K with blood thinners…) are left out.
 */
export function MealsForMarker({ markerId }: { markerId: string }) {
  const meals = useMeals();
  const nutrients = nutrientsMeasuredBy(markerId);
  if (!meals?.length || nutrients.length === 0) return null;
  return <MealsList meals={meals} nutrients={nutrients} />;
}

function MealsList({ meals, nutrients }: { meals: NonNullable<ReturnType<typeof useMeals>>; nutrients: { n: NutrientDef; key: string }[] }) {
  const db = useFoodDb();
  const profile = useProfile();
  const protocols = useProtocols() ?? [];
  if (!db) return null;
  const safety = safetyNotes(safetyLabels(protocols, profile)).map((x) => x.id);
  const age = profile.birthMonth ? ageAt(profile.birthMonth, todayIso()) : undefined;
  const rows = nutrients.map(({ n, key }) => ({ n, key, top: mealsRichIn(key, meals, db, safety, 3) })).filter((r) => r.top.length > 0);
  if (rows.length === 0) return null;
  return (
    <Card className="flex flex-col gap-3">
      <h2 className="font-serif text-2xl font-normal">In your saved meals</h2>
      {rows.map(({ n, key, top }) => (
        <div key={n.id} className="flex flex-col gap-1">
          <p className="text-ink-2">
            This test measures your{" "}
            <a href={href({ name: "nutrient", id: n.id })} className="text-accent">
              {n.name.charAt(0).toLowerCase() + n.name.slice(1)}
            </a>
            . Your meals with the most of it, as measured in the food table:
          </p>
          <ul className="flex flex-col gap-1">
            {top.map(({ meal, amount }) => {
              const unit = db.nutrients[key]?.unit ?? "";
              const share = shareOfReference(mealTotals(meal.items, db)[key]!, unit, adultReference(n, { sex: profile.sex, age }));
              return (
                <li key={meal.id} className="tabular-nums">
                  <a href={href({ name: "meal", id: meal.id })} className="font-medium text-ink underline-offset-2 hover:underline">
                    {meal.name}
                  </a>{" "}
                  <span className="text-ink-2">
                    {formatValue(amount)} {unit}
                    {share !== undefined && ` (${share}% of a day's EU reference)`}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      <p className="text-sm text-ink-2">
        What the food table measured, not what your body took up: absorption differs between foods and people, so a result can't be worked out from meals.
      </p>
    </Card>
  );
}
