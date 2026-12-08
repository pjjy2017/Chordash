// Renderer entry: toolbar, editor, live A4 preview. Device access only through `platform`.
import './preview.css'
import './app.css'
import {
  cleanRecognizedText,
  countUncertain,
  spellingEdits,
  type ChordSpelling,
  MAX_RECOGNIZE_PAGES,
  RECOGNIZE_SYSTEM_PROMPT,
  recognizeErrorMessage,
  recognizeImagesPrompt,
  recognizeTextPrompt,
  decodeText,
  ENCODING_LABELS,
  IMPORT_FORMAT_LABELS,
  importText,
  type TextEncodingName,
  DEFAULT_THEME,
  formatNote,
  pdfPagesToText,
  jpegsToPdf,
  printLayout,
  readShareLink,
  shareLink,
  type PrintLayout,
  parseKey,
  readHeaderLine,
  setHeaderLine,
  intervalBetween,
  isUnison,
  keyBySemitones,
  keyText,
  semitonesBetween,
  transposeDocument,
  transpositionEdits,
  type Key,
  type LineRange,
  type ChordDocument,
  APP_VERSION,
  DONATE_URL,
  fileNameFor
} from '../../core'
import {
  platform,
  SONG_REMOVED,
  SONG_RENAMED,
  type FileRef,
  type ImportedFile,
  type OpenResult
} from '../../platform'
import { chartPages, isChartFile, isPdf, pdfTextItems, type ChartPage } from './chartPages'
import { createEditor } from './editor'
import { initStopTime } from './stopTime'
import { installFonts } from './fonts'
import { installChordKeyboard } from './chordKeyboard'
import { installSheetDrag } from './sheets'
import { openPalette } from './palette'
import { installAccount } from './account'
import { dropDraft, keepDraft, readDraft, type Draft } from './draft'
import { installEditorZoom, zoomKey } from './editorZoom'
import { hideNotice, showNotice } from './notice'
import { chooseTemplate, openChordReplace } from './songDialogs'
import { openPrintSettings, printOptions, printSettingsChanged } from './printSettings'
import { openStage } from './stage'
import { checkForUpdate, installUpdateCheck } from './updateCheck'
import { openHelp } from './help'
import { isMac, shortcutCommand, showMacKeys } from './shortcuts'
import exampleSong from '../../../examples/Chordash.chord?raw'
import { installIcons } from './icons'
import { buildPrintDocument, renderPages } from './preview'
import { sheetPictures, stackedJpeg } from './sheetImage'
import { modelName, openSettings, recognizeModel } from './settings'
import { openSetlist } from './setlist'

installFonts()
installIcons()

// Parts the platform cannot do (web version: AI import, settings) are not shown;
// `data-unless` parts only where it cannot.
for (const [feature, on] of Object.entries(platform.features)) {
  document
    .querySelectorAll<HTMLElement>(`[data-needs="${feature}"]`)
    .forEach((e) => (e.hidden = !on))
  document
    .querySelectorAll<HTMLElement>(`[data-unless="${feature}"]`)
    .forEach((e) => (e.hidden = on))
}

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T

const app = $<HTMLElement>('app')
const preview = $<HTMLElement>('preview')
const pagesHost = $<HTMLElement>('pages-host')
const status = $<HTMLElement>('status')
const titleField = $<HTMLInputElement>('field-title')
const keyField = $<HTMLInputElement>('field-key')
const keyReading = $<HTMLElement>('field-key-reading')

const UNTITLED = '제목 없음'
let file: FileRef | null = null
let savedText = ''

const isDirty = (): boolean => editor.getText() !== savedText
const documentName = (): string => file?.name ?? UNTITLED

const docName = $<HTMLElement>('doc-name')

function reportState(): void {
  const dirty = isDirty()
  platform.setDocumentState({ name: documentName(), dirty })
  // Before the first save, the song's title stands in for the file name (1.3).
  const title = editor.parsed().document.title
  docName.textContent = file ? file.name.replace(/\.chord$/i, '') : title || UNTITLED
  docName.classList.toggle('dirty', dirty)
  docName.title = dirty ? '저장하지 않은 변경 있음' : documentName()
  // Saved as it is now: when, small. Gone again with the next change.
  if (!saving) {
    if (autoSave) {
      // Saving by itself (web): the button always says how the song stands.
      const [state, label] =
        autoSaveFailed && dirty
          ? ['failed', '저장 안 됨']
          : dirty && edited
            ? ['saving', '저장 중…']
            : !dirty && file
              ? ['saved', '저장됨']
              : ['unsaved', '저장 전']
      savedAtLabel.hidden = false
      savedAtLabel.dataset.state = state
      savedAtLabel.textContent = label
      saveButton.title =
        state === 'failed'
          ? `${autoSaveFailed} 누르면 다시 저장해요.`
          : state === 'saved'
            ? `자동으로 저장됐어요${savedAt ? ` (${clock(savedAt)})` : ''}. 고치면 바로 저장돼요.`
            : state === 'unsaved'
              ? '고치면 내 곡 보관함에 자동으로 저장돼요. 지금 저장하려면 누르세요.'
              : '저장하고 있어요.'
      return
    }
    savedAtLabel.hidden = dirty || savedAt === null
    savedAtLabel.dataset.state = 'saved'
    savedAtLabel.title = ''
    if (savedAt) savedAtLabel.textContent = `저장됨 ${clock(savedAt)}`
  }
}

const savedAtLabel = $<HTMLElement>('saved-at')
const saveButton = document.querySelector<HTMLElement>('.toolbar [data-command="save"]')!
/** When the song was last saved in this session; null after opening another. */
let savedAt: Date | null = null
let saving = false
/** Why the last automatic save failed; empty when it did not. */
let autoSaveFailed = ''
// Saving by itself (web, 2026-12-07); the rest of it is with the file commands below.
const autoSave = platform.autoSave?.bind(platform)
/** Counts opened documents, so a save that ends after another song opened changes nothing. */
let openCount = 0
/** Typed in since it was opened: only then does it save by itself (not an untouched import). */
let edited = false
let autoTimer: number | undefined
let autoRun: Promise<boolean> | null = null
const clock = (d: Date): string =>
  `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`

const issueBadge = $<HTMLElement>('issue-badge')

/**
 * The badge goes to the problems one after another (1.8.2): phones have no status text and no
 * hover, so this is where they read what is wrong.
 */
function goToNextIssue(): void {
  const { diagnostics } = editor.parsed()
  if (!diagnostics.length) return
  const doc = editor.view.state.doc
  const at = (d: (typeof diagnostics)[number]): number =>
    doc.line(Math.min(d.line, doc.lines)).from + d.from
  const sorted = [...diagnostics].sort((a, b) => at(a) - at(b))
  const cursor = editor.view.state.selection.main.from
  const next = sorted.find((d) => at(d) > cursor) ?? sorted[0]
  const from = at(next)
  const to = Math.min(
    doc.line(Math.min(next.line, doc.lines)).to,
    from + Math.max(1, next.to - next.from)
  )
  showView('editor')
  editor.view.dispatch({ selection: { anchor: from, head: to }, scrollIntoView: true })
  editor.view.focus()
  const kind = next.severity === 'error' ? '오류' : '경고'
  const place = sorted.length > 1 ? ` (${sorted.indexOf(next) + 1}/${sorted.length})` : ''
  // The words themselves, not a line number: the editor hides the title and key lines.
  const words = doc.sliceString(from, to).trim()
  const fix = next.fix
  showNotice(
    `${kind}${place}: ${next.message}${words ? ` — ${words}` : ''}`,
    fix
      ? [
          {
            label: `고치기: ${fix.insert}`,
            primary: true,
            run: () => {
              const line = editor.view.state.doc.line(Math.min(next.line, doc.lines))
              editor.change({
                from: line.from + fix.from,
                to: line.from + fix.to,
                insert: fix.insert
              })
              editor.view.focus()
              // Straight on to the next problem, if any is left.
              if (!editor.parsed().diagnostics.length) return true
              goToNextIssue()
              return false
            }
          }
        ]
      : []
  )
}

