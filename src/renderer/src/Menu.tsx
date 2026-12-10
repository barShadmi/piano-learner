import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactElement } from 'react'
import { Icon, type IconName } from './icons'
import styles from './Menu.module.css'

export interface MenuItem {
  /** The words on the item. */
  label: string
  /** What a screen reader says, when it needs more than the words (which song a Remove is for). */
  ariaLabel?: string
  /** A link item goes to this hash. Without it the item is a button and runs onSelect. */
  href?: string
  onSelect?: () => void
}

interface MenuProps {
  /** The name of the button that opens the menu. */
  label: string
  icon: IconName
  items: MenuItem[]
  /** Hands the button to the screen, so it can put the focus back on it. */
  triggerRef?: (el: HTMLButtonElement | null) => void
}

// A button that opens a small menu: arrow keys move, Home and End jump, Escape closes and returns to the button.
export default function Menu({ label, icon, items, triggerRef }: MenuProps): ReactElement {
  const [open, setOpen] = useState(false)
  const wrap = useRef<HTMLSpanElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const entries = useRef<(HTMLElement | null)[]>([])
  const menuId = useId()

  const focusItem = (index: number): void => {
    const count = items.length
    entries.current[((index % count) + count) % count]?.focus()
  }

  // Opening puts the focus on the first item.
  useEffect(() => {
    if (open) entries.current[0]?.focus()
  }, [open])

  // A press anywhere outside closes the menu.
  useEffect(() => {
    if (!open) return
    const onDown = (event: Event): void => {
      if (!wrap.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', onDown)
    return () => document.removeEventListener('pointerdown', onDown)
  }, [open])

  const close = (): void => {
    setOpen(false)
    button.current?.focus()
  }

  const onButtonKey = (event: KeyboardEvent): void => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      setOpen(true)
    }
  }

  const onMenuKey = (event: KeyboardEvent): void => {
    const at = entries.current.findIndex((el) => el === document.activeElement)
    if (event.key === 'ArrowDown') focusItem(at + 1)
    else if (event.key === 'ArrowUp') focusItem(at - 1)
    else if (event.key === 'Home') focusItem(0)
    else if (event.key === 'End') focusItem(items.length - 1)
    else if (event.key === 'Escape') close()
    else if (event.key === 'Tab') {
      // The focus goes back to the button first, so Tab moves on from there.
      setOpen(false)
      button.current?.focus()
      return
    } else return
    event.preventDefault()
  }

  return (
    <span className={styles.wrap} ref={wrap}>
      <button
        type="button"
        className={styles.trigger}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        ref={(el) => {
          button.current = el
          triggerRef?.(el)
        }}
        onClick={() => setOpen(!open)}
        onKeyDown={onButtonKey}
      >
        <Icon name={icon} size={20} />
      </button>
      {open ? (
        <div id={menuId} role="menu" aria-label={label} className={styles.menu} onKeyDown={onMenuKey}>
          {items.map((item, index) => {
            const common = {
              role: 'menuitem',
              tabIndex: -1,
              className: styles.item,
              'aria-label': item.ariaLabel,
              ref: (el: HTMLElement | null) => {
                entries.current[index] = el
              }
            }
            const done = (): void => {
              setOpen(false)
              item.onSelect?.()
            }
            return item.href !== undefined ? (
              <a key={item.label} {...common} href={item.href} onClick={() => setOpen(false)}>
                {item.label}
              </a>
            ) : (
              <button key={item.label} type="button" {...common} onClick={done}>
                {item.label}
              </button>
            )
          })}
        </div>
      ) : null}
    </span>
  )
}
