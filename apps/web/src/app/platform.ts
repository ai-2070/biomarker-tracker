/** Where the page is running: inside the Android app (Tauri on Android), or a browser / the desktop app. */
export function inAndroidApp(): boolean {
  return !!(globalThis as { __TAURI__?: unknown }).__TAURI__ && /Android/i.test(navigator.userAgent);
}

/** What the Android app's activity offers the page (apps/mobile/…/MainActivity.kt). Absent elsewhere. */
interface NativeBridge {
  setTheme?: (dark: boolean) => void;
  openExternal?: (url: string) => void;
  print?: (name: string) => void;
  saveFile?: (name: string, mimeType: string, base64: string) => void;
}
export const native = (): NativeBridge | undefined => (window as { BTNative?: NativeBridge }).BTNative;

/**
 * Saves a file the page made (a backup, a shared protocol). In a browser: a download. In the Android app,
 * where a download link does nothing: Android's own save screen, where the person chooses the folder.
 * Android's bridge methods must be called on the bridge object itself, never taken off it.
 */
export async function saveFile(blob: Blob, name: string): Promise<void> {
  const bridge = native();
  if (inAndroidApp() && bridge?.saveFile) {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binary = "";
    for (let i = 0; i < bytes.length; i += 32_768) binary += String.fromCharCode(...bytes.subarray(i, i + 32_768));
    bridge.saveFile(name, blob.type || "application/octet-stream", btoa(binary));
    return;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * In the Android app, links to other websites (GitHub, papers, sources) open in the person's browser
 * instead of replacing the app (the user's report, 2026-12-05). The app's own pages stay in the app.
 */
export function openLinksOutside(): void {
  const bridge = native();
  if (!inAndroidApp() || !bridge?.openExternal) return;
  // Called on the bridge itself: Android refuses a bridge method taken off its object.
  const open = (url: string) => bridge.openExternal?.(url);
  const external = (href: string): URL | undefined => {
    try {
      const url = new URL(href, location.href);
      return url.origin !== location.origin && /^(https?|mailto):$/.test(url.protocol) ? url : undefined;
    } catch {
      return undefined;
    }
  };
  document.addEventListener(
    "click",
    (e) => {
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      const url = a && external(a.href);
      if (!url) return;
      e.preventDefault();
      open(url.href);
    },
    true,
  );
  const windowOpen = window.open.bind(window);
  window.open = (target?: string | URL, ...rest) => {
    const url = target !== undefined ? external(String(target)) : undefined;
    if (url) {
      open(url.href);
      return null;
    }
    return windowOpen(target, ...rest);
  };
}