issueBadge.addEventListener('click', goToNextIssue)
status.addEventListener('click', () => {
  if (status.classList.contains('has-issues')) goToNextIssue()
})
issueBadge.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault()
    goToNextIssue()
  }
})

/** Phones hide the status text, so a small badge by the song name counts problems (1.3). */
function showIssues(errors: number, warnings: number): void {
  issueBadge.hidden = errors + warnings === 0
  issueBadge.textContent = String(errors || warnings)
  issueBadge.classList.toggle('warning', errors === 0)
  issueBadge.title =
    [errors && `오류 ${errors}`, warnings && `경고 ${warnings}`].filter(Boolean).join(' · ') +
    ' — 눌러서 보기'
}

// --- preview -----------------------------------------------------------------

let renderTimer: number | undefined

function renderPreview(): void {
  const { document: doc, diagnostics } = editor.parsed()
  const theme = DEFAULT_THEME
  printed = printLayout(shownDocument(), theme.metrics, printOptions())
  pagesHost.innerHTML = renderPages(printed, theme, printOptions().booklet)
  syncHeaderFields(doc)
  showTransposition()
  fitPreview()
  const errors = diagnostics.filter((d) => d.severity === 'error').length
  const warnings = diagnostics.length - errors
  status.textContent = [errors && `오류 ${errors}`, warnings && `경고 ${warnings}`]
    .filter(Boolean)
    .join(' · ')
  status.classList.toggle('has-errors', errors > 0)
  // Wide screens: the count itself goes to the next problem, like the phone badge.
  status.classList.toggle('has-issues', diagnostics.length > 0)
  status.title = diagnostics.length ? '눌러서 보기' : ''
  showIssues(errors, warnings)
  reportState()
  // The sheet was drawn again: mark the cursor's bar on the new one.
  markedBar = null
  markCursorBar()
  printSettingsChanged()
}

/** The sheet as last drawn with the print settings. */
let printed: PrintLayout | null = null

/** How the print settings came out, for their panel. */
function printReport(): string {
  if (!printed) return ''
  const pages = printed.model.pages.length
  const fitted = printOptions().fitOnePage && Math.abs(printed.scale - printOptions().scale) > 0.001
  const sheets = printOptions().booklet ? ` · 종이 ${Math.ceil(pages / 2)}장` : ''
  return (
    `지금 ${pages}쪽${sheets}` +
    (fitted ? ` · 한 장에 맞춰 ${Math.round(printed.scale * 100)}%` : '') +
    (printOptions().fitOnePage && pages > 1 ? ' · 가장 작게 해도 한 장에 안 들어가요' : '')
  )
}

/** Scales the A4 pages down to the pane width (never up). */
function fitPreview(): void {
  const pages = preview.querySelector<HTMLElement>('.pages')
  if (!pages || preview.clientWidth === 0) return
  // A booklet spread is landscape A4.
  const paperWidth = printOptions().booklet ? 297 : DEFAULT_THEME.metrics.pageWidth
  const pageWidthPx = (paperWidth / 25.4) * 96
  const available = preview.clientWidth - 24
  pages.style.zoom = String(Math.min(1, available / pageWidthPx))
}
new ResizeObserver(fitPreview).observe(preview)

const editor = createEditor($('editor'), (changes) => {
  // Keep a transposed line range on the same lines while text around it changes.
  if (transposeScope) {
    transposeScope = changes
      ? { from: changes.mapPos(transposeScope.from, -1), to: changes.mapPos(transposeScope.to, 1) }
      : null
  }
  reportState()
  // Typing (not opening a file) keeps an unsaved copy on the device, and saves (web).
  if (changes) {
    edited = true
    keepDraftSoon()
    autoSaveSoon()
  }
  window.clearTimeout(renderTimer)
  renderTimer = window.setTimeout(renderPreview, 80)
})

// --- autosave: an unsaved copy on this device, offered back after a crash (1.5) -----------

let draftTimer: number | undefined

function keepDraftSoon(): void {
  window.clearTimeout(draftTimer)
  draftTimer = window.setTimeout(() => {
    if (isDirty()) keepDraft(editor.getText(), savedText, file)
    else dropDraft()
  }, 1500)
}

// Leaving the page (refresh, closed tab): keep the copy now, not 1.5 s later (1.7.3).
window.addEventListener('pagehide', () => {
  window.clearTimeout(draftTimer)
  if (isDirty()) keepDraft(editor.getText(), savedText, file)
})

/** The page was reloaded (F5, pull-to-refresh), not opened afresh. */
const reloaded = (): boolean =>
  (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)
    ?.type === 'reload'

/** After a refresh the song comes straight back; the bar offers to let it go instead. */
function restoreDraft(draft: Draft): void {
  load(draft.text, draft.file)
  savedText = draft.saved
  edited = true
  reportState()
  keepDraftSoon()
  autoSaveSoon()
  showNotice('새로고침 전에 쓰던 곡을 그대로 되살렸어요.', [
    {
      label: '버리기',
      run: () => {
        forgetDraft()
        load('', null)
      }
    }
  ])
}

function forgetDraft(): void {
  window.clearTimeout(draftTimer)
  dropDraft()
}

function offerDraft(draft: Draft): void {
  const name =
    draft.file?.name.replace(/\.chord$/i, '') ?? (readHeaderLine(draft.text, 'title') || UNTITLED)
  const when = new Date(draft.time)
  const time = `${when.getMonth() + 1}/${when.getDate()} ${String(when.getHours()).padStart(2, '0')}:${String(when.getMinutes()).padStart(2, '0')}`
  showNotice(`저장하지 않은 '${name}'(${time})이 남아 있어요.`, [
    {
      label: '되살리기',
      primary: true,
      run: async () => {
        if (!(await confirmDiscard())) return false
        load(draft.text, draft.file)
        savedText = draft.saved
        edited = true
        reportState()
        keepDraftSoon()
        autoSaveSoon()
        return true
      }
    },
    { label: '버리기', run: forgetDraft }
  ])
}

// --- narrow screens: editor / preview tabs -------------------------------------

function showView(view: 'editor' | 'preview'): void {
  // Switching tabs fades across (2026-12-07), where the browser can and motion is welcome.
  if (
    app.dataset.view !== view &&
    'startViewTransition' in document &&
    !matchMedia('(prefers-reduced-motion: reduce)').matches &&
    matchMedia('(max-width: 760px)').matches
  ) {
    document.startViewTransition(() => setView(view))
    return
  }
  setView(view)
}

