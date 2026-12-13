// Page model → HTML. The preview and the PDF use this same HTML.

import {
  chordParts,
  layout,
  parse,
  type Bar,
  type Chord,
  type ChordItem,
  type LayoutMetrics,
  type PageBlock,
  type Part,
  type PrintLayout,
  type RowBlock,
  type Theme
} from '../../core'
import { embeddedFontCss } from './fonts'
import previewCss from './preview.css?inline'

const escapeHtml = (text: string): string =>
  text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

/** ♯/♭ get their own span so the theme can size and space them. */
const withAccidentals = (text: string): string =>
  escapeHtml(text).replace(
    /[♯♭]/g,
    (a) => `<span class="acc ${a === '♭' ? 'flat' : 'sharp'}">${a}</span>`
  )

/** The parts of a chord as the theme draws them; shared by the pages and the editor. */
export function chordInnerHtml(chord: Chord, theme: Theme): string {
  const p = chordParts(chord, theme.chord)
  return (
    `<span class="root">${withAccidentals(p.root)}</span>` +
    (p.inline ? `<span class="inline">${escapeHtml(p.inline)}</span>` : '') +
    (p.sup ? `<sup>${withAccidentals(p.sup)}</sup>` : '') +
    (p.bass ? `<span class="bass">${withAccidentals(p.bass)}</span>` : '')
  )
}

/** A chord with its marks: `'` breath (V), `*` accent (>), `?` needs checking, `nc` → N.C. */
function chordHtml(item: ChordItem, theme: Theme): string {
  const classes = ['chord']
  let body: string
  if (item.noChord) {
    classes.push('no-chord')
    body = 'N.C.'
  } else if (!item.chord) {
    classes.push('chord-error')
    body = escapeHtml(item.source)
  } else {
    body = chordInnerHtml(item.chord, theme)
  }
  if (item.uncertain) classes.push('uncertain')
  const marks =
    (item.breath ? '<span class="breath" title="브레스">V</span>' : '') +
    (item.accent ? '<span class="accent" title="악센트">&gt;</span>' : '')
  return `<span class="${classes.join(' ')}">${marks}${body}</span>`
}

type BarlineKind = 'plain' | 'final' | 'double' | 'repeat-start' | 'repeat-end' | 'none'

/**
 * Each bar draws its left barline, plus its right one when it is the last bar or the right side
 * is special (final, repeat end). A bar after a final or repeat end leaves its left side to it.
 */
/** Chord text size on the page (preview.css `.chord`). */
const CHORD_MM = 6.2
/** Room a bar keeps for its padding and barlines. */
const BAR_SPARE_MM = 5
/** Long chords never shrink below this share of the normal size. */
const MIN_FIT = 0.5

/** About how wide the drawn chords are, in em — narrow and small signs counted as less. */
function chordsWidthEm(html: string): number {
  const marks = /<span class="(?:breath|accent)"[^>]*>[^<]*<\/span>/g
  const supers = /<sup>([^<]*)<\/sup>/g
  const withoutMarks = html.replace(marks, '')
  // Superscripts are drawn smaller.
  let em = 0
  for (const m of withoutMarks.matchAll(supers)) em += m[1].length * 0.36
  const text = withoutMarks.replace(supers, '').replace(/<[^>]+>/g, '')
  for (const ch of text) em += /[1il()/.\s]/.test(ch) ? 0.34 : /[♭♯]/.test(ch) ? 0.5 : 0.62
  return em
}

