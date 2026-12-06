// Offline web version (PWA, 1.8.2): writes `sw.js` next to the page after a web build. The
// service worker keeps the app's own files on the device, so chordash.app opens without the
// internet once it has been opened with it. Only the web platform registers it (src/platform/web).
//   - the page: from the network first (always the newest version when online), the kept copy
//     when offline
//   - built files (assets/ — names change with their content), fonts, pdf.js: kept on first use
//   - Google sign-in and Drive (other sites) are never touched
// A new build gets a new cache name; the old one is removed when the new worker takes over.

import { createHash } from 'crypto'
import { writeFileSync } from 'fs'
import { join } from 'path'
import type { OutputBundle } from 'rollup'
import type { Plugin } from 'vite'

/** Home-screen icons (src/renderer/public/icons, copied as they are, so not in the bundle). */
const ICONS = ['icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png']

/** Files to keep at install: the page, its entry script and styles, the icons. */
export function coreFiles(bundle: OutputBundle): string[] {
  const files = new Set(['./', 'favicon.svg', 'manifest.webmanifest', ...ICONS])
  for (const item of Object.values(bundle)) {
    if (item.type === 'chunk' && item.isEntry) {
      files.add(item.fileName)
      for (const name of item.imports) files.add(name)
      for (const css of item.viteMetadata?.importedCss ?? []) files.add(css)
    }
  }
  return [...files].sort()
}

/** The worker's code: `version` names the cache, `core` is kept at install. */
export function serviceWorkerSource(version: string, core: string[]): string {
  return `// Made by vite.offline.ts — see there.
const CACHE = 'chordash-${version}'
const CORE = ${JSON.stringify(core)}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(CORE)).then(() => self.skipWaiting())
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k.startsWith('chordash-') && k !== CACHE).map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  )
})

// The page sends the files it loaded before this worker was there (fonts, pictures).
self.addEventListener('message', (event) => {
  if (event.data?.type !== 'keep' || !Array.isArray(event.data.urls)) return
  event.waitUntil(
    caches.open(CACHE).then((cache) =>
      Promise.all(
        event.data.urls
          .filter((url) => new URL(url).origin === location.origin)
          .map((url) =>
            cache.match(url, { ignoreVary: true }).then((hit) => hit || cache.add(url).catch(() => undefined))
          )
      )
    )
  )
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== location.origin) return
  if (request.mode === 'navigate') {
    // The page itself, newest first. The kept copy has no ?query (a share link is after #).
    const key = new URL(url.pathname, location.href).href
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone()
            void caches.open(CACHE).then((cache) => cache.put(key, copy))
          }
          return response
        })
        .catch(() =>
          caches
            .match(key, { ignoreVary: true })
            .then((hit) => hit || caches.match(new URL('./', location.href).href, { ignoreVary: true }))
        )
    )
    return
  }
  event.respondWith(
    // ignoreVary: a module script asks with an Origin header, the kept copy was fetched without.
    caches.match(request, { ignoreVary: true }).then(
      (hit) =>
        hit ||
        fetch(request).then((response) => {
          if (response.ok && response.type === 'basic') {
            const copy = response.clone()
            void caches.open(CACHE).then((cache) => cache.put(request, copy))
          }
          return response
        })
    )
  )
})
`
}

export function offlineWorker(): Plugin {
  return {
    name: 'chordash-offline-worker',
    apply: 'build',
    writeBundle(options, bundle) {
      const core = coreFiles(bundle)
      const version = createHash('sha256')
        .update(Object.keys(bundle).sort().join('\n'))
        .digest('hex')
        .slice(0, 12)
      writeFileSync(join(options.dir!, 'sw.js'), serviceWorkerSource(version, core))
    }
  }
}
