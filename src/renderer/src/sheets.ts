// Phones (2026-12-07): dialogs come up from the bottom as sheets (app.css), and a downward drag
// from their top edge (where the handle is drawn) closes them, as in other phone apps. A dialog
// that refuses to close (its cancel event is prevented) springs back.

const HANDLE = 44 // px from the sheet's top where a drag starts
const CLOSE_AT = 90 // px dragged down that closes it

export function installSheetDrag(): void {
  const phone = window.matchMedia('(max-width: 760px) and (pointer: coarse)')
  document.addEventListener('pointerdown', (down) => {
    if (!phone.matches || down.pointerType === 'mouse') return
    const target = down.target as Element | null
    const sheet = target?.closest<HTMLDialogElement>('dialog.import-dialog[open]')
    if (!sheet || sheet.classList.contains('print-dialog')) return
    if (down.clientY - sheet.getBoundingClientRect().top > HANDLE) return
    // Taps on the buttons up there stay taps.
    if (target?.closest('button, input, select, textarea, a')) return
    let dy = 0
    const move = (e: PointerEvent): void => {
      if (e.pointerId !== down.pointerId) return
      dy = Math.max(0, e.clientY - down.clientY)
      sheet.style.transition = 'none'
      sheet.style.transform = `translateY(${dy}px)`
    }
    const up = (e: PointerEvent): void => {
      if (e.pointerId !== down.pointerId) return
      document.removeEventListener('pointermove', move)
      document.removeEventListener('pointerup', up)
      document.removeEventListener('pointercancel', up)
      sheet.style.transition = ''
      sheet.style.transform = ''
      if (dy < CLOSE_AT) return
      const cancel = new Event('cancel', { cancelable: true })
      if (sheet.dispatchEvent(cancel)) sheet.close()
    }
    document.addEventListener('pointermove', move)
    document.addEventListener('pointerup', up)
    document.addEventListener('pointercancel', up)
  })
}
