import { topic as air_humidity } from "./lifestyle/air_humidity";
import { topic as hiit } from "./lifestyle/hiit";
import { topic as hyperbaric_oxygen } from "./lifestyle/hyperbaric_oxygen";
import { topic as keto_diet } from "./lifestyle/keto_diet";
import { topic as low_calorie_diet } from "./lifestyle/low_calorie_diet";
import { topic as paleo_diet } from "./lifestyle/paleo_diet";
import { topic as posture } from "./lifestyle/posture";
import { topic as uv_protection } from "./lifestyle/uv_protection";
import { topic as vegan_diet } from "./lifestyle/vegan_diet";
import { topic as weight_lifting } from "./lifestyle/weight_lifting";
import { topic as zone2_cardio } from "./lifestyle/zone2_cardio";
import type { TopicDef } from "./topics";

/** Entries added after the first five, one file each: nine with the common claims (2026-11-20), posture and air humidity (2026-12-02). */
export const MORE_LIFESTYLE_TOPICS: TopicDef[] = [
  hiit,
  zone2_cardio,
  weight_lifting,
  keto_diet,
  low_calorie_diet,
  paleo_diet,
  vegan_diet,
  uv_protection,
  hyperbaric_oxygen,
  posture,
  air_humidity,
];
