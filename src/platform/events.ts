// Events the platform sends on window for the screen to follow.

/** A song was deleted from the song list (detail: `{ id }`, its FileRef id). */
export const SONG_REMOVED = 'chordash:song-removed'

/** A song was renamed in the song list (detail: `{ from, to }`, the old id and the new FileRef). */
export const SONG_RENAMED = 'chordash:song-renamed'