function setView(view: 'editor' | 'preview'): void {
  app.dataset.view = view
  document.querySelectorAll<HTMLButtonElement>('.view-tabs [data-view]').forEach((tab) => {
    tab.setAttribute('aria-selected', String(tab.dataset.view === view))
  })
  // Touch screens wait for a tap (1.7.3): opening a song or closing the welcome help must not
  // bring up the keyboard over half the screen. A tap on a bar or the issue badge still does.
  if (view === 'editor' && matchMedia('(pointer: fine)').matches) editor.view.focus()
}

document.querySelectorAll<HTMLButtonElement>('.view-tabs [data-view]').forEach((tab) => {
  tab.addEventListener('click', () => showView(tab.dataset.view as 'editor' | 'preview'))
})

// --- sheet ↔ editor: a click on a bar goes to where it is typed; the cursor's bar is marked --

pagesHost.addEventListener('click', (e) => {
  const bar = (e.target as HTMLElement).closest<HTMLElement>('.bar[data-line]')
  if (!bar) return
  const doc = editor.view.state.doc
  const number = Number(bar.dataset.line)
  if (number < 1 || number > doc.lines) return
  const line = doc.line(number)
  // The bar's first chord: past the spaces after its barline.
  let column = Number(bar.dataset.from)
  const end = Number(bar.dataset.to)
  while (column < end && line.text[column] === ' ') column++
  const anchor = Math.min(line.to, line.from + column)
  showView('editor')
  editor.view.dispatch({ selection: { anchor }, scrollIntoView: true })
  editor.view.focus()
})

let markedBar: HTMLElement | null = null

/** Marks the bar the cursor is in, and keeps it in sight when the sheet is shown. */
function markCursorBar(): void {
  const doc = editor.view.state.doc
  const { from } = editor.selection()
  const line = doc.lineAt(from)
  const column = from - line.from
  let found: HTMLElement | null = null
  if (editor.view.hasFocus) {
    for (const bar of pagesHost.querySelectorAll<HTMLElement>(`.bar[data-line="${line.number}"]`)) {
      if (column >= Number(bar.dataset.from) && column <= Number(bar.dataset.to)) {
        found = bar
        break
      }
    }
  }
  if (found === markedBar && found?.isConnected) return
  markedBar?.classList.remove('cursor-bar')
  markedBar = found
  if (!found) return
  found.classList.add('cursor-bar')
  if (preview.offsetParent !== null) found.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}

editor.onUpdate(markCursorBar)
initStopTime(editor, $<HTMLButtonElement>('stop-toggle'), $('stop-panel'))

// --- file commands -----------------------------------------------------------

/** Opens a document. An imported result opens unsaved, with its original kept for review. */
function load(text: string, newFile: FileRef | null, imported: ImportSource | null = null): void {
  window.clearTimeout(autoTimer)
  openCount++
  edited = false
  rememberLastSong(newFile)
  autoSaveFailed = ''
  transposeTo = null
  transposeScope = null
  transposeField.value = ''
  file = newFile
  savedAt = null
  savedText = imported ? '' : text
  showImportSource(imported)
  editor.setText(text)
  reportState()
  showView('editor')
}

async function saveWith(write: typeof platform.saveFile): Promise<boolean> {
  const text = editor.getText()
  // Saving to Drive takes a moment: say so, then when it is done.
  saving = true
  savedAtLabel.textContent = '저장 중…'
  savedAtLabel.dataset.state = 'saving'
  savedAtLabel.hidden = false
  let saved: FileRef | null
  try {
    saved = await write(file, text)
  } finally {
    saving = false
    // Not "저장 중…" any more, also when the save failed.
    reportState()
  }
  if (!saved) return false
  file = saved
  savedText = text
  savedAt = new Date()
  reportState()
  forgetDraft()
  return true
}

// --- saving by itself (web, 2026-12-07): a moment after typing stops, with no name to ask ----

function autoSaveSoon(): void {
  if (!autoSave) return
  window.clearTimeout(autoTimer)
  autoTimer = window.setTimeout(() => void autoSaveNow(), 1200)
}

/** Saves now if there is something to save; true when it is all saved. */
async function autoSaveNow(): Promise<boolean> {
  window.clearTimeout(autoTimer)
  if (!autoSave) return !isDirty()
  while (autoRun) await autoRun
  if (!isDirty() || !edited) return !isDirty()
  const text = editor.getText()
  const which = openCount
  autoRun = (async () => {
    saving = true
    savedAtLabel.textContent = '저장 중…'
    savedAtLabel.dataset.state = 'saving'
    savedAtLabel.hidden = false
    try {
      const saved = await autoSave(file, text, savedText)
      if (which === openCount) {
        rememberLastSong(saved)
        file = saved
        savedText = text
        savedAt = new Date()
        autoSaveFailed = ''
        if (!isDirty()) forgetDraft()
      }
      return true
    } catch (error) {
      if (which === openCount)
        autoSaveFailed = error instanceof Error ? error.message : String(error)
      return false
    } finally {
      saving = false
      autoRun = null
      reportState()
    }
  })()
  const ok = await autoRun
  // Typed on while it saved: the rest goes in a moment.
  if (ok && isDirty()) autoSaveSoon()
  return ok && !isDirty()
}

// A phone switching apps or a closing tab: save what is waiting.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') void autoSaveNow()
})
// Saving by itself: the save button only says how it stands; a tap still saves now.
if (autoSave) document.body.classList.add('autosave')
// A song deleted in the list while it is open: it is not saved anywhere any more.
window.addEventListener(SONG_REMOVED, (e) => {
  // The open song deleted in the list: it closes, as it is gone.
  if (file && (e as CustomEvent<{ id: string }>).detail.id === file.id) {
    forgetDraft()
    load('', null)
  }
})

// The open song renamed in the list: keep saving it under its new name.
window.addEventListener(SONG_RENAMED, (e) => {
  const { from, to } = (e as CustomEvent<{ from: string; to: FileRef }>).detail
  if (file?.id !== from) return
  file = to
  rememberLastSong(to)
  reportState()
})

/** The song open last, from this browser's song list: it opens again next time (web). */
const LAST_SONG = 'chordash.lastSong'

function rememberLastSong(song: FileRef | null): void {
  if (!autoSave) return
  try {
    if (song?.id.startsWith('local:')) localStorage.setItem(LAST_SONG, JSON.stringify(song))
    else localStorage.removeItem(LAST_SONG)
  } catch {
    // Not remembered.
  }
}

/** Opens the song from last time, when nothing else is opening. */
async function reopenLastSong(): Promise<void> {
  let song: FileRef | null = null
  try {
    song = JSON.parse(localStorage.getItem(LAST_SONG) ?? 'null') as FileRef | null
  } catch {
    return
  }
  if (!song || isDirty() || file) return
  const text = await platform.readSong(song)
  if (text !== null && !isDirty() && !file) load(text, song)
}

const save = async (): Promise<boolean> =>
  autoSave && autoSaveFailed === ''
    ? (await autoSaveNow()) || saveWith(platform.saveFile)
    : saveWith(platform.saveFile)
const saveAs = (): Promise<boolean> => saveWith(platform.saveFileAs)