function barHtml(
  bar: Bar,
  index: number,
  bars: Bar[],
  line: number,
  theme: Theme,
  widthMm: number
): string {
  const previous = index > 0 ? bars[index - 1] : null
  const left: BarlineKind = bar.repeatStart
    ? 'repeat-start'
    : previous && (previous.final || previous.repeatEnd || previous.double)
      ? 'none'
      : 'plain'
  const right: BarlineKind = bar.final
    ? 'final'
    : bar.repeatEnd
      ? 'repeat-end'
      : bar.double
        ? 'double'
        : index === bars.length - 1
          ? 'plain'
          : 'none'
  const dots =
    (bar.repeatStart ? '<span class="dots start"></span>' : '') +
    (bar.repeatEnd ? '<span class="dots end"></span>' : '')
  // Where the bar is typed, so a click on the sheet can go there (1.5).
  const at = `data-line="${line}" data-from="${bar.from}" data-to="${bar.to}"`
  if (bar.rhythm) {
    return `<div class="bar has-rhythm" data-left="${left}" data-right="${right}" ${at}>${dots}${rhythmHtml(bar, theme)}</div>`
  }
  if (bar.simile) {
    // `%`: the one-bar repeat sign — a slash between two dots, drawn with borders (prints anywhere).
    const sign =
      '<span class="simile" title="앞 마디 반복"><span class="simile-dot"></span><span class="simile-slash"></span><span class="simile-dot"></span></span>'
    return `<div class="bar is-simile" data-left="${left}" data-right="${right}" ${at}>${dots}${sign}</div>`
  }
  // An empty beat takes a chord's room with nothing in it.
  const chords = bar.chords
    .map((c) => '<span class="chord rest"></span>'.repeat(c.restsBefore ?? 0) + chordHtml(c, theme))
    .join('')
  // Chords longer than their bar shrink to fit it, instead of running over the next barline.
  const needed = (chordsWidthEm(chords) + 0.3 * bar.chords.length) * CHORD_MM
  const room = widthMm - BAR_SPARE_MM
  const fit = needed > room ? Math.max(MIN_FIT, room / needed) : 1
  const style = fit < 1 ? ` style="--fit:${fit.toFixed(3)}"` : ''
  return `<div class="bar" data-left="${left}" data-right="${right}" ${at}${style}>${dots}${chords}</div>`
}

/**
 * Stop time (1.8.1): a ruler of a tick per step (longer on the beats) along the bottom of the
 * bar, and each chord or x standing over its tick. The steps and beats follow `time:`: 16 in 4
 * beats, 12 in 3, or 12 in 2 dotted-quarter beats with a middle tick per eighth (6/8).
 */
function rhythmHtml(bar: Bar, theme: Theme): string {
  const beats = bar.rhythm!
  const steps = beats.flat()
  const perBeat = beats[0]?.length ?? 4
  // 6/8: eighths (2 steps) get a middle tick; otherwise the middle ticks fall on the beats.
  const mids = perBeat === 6 ? steps.length / 2 : beats.length
  const vars = `--steps:${steps.length};--beats:${beats.length};--mids:${mids}`
  const hits = steps
    .map((step, i) => {
      if (step === 'rest') return ''
      const body =
        step === 'hit' ? '<span class="hit">x</span>' : chordHtml(bar.chords[step], theme)
      return `<span class="step" style="--at:${i}">${body}</span>`
    })
    .join('')
  return `<span class="rhythm" style="${vars}">${hits}<span class="ticks"></span></span>`
}

/** A song-form part (`a)` → A) in a square box. */
/** A song-form part: `a]` in a square, `a)` in a circle. */
export const partHtml = (part: Pick<Part, 'label' | 'shape'>): string =>
  `<span class="part ${part.shape}" style="--n:${[...part.label].length}">${escapeHtml(part.label)}</span>`

/** Band above the bars: the ending bracket (`1.`) and texts over bars (`"Break"`). */
function aboveHtml(block: RowBlock): string {
  const { line, slots } = block
  const ending =
    line.ending !== null
      ? `<div class="ending" style="width:calc(100% * ${line.bars.length} / ${slots})">${line.ending}.</div>`
      : ''
  const cells = line.bars
    .map((b) => `<div class="above-cell">${b.texts.map(escapeHtml).join(' · ')}</div>`)
    .join('')
  const kind = line.ending !== null ? 'above has-ending' : 'above'
  return `<div class="${kind}" style="--slots:${slots}">${ending}${cells}</div>`
}

