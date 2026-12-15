import { Check, Copy, Info, TriangleAlert } from 'lucide-react'
import { useState, useSyncExternalStore, type ReactNode } from 'react'
import { readPreference, writePreference } from '@/lib/utils'

/* ------------------------------------------------------------------ syntax highlighting
   A small tokenizer for the languages the docs use. It returns React nodes, never HTML. */

export type Lang = 'bash' | 'json' | 'python' | 'javascript' | 'nginx' | 'text' | 'http'

const rules: Record<Lang, [string, RegExp][]> = {
  bash: [['comment', /#[^\n]*/y], ['string', /"(?:\\.|[^"\\])*"|'[^']*'/y], ['variable', /\$\{?[A-Za-z_][A-Za-z0-9_]*\}?/y],
    ['flag', /(?<=\s)--?[A-Za-z][\w-]*/y], ['keyword', /\b(?:curl|docker|compose|claude|mcp|export|cd|git|cp|npm|pip|alembic|uvicorn|openssl)\b/y]],
  json: [['property', /"(?:\\.|[^"\\])*"(?=\s*:)/y], ['string', /"(?:\\.|[^"\\])*"/y], ['number', /-?\b\d+(?:\.\d+)?\b/y], ['keyword', /\b(?:true|false|null)\b/y]],
  python: [['comment', /#[^\n]*/y], ['string', /f?"(?:\\.|[^"\\])*"|f?'(?:\\.|[^'\\])*'/y], ['number', /\b\d+(?:\.\d+)?\b/y],
    ['keyword', /\b(?:import|from|as|def|return|with|for|in|if|else|None|True|False|print)\b/y]],
  javascript: [['comment', /\/\/[^\n]*/y], ['string', /`(?:\\.|[^`\\])*`|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/y], ['number', /\b\d+(?:\.\d+)?\b/y],
    ['keyword', /\b(?:const|let|await|async|function|return|new|true|false|null|import|from|export)\b/y]],
  nginx: [['comment', /#[^\n]*/y], ['string', /"(?:\\.|[^"\\])*"/y], ['variable', /\$[A-Za-z_]+/y], ['keyword', /\b(?:location|proxy_\w+|client_max_body_size|server|listen)\b/y]],
  http: [['keyword', /\b(?:GET|POST|PATCH|DELETE|PUT|HEAD)\b/y], ['string', /"(?:\\.|[^"\\])*"/y]],
  text: [],
}

function highlight(code: string, lang: Lang): ReactNode[] {
  const out: ReactNode[] = []
  let plain = ''
  let index = 0
  outer: while (index < code.length) {
    for (const [kind, pattern] of rules[lang]) {
      pattern.lastIndex = index
      const match = pattern.exec(code)
      if (match && match[0].length) {
        if (plain) { out.push(plain); plain = '' }
        out.push(<span key={index} className={`tok-${kind}`}>{match[0]}</span>)
        index += match[0].length
        continue outer
      }
    }
    plain += code[index]
    index += 1
  }
  if (plain) out.push(plain)
  return out
}

function CopyCode({ value }: { value: string }) {
  const [copied, setCopied] = useState(false)
  return <button type="button" className="code-copy" aria-label={copied ? 'Copied' : 'Copy code'} title="Copy" onClick={async () => {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch { setCopied(false) }
  }}>{copied ? <Check size={14} /> : <Copy size={14} />}</button>
}

const languageNames: Record<Lang, string> = {
  bash: 'Shell', json: 'JSON', python: 'Python', javascript: 'JavaScript', nginx: 'Nginx', text: 'Text', http: 'HTTP',
}

export function Code({ children, lang = 'bash', title }: { children: string; lang?: Lang; title?: string }) {
  const code = children.replace(/^\n+|\s+$/g, '')
  return <div className="doc-code">
    <div className="doc-code-bar"><span className="doc-code-title">{title ?? languageNames[lang]}</span><CopyCode value={code} /></div>
    <pre><code>{highlight(code, lang)}</code></pre>
  </div>
}

/* One shared language choice, so every tab group on the site switches together. */
const tabLanguages = ['curl', 'python', 'javascript'] as const
type TabLanguage = typeof tabLanguages[number]
const listeners = new Set<() => void>()
let currentLanguage: TabLanguage = readPreference('docs-language', tabLanguages, 'curl')
const languageStore = {
  subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } },
  get: () => currentLanguage,
  set: (value: TabLanguage) => { currentLanguage = value; writePreference('docs-language', value); listeners.forEach((listener) => listener()) },
}
const tabMeta: Record<TabLanguage, { label: string; lang: Lang }> = {
  curl: { label: 'cURL', lang: 'bash' }, python: { label: 'Python', lang: 'python' }, javascript: { label: 'JavaScript', lang: 'javascript' },
}

export function CodeTabs({ samples, title }: { samples: Record<TabLanguage, string>; title?: string }) {
  const selected = useSyncExternalStore(languageStore.subscribe, languageStore.get)
  const code = samples[selected].replace(/^\n+|\s+$/g, '')
  return <div className="doc-code">
    <div className="doc-code-bar">
      {title && <span className="doc-code-title">{title}</span>}
      <div className="doc-code-tabs" role="tablist" aria-label="Language">
        {tabLanguages.map((language) => <button key={language} type="button" role="tab" aria-selected={language === selected}
          onClick={() => languageStore.set(language)}>{tabMeta[language].label}</button>)}
      </div>
      <CopyCode value={code} />
    </div>
    <pre><code>{highlight(code, tabMeta[selected].lang)}</code></pre>
  </div>
}

export function Callout({ tone = 'info', title, children }: { tone?: 'info' | 'warning'; title?: string; children: ReactNode }) {
  const Icon = tone === 'warning' ? TriangleAlert : Info
  return <aside className={`doc-callout doc-callout-${tone}`}>
    <Icon size={16} aria-hidden="true" />
    <div>{title && <strong>{title}</strong>}{children}</div>
  </aside>
}

export function Method({ method }: { method: string }) {
  return <span className={`doc-method doc-method-${method.toLowerCase()}`}>{method.toUpperCase()}</span>
}

export function Steps({ children }: { children: ReactNode }) {
  return <ol className="doc-steps">{children}</ol>
}

export function Step({ title, children }: { title: string; children: ReactNode }) {
  return <li><h3 id={slug(title)}>{title}</h3>{children}</li>
}

export function Table({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return <div className="doc-table"><table>
    <thead><tr>{head.map((cell) => <th key={cell}>{cell}</th>)}</tr></thead>
    <tbody>{rows.map((row, index) => <tr key={index}>{row.map((cell, column) => <td key={column}>{cell}</td>)}</tr>)}</tbody>
  </table></div>
}

/* Headings get stable ids so the outline and deep links work. */
export const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

export function H2({ children, id }: { children: string; id?: string }) {
  const anchor = id ?? slug(children)
  return <h2 id={anchor}><a href={`#${anchor}`} className="doc-anchor">{children}</a></h2>
}

export function H3({ children, id }: { children: string; id?: string }) {
  const anchor = id ?? slug(children)
  return <h3 id={anchor}><a href={`#${anchor}`} className="doc-anchor">{children}</a></h3>
}