/** true when it is fine to replace or close the current document. */
async function confirmDiscard(): Promise<boolean> {
  if (!isDirty()) return true
  if (autoSave && edited && (await autoSaveNow())) return true
  const choice = await platform.confirmDiscard(documentName())
  if (choice === 'save') return save()
  if (choice === 'discard') forgetDraft()
  return choice === 'discard'
}

const commands: Record<string, () => Promise<unknown>> = {
  new: async () => {
    if (await confirmDiscard()) load('', null)
  },
  // One "열기" for everything (1.4): songs open as they are; other charts are converted.
  open: async () => {
    const opened = await platform.openFile()
    if (opened) await openResult(opened)
  },
  paste: async () => openPaste(),
  save,
  saveAs,
  exportPdf,
  template: async () => {
    const text = await chooseTemplate(editor.getText())
    if (text !== null && (await confirmDiscard())) load(text, null)
  },
  replace: async () => openChordReplace(editor),
  share: shareSong,
  exportJpg,
  toDegrees: async () => respell('degrees'),
  toNotes: async () => respell('notes'),
  palette: async () => openPalette(run),
  toggleChordKeyboard: async () => {
    const toggle = $<HTMLInputElement>('chord-keyboard-toggle')
    toggle.checked = !toggle.checked
    toggle.dispatchEvent(new Event('change'))
  },
  toggleHints: async () => setHints(hintsItem.getAttribute('aria-checked') !== 'true'),
  stage: async () => {
    const song = printLayout(shownDocument(), DEFAULT_THEME.metrics, printOptions())
    const title = editor.parsed().document.title || documentName().replace(/\.chord$/i, '')
    openStage([{ title, song }])
  },
  printSettings: async () => {
    showView('preview')
    openPrintSettings(renderPreview, printReport)
  },
  settings: openSettings,
  help: openHelp,
  about: openAbout,
  setlist: () => openSetlist(() => ({ file, dirty: isDirty() }))
}

/** What "열기" (or a dropped file) brought: a song opens, anything else is converted. */
async function openResult(opened: OpenResult): Promise<void> {
  if (opened.kind === 'paste') return openPaste()
  if (opened.kind === 'new') {
    await commands.new()
    return
  }
  if (opened.kind === 'song') {
    if (await confirmDiscard()) load(opened.text, opened.file)
    return
  }
  const { picked } = opened
  // A PDF that holds words (made by another app or site) reads without the AI (1.7).
  if (isPdf(picked) && (await importPdfText(picked))) return
  if (isChartFile(picked)) return importChart(picked)
  const { text, encoding } = decodeText(picked.data)
  await runImport(text, picked.file.name, encoding)
}

// --- drag and drop (1.7.1): a file dropped on the window opens like "열기" -------------------

const dropHint = $<HTMLElement>('drop-hint')
let dragDepth = 0
let nextDrop = 1

const carriesFiles = (e: DragEvent): boolean => e.dataTransfer?.types.includes('Files') ?? false

window.addEventListener('dragenter', (e) => {
  if (!carriesFiles(e)) return
  dragDepth++
  dropHint.hidden = false
})
window.addEventListener('dragleave', (e) => {
  if (!carriesFiles(e)) return
  dragDepth = Math.max(0, dragDepth - 1)
  if (dragDepth === 0) dropHint.hidden = true
})
// Without this the window would show the file itself instead of letting the app take it.
// Caught first (capture), so the editor does not paste a dropped file's text into the song.
window.addEventListener(
  'dragover',
  (e) => {
    if (!carriesFiles(e)) return
    e.preventDefault()
    e.stopPropagation()
    e.dataTransfer!.dropEffect = 'copy'
  },
  true
)
window.addEventListener(
  'drop',
  (e) => {
    if (!carriesFiles(e)) return
    e.preventDefault()
    e.stopPropagation()
    dragDepth = 0
    dropHint.hidden = true
    const [dropped] = e.dataTransfer!.files
    if (dropped) void openDropped(dropped).catch(fail)
  },
  true
)

async function openDropped(dropped: File): Promise<void> {
  if (/\.setlist$/i.test(dropped.name)) {
    window.alert('셋리스트 파일은 셋리스트 창의 "열기…"로 열어 주세요.')
    return
  }
  // Desktop: a song stays tied to its file, so saving writes it back (and it joins 최근 파일).
  const ref = platform.droppedFile?.(dropped)
  if (ref && /\.chord$/i.test(dropped.name) && platform.openRecent) {
    const opened = await platform.openRecent(ref)
    if (opened) return openResult(opened)
  }
  const data = new Uint8Array(await dropped.arrayBuffer())
  if (/\.chord$/i.test(dropped.name)) {
    // Web and phones cannot write back to a dropped file: it opens as a new, unsaved song.
    const { text } = decodeText(data)
    if (await confirmDiscard()) load(text, null)
    return
  }
  await openResult({
    kind: 'import',
    picked: { file: ref ?? { id: `drop:${nextDrop++}`, name: dropped.name }, data }
  })
}

// --- import: text from other formats → a new document; the original stays viewable -------

interface ImportSource {
  name: string
  /** The original text (text import). */
  text?: string
  /** The original pages as image URLs (image/PDF import). */
  images?: string[]
}

const importDialog = $<HTMLDialogElement>('import-dialog')
const importText_ = $<HTMLTextAreaElement>('import-text')
const previewSwitch = $<HTMLElement>('preview-switch')
const originalView = $<HTMLElement>('original')
const originalImages = $<HTMLElement>('original-images')
let importSource: ImportSource | null = null
const originalInfo = $<HTMLElement>('original-info')

/** Converts the text and opens the result, after asking about unsaved changes. */
async function runImport(
  text: string,
  name: string,
  encoding: TextEncodingName | null
): Promise<void> {
  const result = importText(text, name)
  if (result.format === 'unknown') {
    const notFound =
      '코드 악보로 보이는 줄을 찾지 못했어요. (코드 줄, 마디선 |, ChordPro 형식을 읽을 수 있어요.)'
    if (!platform.features.ai) {
      window.alert(notFound)
      return
    }
    const useAi = window.confirm(
      notFound + '\n\nAI에게 이 글을 읽혀 볼까요? 인터넷이 필요하고 API 요금이 나와요.'
    )
    if (useAi) {
      importDialog.close()
      openAiDialog({ name, text })
    }
    return
  }
  importDialog.close()
  if (!(await confirmDiscard())) return
  load(result.text, null, { name, text })
  const details = [IMPORT_FORMAT_LABELS[result.format]]
  if (encoding) details.push(ENCODING_LABELS[encoding])
  details.push(result.uncertain ? `확인 필요(?) ${result.uncertain}곳` : '확인 필요 없음')
  originalInfo.textContent = `${name} · ${details.join(' · ')}`
  status.textContent = `가져옴: ${details.join(' · ')}`
}

/** "복사한 악보 붙여넣기": a chart copied from the web, converted like a file. */
function openPaste(): void {
  importText_.value = ''
  importDialog.showModal()
}

$<HTMLButtonElement>('import-paste').addEventListener('click', () => {
  const text = importText_.value
  if (text.trim()) void runImport(text, '붙여넣은 글', null)
})