/** `contentMm`: the width rows are laid out in (page minus side margins). */
function blockHtml(block: PageBlock, theme: Theme, contentMm: number): string {
  if (block.type === 'label') {
    const directive = block.directive
      ? ` <span class="label-directive">${escapeHtml(block.directive)}</span>`
      : ''
    const key = block.keyChange
      ? ` <span class="key-change">Key ${withAccidentals(block.keyChange)}</span>`
      : ''
    return `<div class="label">${escapeHtml(block.name)}${directive}${key}</div>`
  }
  if (block.type === 'form') {
    return `<div class="form">${block.parts.map(partHtml).join('')}</div>`
  }
  if (block.type === 'directive') {
    return `<div class="directive">${escapeHtml(block.text)}</div>`
  }
  const { line } = block
  // Texts over the chords inside the row (1.7.3): per bar, or one `^` line over the row.
  const barTexts = !block.above && line.bars.some((b) => b.texts.length > 0)
  const inkInRow = !block.above && !barTexts && line.memos.some((m) => m.color === 'ink')
  const memos = line.memos
    .filter((m) => !(inkInRow && m.color === 'ink'))
    .map((m) => `<div class="memo memo-${m.color}">${escapeHtml(m.text)}</div>`)
    .join('')
  const over = barTexts
    ? `<div class="over" style="--slots:${block.slots}">` +
      line.bars
        .map((b) => `<div class="over-cell">${b.texts.map(escapeHtml).join(' · ')}</div>`)
        .join('') +
      `</div>`
    : inkInRow
      ? `<div class="over over-line">${line.memos
          .filter((m) => m.color === 'ink')
          .map((m) => escapeHtml(m.text))
          .join(' · ')}</div>`
      : ''
  // Lyrics just under the chords, inside the row: one for the line, or one per bar.
  const cue =
    line.cue !== null
      ? `<div class="cue">${escapeHtml(line.cue)}</div>`
      : line.bars.some((b) => b.lyric !== null)
        ? `<div class="lyrics" style="--slots:${block.slots}">` +
          line.bars.map((b) => `<div class="lyric">${escapeHtml(b.lyric ?? '')}</div>`).join('') +
          `</div>`
        : ''
  // Joined rows (print settings) keep each bar's own line for the sheet ↔ editor link.
  const bars = line.bars
    .map((b, i, all) =>
      barHtml(b, i, all, line.barLines?.[i] ?? line.line, theme, contentMm / block.slots)
    )
    .join('')
  return (
    `<div class="row" style="height:${block.height}mm${block.lead ? `;padding-top:${block.lead}mm` : ''}">` +
    memos +
    (block.above ? aboveHtml(block) : '') +
    `<div class="bar-row">` +
    (line.part ? partHtml(line.part) : '') +
    `<div class="bars" style="--slots:${block.slots}">${bars}</div>` +
    over +
    cue +
    `</div>` +
    `</div>`
  )
}

/** CSS variables carrying the theme's layout numbers, so the page matches layout(). */
function metricVars(m: LayoutMetrics): string {
  const vars: Record<string, number> = {
    'page-w': m.pageWidth,
    'page-h': m.pageHeight,
    'margin-top': m.marginTop,
    'margin-bottom': m.marginBottom,
    'margin-x': m.marginX,
    'title-h': m.titleHeight,
    'heading-h': m.headingHeight,
    'section-gap': m.sectionGap,
    'label-h': m.sectionLabelHeight,
    'row-h': m.rowHeight,
    'cue-h': m.cueHeight,
    'form-h': m.formHeight,
    'memo-h': m.memoHeight,
    'above-h': m.aboveHeight,
    'directive-h': m.directiveHeight
  }
  return Object.entries(vars)
    .map(([k, v]) => `--${k}:${v}mm`)
    .join(';')
}

const pageNumberHtml = (n: number | null): string =>
  n === null ? '' : `<div class="page-number">${n}</div>`

const contentWidth = (m: LayoutMetrics): number => m.pageWidth - 2 * m.marginX

/** Two pages side by side on landscape A4: each page drawn at 1/√2. */
const BOOKLET_ZOOM = Math.SQRT1_2

/**
 * The pages of one song, each carrying its own sizes (a setlist mixes songs fitted at different
 * scales) and the zoom back to A4. With `firstNumber`, pages carry numbers from it (setlists).
 */
function songPages(
  song: PrintLayout,
  theme: Theme,
  firstNumber: number | null,
  booklet: boolean
): string[] {
  const zoom = song.scale * (booklet ? BOOKLET_ZOOM : 1)
  const content = contentWidth(song.metrics)
  const style = `${metricVars(song.metrics)};zoom:${zoom}`
  return song.model.pages.map(
    (page, i) =>
      `<section class="page" style="${style}">` +
      `<header class="${page.number === 1 ? 'title' : 'heading'}">${escapeHtml(page.heading)}` +
      (page.key ? `<span class="song-key">Key ${withAccidentals(page.key)}</span>` : '') +
      `</header>` +
      `<div class="blocks">${page.blocks.map((b) => blockHtml(b, theme, content)).join('')}</div>` +
      pageNumberHtml(firstNumber === null ? null : firstNumber + i) +
      `</section>`
  )
}

