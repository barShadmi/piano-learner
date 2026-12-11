import type { SongLevel } from '../../../shared/song'

/** The short name of each level of a song, as the Library and the Play screen say it ("Melody"; Play adds "version"). */
export const LEVEL_LABEL: Record<SongLevel, string> = {
  melody: 'Melody',
  'melody-bass': 'Melody and bass',
  full: 'Full'
}