function showImportSource(source: ImportSource | null): void {
  importSource = source
  previewSwitch.hidden = !source
  originalView.textContent = source?.text ?? ''
  originalImages.replaceChildren(
    ...(source?.images ?? []).map((url, i) => {
      const img = document.createElement('img')
      img.src = url
      img.alt = `원본 ${i + 1}쪽`
      return img
    })
  )
  showOriginal(false)
}

function showOriginal(on: boolean): void {
  originalView.hidden = !on || !importSource?.text
  originalImages.hidden = !on || !importSource?.images
  pagesHost.hidden = on
  previewSwitch.querySelectorAll<HTMLButtonElement>('[data-show]').forEach((b) => {
    b.setAttribute('aria-pressed', String((b.dataset.show === 'original') === on))
  })
}

previewSwitch.querySelectorAll<HTMLButtonElement>('[data-show]').forEach((b) => {
  b.addEventListener('click', () => showOriginal(b.dataset.show === 'original'))
})

// --- image/PDF import: page images → the AI → a new document to review ---------------------

/** What the AI is asked to read: page images, or a text the rules could not read. */
interface AiJob {
  name: string
  pages?: ChartPage[]
  text?: string
}

const aiDialog = $<HTMLDialogElement>('ai-dialog')
const aiSummary = $<HTMLElement>('ai-summary')
const aiPages = $<HTMLElement>('ai-pages')
const aiMessage = $<HTMLElement>('ai-message')
const aiSend = $<HTMLButtonElement>('ai-send')
const aiCancel = $<HTMLButtonElement>('ai-cancel')
let aiJob: AiJob | null = null
let aiBusy = false

function aiSay(message: string, isError = false): void {
  aiMessage.hidden = !message
  aiMessage.textContent = message
  aiMessage.classList.toggle('is-error', isError)
}

const checkedPages = (): ChartPage[] =>
  (aiJob?.pages ?? []).filter(
    (_, i) => aiPages.querySelector<HTMLInputElement>(`input[data-page="${i}"]`)?.checked
  )

/** Updates the send button: it opens the settings while there is no API key. */
async function refreshAiSend(): Promise<void> {
  if (!aiJob) return
  if (!(await platform.hasApiKey())) {
    aiSend.textContent = '설정 열기'
    aiSend.dataset.action = 'settings'
    aiSend.disabled = false
    aiSay('API 키가 없어요. 설정에서 Anthropic API 키를 넣은 뒤 보내 주세요.', true)
    return
  }
  aiSend.dataset.action = 'send'
  const count = checkedPages().length
  aiSend.textContent = aiJob.pages ? `${count}쪽 보내기` : '보내기'
  aiSend.disabled = !!aiJob.pages && count === 0
  aiSay('')
}

function setAiBusy(busy: boolean): void {
  aiBusy = busy
  aiCancel.textContent = busy ? '멈추기' : '취소'
  aiPages.querySelectorAll('input').forEach((box) => (box.disabled = busy))
  if (busy) {
    aiSend.disabled = true
    aiSend.textContent = '읽는 중…'
  }
}

function openAiDialog(job: AiJob): void {
  aiJob = job
  const model = modelName(recognizeModel())
  aiSummary.textContent = job.pages
    ? `체크한 쪽을 Anthropic 서버로 보내서 AI(${model})가 읽어요. 인터넷이 필요하고, 쓴 만큼 API 요금이 나와요.`
    : `이 글(${job.text?.length ?? 0}자)을 Anthropic 서버로 보내서 AI(${model})가 읽어요. 인터넷이 필요하고, 쓴 만큼 API 요금이 나와요.`
  aiPages.replaceChildren(
    ...(job.pages ?? []).map((page, i) => {
      const label = document.createElement('label')
      label.className = 'ai-page'
      label.innerHTML = `<img alt=""><span><input type="checkbox" checked data-page="${i}"> ${i + 1}쪽</span>`
      label.querySelector('img')!.src = page.url
      return label
    })
  )
  setAiBusy(false)
  if (!aiDialog.open) aiDialog.showModal()
  void refreshAiSend()
}

aiPages.addEventListener('change', () => void refreshAiSend())

async function sendToAi(): Promise<void> {
  const job = aiJob
  if (!job) return
  const pages = job.pages ? checkedPages() : []
  // Ask before paying for an answer that would then be thrown away.
  if (!(await confirmDiscard())) return
  const model = recognizeModel()
  setAiBusy(true)
  aiSay('AI가 악보를 읽고 있어요. 보통 30초~2분쯤 걸려요.')
  const result = await platform.recognize({
    model,
    system: RECOGNIZE_SYSTEM_PROMPT,
    images: pages.map((page) => page.image),
    prompt: job.pages
      ? recognizeImagesPrompt(job.name, pages.length)
      : recognizeTextPrompt(job.name, job.text ?? '')
  })
  setAiBusy(false)
  if (!result.ok) {
    await refreshAiSend()
    aiSay(recognizeErrorMessage(result.failure), result.failure.kind !== 'cancelled')
    return
  }
  let text = cleanRecognizedText(result.text)
  if (result.truncated)
    text += '// ? AI의 답이 길이 제한에서 끊겼어요. 끝부분을 원본과 비교해 주세요.\n'
  aiDialog.close()
  load(text, null, {
    name: job.name,
    images: job.pages && pages.map((page) => page.url),
    text: job.text
  })
  const uncertain = countUncertain(editor.parsed().document)
  const details = [
    `AI(${modelName(model)})`,
    ...(job.pages ? [`${pages.length}쪽`] : []),
    uncertain ? `확인 필요(?) ${uncertain}곳` : '확인 필요 없음'
  ]
  originalInfo.textContent = `${job.name} · ${details.join(' · ')}`
  status.textContent = `가져옴: ${details.join(' · ')}`
}

aiSend.addEventListener('click', async () => {
  if (aiSend.dataset.action === 'settings') {
    await openSettings()
    await refreshAiSend()
  } else void sendToAi()
})

aiCancel.addEventListener('click', () => {
  if (aiBusy) platform.cancelRecognize()
  else aiDialog.close()
})

// Esc while the AI is reading stops the request instead of hiding it.
aiDialog.addEventListener('cancel', (e) => {
  if (!aiBusy) return
  e.preventDefault()
  platform.cancelRecognize()
})

aiDialog.addEventListener('close', () => {
  aiJob = null
  aiPages.replaceChildren()
})

/** The words of a text PDF through the text importer. false when it has none (a scan). */
async function importPdfText(picked: ImportedFile): Promise<boolean> {
  status.textContent = 'PDF에서 글자를 읽는 중…'
  const text = pdfPagesToText(await pdfTextItems(picked))
  status.textContent = ''
  if (text.replace(/\s/g, '').length < 4) {
    pdfProblem = '이 PDF에는 글자가 없어요(사진이나 스캔으로 만든 PDF).'
    return false
  }
  // Words, but no chord chart in them (e.g. notation with only a title): the AI reads the pages.
  if (importText(text, picked.file.name).format === 'unknown') {
    pdfProblem = '이 PDF의 글자에서 코드 악보를 찾지 못했어요(오선 악보 등).'
    return false
  }
  await runImport(text, picked.file.name, null)
  return true
}

/** Why a PDF goes to the AI, for the message where there is none. */
let pdfProblem = ''

