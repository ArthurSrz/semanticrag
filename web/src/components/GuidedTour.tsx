'use client'

import { useEffect, useState } from 'react'
import { driver, type DriveStep } from 'driver.js'
import { hints as createHints, type DriverHint } from 'driver.js/hints'
import 'driver.js/dist/driver.css'
import 'driver.js/dist/hints.css'

export interface TourStep {
  /** valeur de l'attribut data-tour de l'élément visé ; absent = bulle centrée */
  target?: string
  title: string
  text: string
}

const seenKey = (id: string) => `semanticrag-tour-${id}`
const modeKey = 'semanticrag-tutorial-mode'

const read = (key: string) => { try { return localStorage.getItem(key) } catch { return null } }
const write = (key: string, value: string | null) => {
  try { if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value) } catch { /* stockage indisponible */ }
}

// Premier élément visible : la version mobile d'un contrôle est souvent masquée.
const visible = (target?: string) => target
  ? Array.from(document.querySelectorAll(`[data-tour="${target}"]`)).find(el => el.getClientRects().length > 0)
  : undefined

function startTour(steps: TourStep[]) {
  // Sans élément affiché (ex. réponse pas encore reçue), l'étape devient une bulle centrée.
  const driveSteps: DriveStep[] = steps.map(s => ({
    element: visible(s.target),
    popover: { title: s.title, description: s.text },
  }))
  driver({
    showProgress: true,
    progressText: '{{current}} / {{total}}',
    nextBtnText: 'Suivant',
    prevBtnText: 'Précédent',
    doneBtnText: 'Terminer',
    steps: driveSteps,
  }).drive()
}

/**
 * Aide d'une page, de deux façons :
 * - visite pas à pas, lancée seule à la première visite puis par « Visite » ;
 * - mode tutoriel, activé d'un clic et mémorisé : une balise reste sur chaque élément clé,
 *   son explication s'ouvre au clic, jusqu'à ce qu'on désactive le mode.
 */
export default function GuidedTour({ id, steps, className = '' }: { id: string; steps: TourStep[]; className?: string }) {
  const [tutorial, setTutorial] = useState(false)

  useEffect(() => {
    setTutorial(read(modeKey) === '1')
    if (read(seenKey(id)) === '1') return
    write(seenKey(id), '1')
    // Laisser la page poser ses éléments avant de les pointer.
    const t = setTimeout(() => startTour(steps), 1200)
    return () => clearTimeout(t)
  }, [id]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!tutorial) return
    const h = createHints({ buttonText: 'Compris' })
    const sync = () => {
      const list: DriverHint[] = []
      steps.forEach((s, i) => {
        const el = visible(s.target)
        if (el) list.push({ id: `${id}-${i}`, element: el, popover: { title: s.title, description: s.text } })
      })
      h.setHints(list)
      h.show()
    }
    sync()
    // ponytail: resynchronisation périodique ; un MutationObserver si les balises tardent trop
    const timer = setInterval(sync, 2000)
    return () => { clearInterval(timer); h.hide() }
  }, [tutorial, id, steps])

  const toggle = () => {
    const next = !tutorial
    write(modeKey, next ? '1' : null)
    setTutorial(next)
  }

  const base = `flex h-8 items-center justify-center rounded-full border px-3 text-xs font-semibold ${className}`
  return (
    <div className="flex items-center gap-1">
      <button type="button" onClick={() => startTour(steps)} className={base} title="Visite guidée de la page, étape par étape">
        ? Visite
      </button>
      <button type="button" onClick={toggle} aria-pressed={tutorial}
        className={`${base} ${tutorial ? 'ring-2 ring-amber-400' : ''}`}
        title={tutorial ? 'Désactiver le mode tutoriel' : 'Activer le mode tutoriel : des balises expliquent chaque élément de la page'}>
        Mode tutoriel {tutorial ? 'activé' : ''}
      </button>
    </div>
  )
}
