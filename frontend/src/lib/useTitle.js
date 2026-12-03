import { useEffect } from 'react'

/** Sets the document title for each screen. */
export function useTitle(title) {
  useEffect(() => {
    document.title = title ? `${title} · ReachMe` : 'ReachMe'
  }, [title])
}