/** A photo or PDF of a chart: page images → the AI dialog. */
async function importChart(picked: ImportedFile): Promise<void> {
  if (!platform.features.ai) {
    window.alert(
      isPdf(picked)
        ? `${pdfProblem} 데스크톱·안드로이드 앱에서 AI로 그림을 읽을 수 있어요.`
        : '악보 사진은 데스크톱·안드로이드 앱에서 AI로 읽을 수 있어요.'
    )
    return
  }
  aiJob = null
  aiSummary.textContent = `${picked.file.name}: 쪽 그림을 만드는 중…`
  aiPages.replaceChildren()
  aiSay('')
  aiSend.disabled = true
  aiDialog.showModal()
  try {
    const { pages, total } = await chartPages(picked, MAX_RECOGNIZE_PAGES)
    openAiDialog({ name: picked.file.name, pages })
    if (total > pages.length)
      aiSummary.textContent += ` (전체 ${total}쪽 중 앞 ${pages.length}쪽만 보낼 수 있어요.)`
  } catch (error) {
    aiSay(error instanceof Error ? error.message : String(error), true)
  }
}

/** PDF of the current pages; warns first about errors and `?` marks. */
async function exportPdf(): Promise<void> {
  const { document: doc, diagnostics } = editor.parsed()
  const errors = diagnostics.filter((d) => d.severity === 'error').length
  const uncertain = countUncertain(doc)
  if (errors + uncertain > 0) {
    const problems = [errors && `오류 ${errors}개`, uncertain && `확인 필요(?) ${uncertain}개`]
      .filter(Boolean)
      .join(', ')
    if (!window.confirm(`${problems}가 있어요. 그래도 PDF로 내보낼까요?`)) return
  }
  const title = doc.title || documentName().replace(/\.chord$/i, '')
  const theme = DEFAULT_THEME
  const song = printLayout(shownDocument(), theme.metrics, printOptions())
  const html = await buildPrintDocument(song, theme, title, printOptions().booklet)
  const saved = await platform.exportPdf(html, fileNameFor(title, '.pdf'))
  if (saved) status.textContent = `PDF 저장: ${saved.name}`
}

// --- JPG and sending (1.7.3) ---------------------------------------------------------------

/** The song's name for files made from it. */
const songName = (): string =>
  editor.parsed().document.title || documentName().replace(/\.chord$/i, '') || UNTITLED

/** The sheet as it prints now (print settings, transposition), as page HTML. */
function printedPagesHtml(): string {
  const song = printLayout(shownDocument(), DEFAULT_THEME.metrics, printOptions())
  return renderPages(song, DEFAULT_THEME, printOptions().booklet)
}

/** "JPG": the sheet as one picture (pages one under the other), saved like a file. */
async function exportJpg(): Promise<void> {
  status.textContent = 'JPG 만드는 중…'
  const jpeg = await stackedJpeg(await sheetPictures(printedPagesHtml()))
  const saved = await platform.saveExport(fileNameFor(songName(), '.jpg'), jpeg, 'image/jpeg')
  status.textContent = saved ? `JPG 저장: ${saved.name}` : ''
}

type ShareKind = 'link' | 'pdf' | 'jpg' | 'txt'

/** Sends the song as a link, a PDF, a JPG or its text. */
async function shareAs(kind: ShareKind): Promise<void> {
  if (kind === 'link') return shareSong()
  if (!editor.getText().trim()) return void showNotice('보낼 곡이 비어 있어요.', [])
  const name = songName()
  showNotice(`${kind.toUpperCase()} 만드는 중…`, [])
  let data: Uint8Array
  let mime: string
  if (kind === 'txt') {
    data = new TextEncoder().encode(editor.getText())
    mime = 'text/plain'
  } else if (kind === 'jpg') {
    data = await stackedJpeg(await sheetPictures(printedPagesHtml()))
    mime = 'image/jpeg'
  } else {
    // A real PDF where the app can make one (desktop); elsewhere one made of page pictures.
    const song = printLayout(shownDocument(), DEFAULT_THEME.metrics, printOptions())
    data = platform.pdfBytes
      ? await platform.pdfBytes(
          await buildPrintDocument(song, DEFAULT_THEME, name, printOptions().booklet)
        )
      : jpegsToPdf(await sheetPictures(printedPagesHtml()))
    mime = 'application/pdf'
  }
  // A title like "AC/DC" would otherwise name a folder, not a file.
  const fileName = fileNameFor(name, `.${kind}`)
  const outcome = await platform.shareFile(fileName, data, mime, name)
  if (outcome === 'shown')
    showNotice(
      `보낼 파일을 만들었어요(${fileName}). 열린 폴더에서 카톡·메일 창으로 끌어다 놓으세요.`,
      []
    )
  else if (outcome === 'downloaded')
    showNotice(`${fileName}을(를) 내려받았어요. 카톡·메일에 첨부해 보내세요.`, [])
  else hideNotice()
}

const shareMenu = $<HTMLElement>('share-menu')
const shareButton = $<HTMLButtonElement>('share-button')

function closeShareMenu(): void {
  shareMenu.hidden = true
  shareButton.setAttribute('aria-expanded', 'false')
}

shareButton.addEventListener('click', (e) => {
  e.stopPropagation()
  const open = shareMenu.hidden
  shareMenu.hidden = !open
  shareButton.setAttribute('aria-expanded', String(open))
  if (open) shareMenu.querySelector<HTMLElement>('[role=menuitem]')?.focus()
})
shareMenu.querySelectorAll<HTMLButtonElement>('[data-share]').forEach((item) => {
  item.addEventListener('click', () => {
    closeShareMenu()
    shareAs(item.dataset.share as ShareKind).catch(fail)
  })
})
document.addEventListener('click', (e) => {
  if (!shareMenu.hidden && !shareMenu.contains(e.target as Node)) closeShareMenu()
})
shareMenu.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    closeShareMenu()
    shareButton.focus()
  }
})

// --- header fields (title / key / theme) mirror the header lines of the file ------------

/** Shows the header values as typed; a field being typed in is left alone. */
function syncHeaderFields(doc: ChordDocument): void {
  if (document.activeElement !== titleField) titleField.value = doc.title ?? ''
  const typedKey = readHeaderLine(editor.getText(), 'key') ?? ''
  if (document.activeElement !== keyField) keyField.value = typedKey
  showKeyReading(typedKey)
}

/** "C 단조" beside the key field, so a loosely typed key (`c-`) can be checked at a glance. */
function showKeyReading(typed: string): void {
  const key = typed ? parseKey(typed) : null
  keyReading.textContent = key
    ? `${formatNote(key.tonic)} ${key.minor ? '단조' : '장조'}`
    : typed
      ? '알 수 없는 키'
      : ''
  keyReading.classList.toggle('bad', Boolean(typed) && !key)
}

titleField.addEventListener('input', () => {
  editor.change(setHeaderLine(editor.getText(), 'title', titleField.value.trim() || null))
})
keyField.addEventListener('input', () => {
  editor.change(setHeaderLine(editor.getText(), 'key', keyField.value.trim() || null))
})
for (const field of [titleField, keyField]) {
  field.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') editor.view.focus()
  })
}

// --- transposition: the sheet in another key; the text changes only on "원본에 적용" ---------

const transposeField = $<HTMLInputElement>('transpose-key')
const transposeReading = $<HTMLElement>('transpose-reading')
const transposeApply = $<HTMLButtonElement>('transpose-apply')
const transposeCancel = $<HTMLButtonElement>('transpose-cancel')

