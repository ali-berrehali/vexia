import { useRef, useState } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'

export interface TabItem {
  id: string
  label: string
  panel: ReactNode
}

export interface TabsProps {
  tabs: TabItem[]
  /** Accessible label for the tab list. */
  label: string
}

/**
 * Tabs — tablist/tab/tabpanel with roving tabindex and arrow-key
 * navigation (Left/Right to move, Home/End to jump). The selected tab
 * is the only one in the tab order; panels are linked with
 * aria-controls / aria-labelledby.
 */
export default function Tabs({ tabs, label }: TabsProps) {
  const [selected, setSelected] = useState(0)
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([])

  function focusTab(index: number) {
    const wrapped = (index + tabs.length) % tabs.length
    setSelected(wrapped)
    tabRefs.current[wrapped]?.focus()
  }

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.key === 'ArrowRight') {
      event.preventDefault()
      focusTab(index + 1)
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault()
      focusTab(index - 1)
    } else if (event.key === 'Home') {
      event.preventDefault()
      focusTab(0)
    } else if (event.key === 'End') {
      event.preventDefault()
      focusTab(tabs.length - 1)
    }
  }

  return (
    <div>
      <div role="tablist" aria-label={label} className="flex gap-1 border-b border-line">
        {tabs.map((tab, index) => (
          <button
            key={tab.id}
            ref={(el) => {
              tabRefs.current[index] = el
            }}
            type="button"
            role="tab"
            id={`tab-${tab.id}`}
            aria-selected={index === selected}
            aria-controls={`panel-${tab.id}`}
            tabIndex={index === selected ? 0 : -1}
            onClick={() => setSelected(index)}
            onKeyDown={(event) => onKeyDown(event, index)}
            className={`rounded-t-md px-3 py-2 text-sm font-semibold ${
              index === selected ? 'border-b-2 border-violet text-violet-700' : 'text-text-soft hover:text-ink'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>
      {tabs.map((tab, index) => (
        <div
          key={tab.id}
          role="tabpanel"
          id={`panel-${tab.id}`}
          aria-labelledby={`tab-${tab.id}`}
          hidden={index !== selected}
          className="py-3"
        >
          {index === selected ? tab.panel : null}
        </div>
      ))}
    </div>
  )
}
