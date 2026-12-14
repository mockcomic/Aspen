import React from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { store } from './store'
import { isThemeId, themeBase } from '../../shared/themes'
import './styles.css'

try {
  for (let i = window.localStorage.length - 1; i >= 0; i--) {
    const key = window.localStorage.key(i)
    if (key !== null && key.startsWith('gitdesk.')) {
      const next = 'aspen.' + key.slice('gitdesk.'.length)
      if (window.localStorage.getItem(next) === null) {
        window.localStorage.setItem(next, window.localStorage.getItem(key) as string)
      }
    }
  }
} catch {
}
let cachedTheme: string | null = null
try {
  cachedTheme = window.localStorage.getItem('aspen.theme')
} catch {
}
const firstPaintTheme = isThemeId(cachedTheme) ? cachedTheme : 'system'
const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches
document.documentElement.setAttribute(
  'data-theme',
  firstPaintTheme === 'system' ? (prefersDark ? 'dark' : 'light') : firstPaintTheme
)
document.documentElement.setAttribute(
  'data-theme-base',
  themeBase(firstPaintTheme, prefersDark)
)

if (window.aspen?.platform === 'win32') {
  document.documentElement.setAttribute('data-wco', '')
}

void store.init()

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)
