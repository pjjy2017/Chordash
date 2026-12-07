// Google Drive as a library place for the web version (1.3): the "Chordash" folder in the user's
// own Drive. Sign-in is Google Identity Services' token flow in a popup — no server, no client
// secret. The scope is drive.file: the app sees only the files it made itself.
// The client ID is public by design (it names the app to Google; it is not a secret).

import type { FolderFile, LibraryStore } from '../library'
import type { Profile } from '../types'

const CLIENT_ID = '976077296536-73snh5ssfobiqatkguk6n1ev7n1lrosv.apps.googleusercontent.com'
const SCOPE = 'https://www.googleapis.com/auth/drive.file'
const API = 'https://www.googleapis.com/drive/v3'
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3'
const FOLDER_NAME = 'Chordash'
const FOLDER_ID = 'chordash.driveFolder'
/** Who signed in last, to show (dimmed) while signed out (1.4). Only on this device. */
const PROFILE = 'chordash.driveProfile'

/** The parts of Google Identity Services used here. */
interface TokenResponse {
  access_token?: string
  expires_in?: number
  error?: string
}
interface GoogleOAuth {
  initTokenClient(config: {
    client_id: string
    scope: string
    callback: (response: TokenResponse) => void
    error_callback?: (error: { type: string }) => void
  }): { requestAccessToken(options?: { prompt?: string; login_hint?: string }): void }
  revoke(token: string, done?: () => void): void
}
declare global {
  interface Window {
    google?: { accounts: { oauth2: GoogleOAuth } }
  }
}

let token: { value: string; expires: number } | null = null
let gis: Promise<void> | null = null
let expiryTimer: number | undefined

// --- who is signed in --------------------------------------------------------------------

const listeners = new Set<() => void>()
const notify = (): void => listeners.forEach((listener) => listener())

/** Runs whenever the sign-in or the profile changes. */
export const onDriveChange = (listener: () => void): void => void listeners.add(listener)

const storage = {
  get(key: string): string | null {
    try {
      return localStorage.getItem(key)
    } catch {
      return null
    }
  },
  set(key: string, value: string | null): void {
    try {
      if (value === null) localStorage.removeItem(key)
      else localStorage.setItem(key, value)
    } catch {
      // Only a convenience.
    }
  }
}

let profile: Profile | null = (() => {
  try {
    return JSON.parse(storage.get(PROFILE) ?? 'null') as Profile | null
  } catch {
    return null
  }
})()

export const driveProfile = (): Profile | null => profile

/** Asks Drive who signed in (works with the drive.file scope alone). */
async function loadProfile(): Promise<void> {
  const response = await call(`${API}/about?fields=user(displayName,emailAddress,photoLink)`)
  const { user } = (await response.json()) as {
    user: { displayName?: string; emailAddress?: string; photoLink?: string }
  }
  const next: Profile = {
    name: user.displayName ?? '',
    email: user.emailAddress ?? '',
    photo: user.photoLink ?? ''
  }
  // Another account's Chordash folder is a different folder.
  if (profile && profile.email !== next.email) storage.set(FOLDER_ID, null)
  profile = next
  storage.set(PROFILE, JSON.stringify(next))
  notify()
}

/** Signs out: gives the token back to Google and forgets who it was. */
export function signOutDrive(): void {
  if (token) window.google?.accounts.oauth2.revoke(token.value)
  token = null
  window.clearTimeout(expiryTimer)
  profile = null
  storage.set(PROFILE, null)
  storage.set(FOLDER_ID, null)
  notify()
}

function loadGis(): Promise<void> {
  gis ??= new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = 'https://accounts.google.com/gsi/client'
    script.async = true
    script.onload = () => resolve()
    script.onerror = () => {
      gis = null
      reject(new Error('구글 로그인을 불러오지 못했어요. 인터넷 연결을 확인해 주세요.'))
    }
    document.head.append(script)
  })
  return gis
}

export const isDriveConnected = (): boolean => token !== null && token.expires > Date.now() + 30_000

export const warmUpDrive = (): void => void loadGis().catch(() => undefined)

/**
 * Signs in with a Google popup. false when the user closed it or the popup was blocked.
 * With the library already loaded (warmUp), the popup opens within the click itself.
 */
export async function connectDrive(): Promise<boolean> {
  if (!window.google) {
    try {
      await loadGis()
    } catch (error) {
      window.alert(error instanceof Error ? error.message : String(error))
      return false
    }
  }
  return new Promise((resolve) => {
    const client = window.google!.accounts.oauth2.initTokenClient({
      client_id: CLIENT_ID,
      scope: SCOPE,
      callback: (response) => {
        if (!response.access_token) return resolve(false)
        token = {
          value: response.access_token,
          expires: Date.now() + (response.expires_in ?? 3600) * 1000
        }
        // The button shows "signed out" again when the hour is over.
        window.clearTimeout(expiryTimer)
        expiryTimer = window.setTimeout(notify, token.expires - Date.now() - 30_000)
        notify()
        void loadProfile().catch(() => undefined)
        resolve(true)
      },
      error_callback: (error) => {
        if (error.type === 'popup_failed_to_open')
          window.alert('구글 로그인 창이 막혔어요. 브라우저에서 이 사이트의 팝업을 허용해 주세요.')
        resolve(false)
      }
    })
    // The last account is suggested, so signing in again is one click.
    client.requestAccessToken({ prompt: '', login_hint: profile?.email || undefined })
  })
}

/** A failed Drive call, with its HTTP status. */
class DriveError extends Error {
  constructor(readonly status: number) {
    super(`구글 드라이브 오류 (${status})`)
  }
}