/** The pages in their container; a booklet pairs them up, 1|2, 3|4 … */
function sheetsHtml(pages: string[], theme: Theme, booklet: boolean): string {
  let inner = pages.join('')
  if (booklet) {
    const spreads: string[] = []
    for (let i = 0; i < pages.length; i += 2)
      spreads.push(`<div class="spread">${pages[i]}${pages[i + 1] ?? ''}</div>`)
    inner = spreads.join('')
  }
  return (
    `<div class="pages theme-${theme.id}${booklet ? ' booklet' : ''}" style="${metricVars(theme.metrics)}">` +
    `${inner}</div>`
  )
}

/**
 * A few lines of sheet drawn exactly like the pages (no page, no title), for the help cards.
 * `text` is Chordash text; `slots` is how many bars wide a row is.
 */
export function snippetHtml(text: string, theme: Theme, slots = 2): string {
  const metrics = { ...theme.metrics, minBarsPerRow: slots }
  const blocks = layout(parse(text).document, metrics).pages.flatMap((p) => p.blocks)
  return (
    `<div class="pages snippet theme-${theme.id}" style="${metricVars(theme.metrics)}">` +
    `<div class="blocks">${blocks.map((b) => blockHtml(b, theme, contentWidth(metrics))).join('')}</div></div>`
  )
}

export function renderPages(song: PrintLayout, theme: Theme, booklet = false): string {
  return sheetsHtml(songPages(song, theme, null, booklet), theme, booklet)
}

/** One row of a setlist's contents page. */
export interface ContentsRow {
  title: string
  /** Key it is printed in, e.g. `G`; null when the song has no key. */
  key: string | null
  /** The song's own key when it is printed in another one. */
  originalKey: string | null
  page: number
}

/** A whole setlist: contents page(s), then every song from a new page, all pages numbered. */
export function renderSetlistPages(
  title: string,
  rows: ContentsRow[],
  contentsPages: number,
  songs: { layout: PrintLayout; firstPage: number }[],
  theme: Theme,
  booklet = false
): string {
  const perPage = Math.ceil(rows.length / contentsPages) || 1
  const contents = Array.from({ length: contentsPages }, (_, i) => {
    const items = rows
      .slice(i * perPage, (i + 1) * perPage)
      .map(
        (row, j) =>
          `<li><span class="setlist-no">${i * perPage + j + 1}</span>` +
          `<span class="setlist-song">${escapeHtml(row.title)}</span>` +
          `<span class="setlist-key">${row.key ? withAccidentals(row.key) : ''}` +
          (row.originalKey ? ` <small>(원래 ${withAccidentals(row.originalKey)})</small>` : '') +
          `</span><span class="setlist-page">${row.page}</span></li>`
      )
    const zoom = booklet ? `zoom:${BOOKLET_ZOOM}` : ''
    return (
      `<section class="page setlist-contents" style="${zoom}">` +
      `<header class="${i === 0 ? 'title' : 'heading'}">${escapeHtml(i === 0 ? title : `${title} ${i + 1}`)}</header>` +
      `<ol>${items.join('')}</ol>` +
      pageNumberHtml(i + 1) +
      `</section>`
    )
  })
  const pages = songs.flatMap((song) => songPages(song.layout, theme, song.firstPage, booklet))
  return sheetsHtml([...contents, ...pages], theme, booklet)
}

/**
 * A standalone HTML document of the pages — styles and fonts embedded — for platform.exportPdf.
 * Same HTML as the preview, so the PDF matches what is on screen.
 */
export function buildPrintDocument(
  song: PrintLayout,
  theme: Theme,
  title: string,
  booklet = false
): Promise<string> {
  return buildPrintHtml(renderPages(song, theme, booklet), title, booklet)
}

/** A standalone HTML document around pages from renderPages() or renderSetlistPages(). */
export async function buildPrintHtml(
  pagesHtml: string,
  title: string,
  booklet = false
): Promise<string> {
  const fonts = await embeddedFontCss(pagesHtml)
  // A booklet prints on landscape paper.
  const paper = booklet ? '\n@page { size: A4 landscape; margin: 0; }' : ''
  return (
    `<!doctype html><html lang="ko" class="print"><head><meta charset="utf-8">` +
    `<title>${escapeHtml(title)}</title><style>${fonts}\n${previewCss}${paper}</style></head>` +
    `<body>${pagesHtml}</body></html>`
  )
}