/** Target key, or null when the sheet shows the song as written. */
let transposeTo: Key | null = null
/** Document offsets of the selected lines it applies to; null = the whole song. */
let transposeScope: { from: number; to: number } | null = null

function scopeLines(): LineRange | null {
  if (!transposeScope) return null
  const doc = editor.view.state.doc
  return { from: doc.lineAt(transposeScope.from).number, to: doc.lineAt(transposeScope.to).number }
}

/** What the preview and PDF show: the song, transposed if a target key is set. */
function shownDocument(): ChordDocument {
  const { document: doc } = editor.parsed()
  if (!transposeTo || !doc.key) return doc
  return transposeDocument(doc, intervalBetween(doc.key, transposeTo), scopeLines())
}

function showTransposition(): void {
  const songKey = editor.parsed().document.key
  const active = transposeTo !== null
  transposeApply.hidden = transposeCancel.hidden = !active || !songKey
  if (!active) {
    transposeReading.textContent = ''
  } else if (!songKey) {
    transposeReading.textContent = '곡에 key:가 있어야 조옮김할 수 있어요'
  } else {
    const steps = semitonesBetween(songKey, transposeTo!)
    const lines = scopeLines()
    transposeReading.textContent =
      `${formatNote(songKey.tonic)} → ${formatNote(transposeTo!.tonic)} (${steps > 0 ? '+' : ''}${steps}) · ` +
      (lines ? `${lines.from}~${lines.to}줄만` : '전체')
  }
  transposeReading.classList.toggle('bad', active && !songKey)
  preview.classList.toggle('transposed', active && Boolean(songKey))
}

/** Starts or changes the transposition. A selection in the editor, if any, becomes its range. */
function setTransposition(to: Key | null): void {
  const songKey = editor.parsed().document.key
  if (to && songKey && isUnison(intervalBetween(songKey, to)) && !transposeScope) to = null
  if (to && !transposeTo) {
    const { from, to: end } = editor.selection()
    transposeScope = from === end ? null : { from, to: end }
  }
  transposeTo = to
  if (!to) transposeScope = null
  renderPreview()
}

transposeField.addEventListener('input', () => {
  const typed = transposeField.value.trim()
  const key = typed ? parseKey(typed) : null
  if (typed && !key) {
    transposeReading.textContent = '알 수 없는 키'
    transposeReading.classList.add('bad')
    return
  }
  setTransposition(key)
})

function step(semitones: number): void {
  const songKey = editor.parsed().document.key
  const base = transposeTo ?? songKey
  if (!base) {
    transposeReading.textContent = '곡에 key:가 있어야 조옮김할 수 있어요'
    transposeReading.classList.add('bad')
    return
  }
  const next = keyBySemitones(base, semitones)
  transposeField.value = keyText(next)
  setTransposition(next)
  if (!transposeTo) transposeField.value = ''
}
$<HTMLButtonElement>('transpose-down').addEventListener('click', () => step(-1))
$<HTMLButtonElement>('transpose-up').addEventListener('click', () => step(1))

function cancelTransposition(): void {
  transposeField.value = ''
  setTransposition(null)
}
transposeCancel.addEventListener('click', cancelTransposition)

/** Writes the transposition into the text (roots, basses and key lines), then shows it as written. */
transposeApply.addEventListener('click', () => {
  const { document: doc } = editor.parsed()
  if (!transposeTo || !doc.key) return
  const edits = transpositionEdits(
    editor.getText(),
    doc,
    intervalBetween(doc.key, transposeTo),
    scopeLines()
  )
  cancelTransposition()
  editor.change(edits)
})

// --- chord spelling: note names ↔ degrees, written into the text -------------------------

const spellingReading = $<HTMLElement>('spelling-reading')
let spellingTimer: number | undefined

function sayAboutSpelling(message: string, bad = false): void {
  spellingReading.textContent = message
  spellingReading.classList.toggle('bad', bad)
  window.clearTimeout(spellingTimer)
  spellingTimer = window.setTimeout(() => (spellingReading.textContent = ''), 5000)
}

/** Rewrites chords on the selected lines (or the whole song) as degrees or note names. */
function respell(to: ChordSpelling): void {
  if (transposeTo) {
    sayAboutSpelling('조옮김을 먼저 적용하거나 취소해 주세요', true)
    return
  }
  const { from, to: end } = editor.selection()
  const lines = editor.view.state.doc
  const range =
    from === end ? null : { from: lines.lineAt(from).number, to: lines.lineAt(end).number }
  const { edits, changed, withoutKey } = spellingEdits(
    editor.getText(),
    editor.parsed().document,
    to,
    range
  )
  if (edits.length) editor.change(edits)
  const where = range ? `${range.from}~${range.to}줄` : '전체'
  const done = changed ? `${where}: 코드 ${changed}개를 바꿨어요` : `${where}: 바꿀 코드가 없어요`
  sayAboutSpelling(
    withoutKey ? `${done} · key:가 없어서 못 바꾼 코드 ${withoutKey}개` : done,
    withoutKey > 0
  )
}

// --- print preview: shown beside the editor on wide screens, can be hidden ---------------

const previewToggle = $<HTMLButtonElement>('toggle-preview')
const PREVIEW_KEY = 'chordash.previewHidden'

function setPreviewHidden(hidden: boolean): void {
  app.classList.toggle('preview-hidden', hidden)
  previewToggle.setAttribute('aria-pressed', String(!hidden))
  try {
    localStorage.setItem(PREVIEW_KEY, hidden ? '1' : '0')
  } catch {
    // Remembering the choice is only a convenience.
  }
}

previewToggle.addEventListener('click', () => {
  setPreviewHidden(!app.classList.contains('preview-hidden'))
})
try {
  setPreviewHidden(localStorage.getItem(PREVIEW_KEY) === '1')
} catch {
  setPreviewHidden(false)
}

/** Runs a toolbar command; failures are shown in the status area instead of disappearing. */
function run(command: string): void {
  commands[command]().catch(fail)
}

function fail(error: unknown): void {
  console.error(error)
  status.textContent = `실패: ${error instanceof Error ? error.message : String(error)}`
  status.classList.add('has-errors')
}

document.querySelectorAll<HTMLButtonElement>('[data-command]').forEach((button) => {
  button.addEventListener('click', () => {
    closeMenu()
    run(button.dataset.command!)
  })
})

// --- ⋯ menu ------------------------------------------------------------------------------

const menu = $<HTMLElement>('menu')
const menuButton = $<HTMLButtonElement>('menu-button')

function closeMenu(): void {
  menu.hidden = true
  menuButton.setAttribute('aria-expanded', 'false')
}

menuButton.addEventListener('click', async (e) => {
  e.stopPropagation()
  const open = menu.hidden
  if (open) await showRecent()
  menu.hidden = !open
  menuButton.setAttribute('aria-expanded', String(open))
  if (open) menu.querySelector<HTMLElement>('[role=menuitem]:not([hidden])')?.focus()
})

// Desktop: the songs opened or saved lately, at the top of the menu (1.5).
const recentBox = $<HTMLElement>('recent-files')