/** A Drive call with the token; signs in again first when the token has run out. */
async function call(url: string, init: RequestInit = {}): Promise<Response> {
  if (!isDriveConnected() && !(await connectDrive()))
    throw new Error('구글 드라이브에 연결되지 않았어요.')
  const response = await fetch(url, {
    ...init,
    headers: { ...init.headers, Authorization: `Bearer ${token!.value}` }
  })
  if (response.status === 401) {
    token = null
    notify()
    throw new Error('구글 로그인이 만료됐어요. 다시 시도해 주세요.')
  }
  if (!response.ok) throw new DriveError(response.status)
  return response
}

/** Drive search strings quote with ' and escape \ and '. */
const quote = (text: string): string => `'${text.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`

type DriveFile = { id: string; name?: string; modifiedTime?: string; trashed?: boolean }

/** Every page of a list: Drive gives at most 1000 files at a time. */
export async function allPages<T>(
  page: (token: string | undefined) => Promise<{ items: T[]; next?: string }>
): Promise<T[]> {
  const items: T[] = []
  let token: string | undefined
  do {
    const got = await page(token)
    items.push(...got.items)
    token = got.next
  } while (token)
  return items
}

function search(q: string, fields = 'files(id)'): Promise<DriveFile[]> {
  return allPages(async (pageToken) => {
    const params = new URLSearchParams({
      q,
      fields: `nextPageToken,${fields}`,
      spaces: 'drive',
      pageSize: '1000',
      orderBy: 'modifiedTime desc',
      ...(pageToken ? { pageToken } : {})
    })
    const body = (await (await call(`${API}/files?${params}`)).json()) as {
      files: DriveFile[]
      nextPageToken?: string
    }
    return { items: body.files, next: body.nextPageToken }
  })
}

/** The Chordash folder in Drive, made the first time. */
let folderChecked: string | null = null

/** Whether a remembered folder is still there (not deleted or in the trash); once a visit. */
async function folderStillThere(id: string): Promise<boolean> {
  if (folderChecked === id) return true
  let there: boolean
  try {
    const response = await call(`${API}/files/${encodeURIComponent(id)}?fields=trashed`)
    there = !((await response.json()) as DriveFile).trashed
  } catch (error) {
    if (!(error instanceof DriveError && error.status === 404)) throw error
    there = false
  }
  if (there) folderChecked = id
  return there
}

async function folderId(): Promise<string> {
  const known = storage.get(FOLDER_ID)
  // A folder deleted or trashed in Drive would take every save with it: find or make it again.
  if (known && (await folderStillThere(known))) return known
  const [found] = await search(
    `name = ${quote(FOLDER_NAME)} and mimeType = 'application/vnd.google-apps.folder' and trashed = false`
  )
  let id = found?.id
  if (!id) {
    const response = await call(`${API}/files?fields=id`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: FOLDER_NAME, mimeType: 'application/vnd.google-apps.folder' })
    })
    id = ((await response.json()) as { id: string }).id
  }
  storage.set(FOLDER_ID, id)
  folderChecked = id
  return id
}

async function fileId(name: string): Promise<string | null> {
  const folder = await folderId()
  const [found] = await search(
    `name = ${quote(name)} and ${quote(folder)} in parents and trashed = false`
  )
  return found?.id ?? null
}

async function list(extension: string): Promise<FolderFile[]> {
  const folder = await folderId()
  const files = await search(
    `${quote(folder)} in parents and trashed = false and name contains ${quote(extension)}`,
    'files(id,name,modifiedTime)'
  )
  const seen = new Set<string>()
  return files
    .filter(
      (f) => f.name?.toLowerCase().endsWith(extension) && !seen.has(f.name) && seen.add(f.name)
    )
    .map((f) => ({ name: f.name!, mtime: Date.parse(f.modifiedTime ?? '') || 0 }))
}

async function read(name: string): Promise<string | null> {
  const id = await fileId(name)
  if (!id) return null
  return (await (await call(`${API}/files/${id}?alt=media`)).text()).replace(/^\uFEFF/, '')
}

async function write(name: string, text: string): Promise<void> {
  const id = await fileId(name)
  if (id) {
    await call(`${UPLOAD}/files/${id}?uploadType=media`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      body: text
    })
    return
  }
  const folder = await folderId()
  const form = new FormData()
  form.append(
    'metadata',
    new Blob([JSON.stringify({ name, parents: [folder], mimeType: 'text/plain' })], {
      type: 'application/json'
    })
  )
  form.append('file', new Blob([text], { type: 'text/plain; charset=utf-8' }))
  await call(`${UPLOAD}/files?uploadType=multipart&fields=id`, { method: 'POST', body: form })
}

/** Changes a file's name or moves it to the trash. */
async function patchFile(name: string, body: { name?: string; trashed?: boolean }): Promise<void> {
  const id = await fileId(name)
  if (!id) return
  await call(`${API}/files/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  })
}

export const driveStore: LibraryStore = {
  id: 'drive',
  label: '구글 드라이브',
  where: '내 구글 드라이브의 Chordash 폴더 — 로그인한 어느 기기에서나 같은 곡이 보여요.',
  saveTo: '구글 드라이브의 Chordash 폴더에',
  connectNote:
    '구글로 로그인하면 내 드라이브의 Chordash 폴더에 저장해요. Chordash는 자기가 만든 파일만 볼 수 있어요.',
  isConnected: isDriveConnected,
  connect: connectDrive,
  warmUp: warmUpDrive,
  list,
  read,
  exists: async (name) => (await fileId(name)) !== null,
  write,
  remove: (name) => patchFile(name, { trashed: true }),
  rename: (from, to) => patchFile(from, { name: to })
}
