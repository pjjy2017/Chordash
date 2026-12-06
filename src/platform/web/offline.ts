// Offline web version (1.8.2): registers the service worker the web build writes (vite.offline.ts),
// then hands it the files the page loaded before it was running, so they are kept too.

export function keepOffline(): void {
  if (import.meta.env.DEV || !('serviceWorker' in navigator) || !window.isSecureContext) return
  const start = async (): Promise<void> => {
    try {
      await navigator.serviceWorker.register('./sw.js')
      const ready = await navigator.serviceWorker.ready
      const urls = performance
        .getEntriesByType('resource')
        .map((entry) => entry.name)
        .filter((url) => new URL(url).origin === location.origin)
      ready.active?.postMessage({ type: 'keep', urls })
    } catch {
      // Works online as before.
    }
  }
  if (document.readyState === 'complete') void start()
  else window.addEventListener('load', () => void start(), { once: true })
}
