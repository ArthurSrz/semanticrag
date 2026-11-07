'use client'

import { useEffect } from 'react'
import { driver, type DriveStep } from 'driver.js'
import 'driver.js/dist/driver.css'

export interface TourStep {
  /** valeur de l'attribut data-tour de l'élément visé ; absent = bulle centrée */
  target?: string
  title: string
  text: string
}

const seenKey = (id: string) => `semanticrag-tour-${id}`

function start(steps: TourStep[]) {
  // Premier élément visible (la version mobile d'un contrôle est souvent masquée) ; sans élément
  // affiché (ex. réponse pas encore reçue), l'étape devient une bulle centrée.
  const visible = (target?: string) => target
    ? Array.from(document.querySelectorAll(`[data-tour="${target}"]`)).find(el => el.getClientRects().length > 0)
    : undefined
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
 * Visite guidée d'une page : lancée seule à la première visite (mémorisé dans ce navigateur),
 * puis à la demande par le bouton « ? ».
 */
export default function GuidedTour({ id, steps, className = '' }: { id: string; steps: TourStep[]; className?: string }) {
  useEffect(() => {
    let seen = true
    try {
      seen = localStorage.getItem(seenKey(id)) === '1'
      if (!seen) localStorage.setItem(seenKey(id), '1')
    } catch {
      // Stockage indisponible (navigation privée stricte) : pas de lancement automatique.
    }
    if (seen) return
    // Laisser la page poser ses éléments avant de les pointer.
    const t = setTimeout(() => start(steps), 1200)
    return () => clearTimeout(t)
  }, [id]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <button
      type="button"
      onClick={() => start(steps)}
      className={`flex h-8 w-8 items-center justify-center rounded-full border text-sm font-semibold ${className}`}
      title="Visite guidée de la page"
      aria-label="Visite guidée de la page"
    >
      ?
    </button>
  )
}
