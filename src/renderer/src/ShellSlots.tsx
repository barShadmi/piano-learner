// Lets a screen put its h1 (and a few controls) in the shell's toolbar without the shell knowing the screen.
// The shell makes two empty containers when it is built and puts them in the toolbar; ScreenTitle and ScreenTools
// draw into them with a portal. Because the containers exist from the first render, the h1 is in the page when the app
// moves focus to it. Without a shell (a screen shown alone, as in a unit test) both draw in the page instead.
import { createContext, useContext, type ReactNode, type Ref } from 'react'
import { createPortal } from 'react-dom'
import page from './styles/page.module.css'

export interface Slots {
  title: HTMLElement
  tools: HTMLElement
}

export const SlotsContext = createContext<Slots | undefined>(undefined)

// Two containers that do not take part in the layout themselves: their children sit directly in the toolbar.
export function makeSlots(titleClass: string, toolsClass: string): Slots {
  const title = document.createElement('div')
  title.className = titleClass
  const tools = document.createElement('div')
  tools.className = toolsClass
  return { title, tools }
}

/** The screen's one h1. In the shell it sits in the toolbar. */
export function ScreenTitle({ id, headingRef, children }: { id?: string; headingRef?: Ref<HTMLHeadingElement>; children: ReactNode }) {
  const slots = useContext(SlotsContext)
  const heading = (
    <h1 className={page.title} id={id} ref={headingRef} tabIndex={headingRef ? -1 : undefined}>
      {children}
    </h1>
  )
  return slots ? createPortal(heading, slots.title) : heading
}

/** Controls for the right end of the shell toolbar. */
export function ScreenTools({ children }: { children: ReactNode }) {
  const slots = useContext(SlotsContext)
  return slots ? createPortal(children, slots.tools) : <div className={page.tools}>{children}</div>
}
