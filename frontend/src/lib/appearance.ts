import { useEffect, useState } from 'react'
import { readPreference, writePreference } from './utils'

export const themes = ['system', 'light', 'dark'] as const
export type Theme = typeof themes[number]

export function useAppearance() {
  const [theme, setTheme] = useState(() => readPreference('theme', themes, 'system'))
  useEffect(() => {
    const preference = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = () => {
      const current = theme === 'system' ? preference.matches ? 'dark' : 'light' : theme
      document.documentElement.dataset.theme = current
      document.querySelector('meta[name=theme-color]')?.setAttribute('content', current === 'dark' ? '#171c1a' : '#f6f7f5')
    }
    apply()
    preference.addEventListener('change', apply)
    return () => preference.removeEventListener('change', apply)
  }, [theme])
  return { theme, setTheme: (value: Theme) => {
    setTheme(value)
    writePreference('theme', value)
  } }
}
