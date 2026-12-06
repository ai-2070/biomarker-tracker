import { inAndroidApp } from "./platform";
import { useProfiles } from "./profiles";

/**
 * Where the app runs, for wording (the user's request, 2026-12-05: sentences said "this browser" or
 * "this computer" on the phone too):
 * - "phone": the Android app; profiles in the phone's own storage.
 * - "computer": the desktop app, or the page with its local server; profiles in folders on the computer.
 * - "browser": a static copy of the page; one profile in this browser.
 */
export type Place = "phone" | "computer" | "browser";

export function placeOf(mode: "folders" | "browser"): Place {
  return inAndroidApp() ? "phone" : mode === "folders" ? "computer" : "browser";
}

export interface Words {
  place: Place;
  /** "this phone", "this computer", "this browser" */
  device: string;
  /** "on this phone", "on this computer", "in this browser" */
  on: string;
}

export function wordsFor(place: Place): Words {
  const device = place === "phone" ? "this phone" : place === "computer" ? "this computer" : "this browser";
  return { place, device, on: place === "browser" ? "in this browser" : `on ${device}` };
}

/** The wording for where the app runs now. */
export function usePlace(): Words {
  return wordsFor(placeOf(useProfiles().mode));
}

/** For text outside React (errors, defaults): the Android app or not; a page without the server still says "this computer". */
export const deviceNow = (): string => (inAndroidApp() ? "this phone" : "this computer");

/** On the phone, for what needs the desktop app's server (Brain, AI settings, evidence checks). */
export const PHONE_NEEDS_DESKTOP =
  "On the phone this works through the desktop app on your computer, once the two are paired on your home network. Pairing comes in a later update.";