async function showRecent(): Promise<void> {
  if (!platform.recentFiles) return
  const files = (await platform.recentFiles()).filter((f) => f.id !== file?.id).slice(0, 6)
  const title = document.createElement('div')
  title.className = 'menu-title'
  title.textContent = '최근 파일'
  const items = files.map((recent) => {
    const item = document.createElement('button')
    item.setAttribute('role', 'menuitem')
    item.title = recent.id
    const icon = document.createElement('span')
    icon.className = 'icon'
    icon.dataset.icon = 'clock'
    item.append(icon, recent.name.replace(/\.chord$/i, ''))
    item.addEventListener('click', () => {
      closeMenu()
      openRecent(recent).catch(fail)
    })
    return item
  })
  recentBox.replaceChildren(title, ...items, document.createElement('hr'))
  installIcons(recentBox)
  recentBox.hidden = files.length === 0
}

async function openRecent(recent: FileRef): Promise<void> {
  const opened = await platform.openRecent?.(recent)
  if (!opened) {
    window.alert(`'${recent.name}'을(를) 찾을 수 없어요. 옮겨졌거나 지워졌을 수 있어요.`)
    return
  }
  if (opened.kind === 'song' && (await confirmDiscard())) load(opened.text, opened.file)
}
document.addEventListener('click', (e) => {
  if (!menu.hidden && !menu.contains(e.target as Node)) closeMenu()
})
menu.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    closeMenu()
    menuButton.focus()
  }
})
menu.querySelectorAll('a').forEach((link) => link.addEventListener('click', closeMenu))

// --- about ---------------------------------------------------------------------------------

const aboutDialog = $<HTMLDialogElement>('about-dialog')
$<HTMLElement>('about-version').textContent = `버전 ${APP_VERSION}`
if (DONATE_URL) {
  $<HTMLElement>('about-donate').hidden = false
  $<HTMLAnchorElement>('about-donate-link').href = DONATE_URL
}

async function openAbout(): Promise<void> {
  aboutDialog.showModal()
}

// Keyboard shortcuts (desktop, or Android with a hardware keyboard); ⌘ on a Mac.
const mac = isMac()
if (mac) showMacKeys()
window.addEventListener(
  'keydown',
  (e) => {
    if (e.key === 'F5') {
      e.preventDefault()
      run('stage')
      return
    }
    if (e.key === 'F1') {
      e.preventDefault()
      run('help')
      return
    }
    if (zoomKey(e)) {
      e.preventDefault()
      return
    }
    const command = shortcutCommand(e, mac)
    if (!command) return
    e.preventDefault()
    run(command)
  },
  { capture: true }
)

platform.onBeforeClose(confirmDiscard)

installChordKeyboard(editor, () => editor.parsed().document.key)
installSheetDrag()
// Phones: the chord keyboard switch is in the ⋯ menu too (the toolbar is one line).
const keyboardToggle = $<HTMLInputElement>('chord-keyboard-toggle')
const keyboardItem = $<HTMLElement>('chord-keyboard-item')
const showKeyboardSwitch = (): void =>
  keyboardItem.setAttribute('aria-checked', String(keyboardToggle.checked))
keyboardToggle.addEventListener('change', showKeyboardSwitch)
showKeyboardSwitch()
if (platform.account) installAccount(platform.account)
if (platform.updates) {
  // Leaving for the new version: unsaved changes are saved, or let go on purpose.
  installUpdateCheck(platform.updates, async () => {
    if (!(await confirmDiscard())) return false
    savedText = editor.getText()
    reportState()
    return true
  })
  const box = $<HTMLElement>('about-update')
  const said = $<HTMLElement>('about-update-status')
  box.hidden = false
  $<HTMLButtonElement>('about-update-check').addEventListener('click', async () => {
    said.textContent = '확인하는 중…'
    said.textContent = await checkForUpdate()
  })
}

// 코드 풀이 on or off, from the ⋯ menu; remembered on this device.
const HINTS = 'chordash.hints'
const hintsItem = $<HTMLButtonElement>('hints-item')

function setHints(on: boolean): void {
  editor.setHints(on)
  hintsItem.setAttribute('aria-checked', String(on))
  try {
    localStorage.setItem(HINTS, on ? '1' : '0')
  } catch {
    // For this visit only.
  }
}

try {
  setHints(localStorage.getItem(HINTS) !== '0')
} catch {
  setHints(true)
}

// --- share links (1.6): the song inside a chordash.app address ---------------------------

async function shareSong(): Promise<void> {
  const text = editor.getText()
  if (!text.trim()) return void showNotice('공유할 곡이 비어 있어요.', [])
  const link = await shareLink(text)
  const title = editor.parsed().document.title || documentName().replace(/\.chord$/i, '')
  // Phones: the system share sheet (KakaoTalk, messages, …).
  if (platform.shareUrl) return platform.shareUrl(link, title)
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {
    try {
      await navigator.share({ title, url: link })
    } catch {
      // Closed without sharing.
    }
    return
  }
  await navigator.clipboard.writeText(link)
  showNotice(
    '곡 링크를 복사했어요. 카톡·메일에 붙여 넣어 보내면, 받은 사람은 눌러서 chordash.app에서 바로 열어요.',
    []
  )
}

/** A link with a song in it (web): opens it as a new, unsaved song. true when there was one. */
async function openSharedLink(): Promise<boolean> {
  const text = await readShareLink(location.hash)
  if (text === null) return false
  history.replaceState(null, '', location.pathname + location.search)
  if (!(await confirmDiscard())) return true
  load(text, null)
  // Not saved anywhere yet: leaving warns, like any unsaved song.
  savedText = ''
  reportState()
  showNotice('링크로 받은 곡이에요. 저장하면 내 곡으로 남아요.', [
    { label: '저장', primary: true, run: () => save() }
  ])
  return true
}

window.addEventListener('hashchange', () => void openSharedLink().catch(fail))

// The first time the app opens, it shows the example song; after that, an empty page.
const SEEN_EXAMPLE = 'chordash.seenExample'
let firstRun = false
try {
  firstRun = !localStorage.getItem(SEEN_EXAMPLE)
  localStorage.setItem(SEEN_EXAMPLE, '1')
} catch {
  // No storage: start empty.
}
// Read before anything is opened: opening must not replace the copy it offers back.
const draft = readDraft()
// Read before load() forgets it.
let lastSong: string | null = null
try {
  lastSong = localStorage.getItem(LAST_SONG)
} catch {
  // No storage.
}
load(firstRun ? exampleSong : '', null)
if (lastSong) localStorage.setItem(LAST_SONG, lastSong)
if (draft && draft.text !== editor.getText()) {
  if (reloaded()) restoreDraft(draft)
  else offerDraft(draft)
}
installEditorZoom($('editor'))
renderPreview()
// A song link opened the app: that song, not the welcome. The first time otherwise, the key
// sheet comes first (the example song is already behind it).
/** Ready to type: the cursor blinks in the editor (1.7.3). Touch screens wait for a tap. */
const focusEditor = (): void => {
  if (matchMedia('(pointer: fine)').matches) editor.view.focus()
}
void openSharedLink()
  .then(async (shared) => {
    if (firstRun && !shared) await openHelp()
    // Back where it was: the song open last time (web), unless a link or a draft came first.
    else if (!shared && !draft) await reopenLastSong()
    focusEditor()
  })
  .catch(fail)
