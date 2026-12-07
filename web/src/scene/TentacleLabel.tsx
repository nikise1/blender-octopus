import { Html } from '@react-three/drei'
import type { CSSProperties } from 'react'

export type LabelState = 'shown' | 'hidden' | 'eaten'

interface Props {
  text: string
  state: LabelState
  /** Seconds to wait before fading in, so the label arrives with its tentacle during the intro. */
  introDelay: number
  onSelect: () => void
  onHover: (hovered: boolean) => void
}

/** A menu item held at a tentacle tip. It's a real <button>, so it's sharp, translatable and keyboard reachable. */
export function TentacleLabel({ text, state, introDelay, onSelect, onHover }: Props) {
  const hidden = state !== 'shown'
  return (
    <Html center zIndexRange={[10, 0]} style={{ pointerEvents: 'none' }}>
      <button
        type="button"
        className="tentacle-label"
        data-state={state}
        style={{ '--intro-delay': `${introDelay}s` } as CSSProperties}
        inert={hidden}
        onClick={onSelect}
        onPointerEnter={() => onHover(true)}
        onPointerLeave={() => onHover(false)}
        onFocus={() => onHover(true)}
        onBlur={() => onHover(false)}
      >
        {text}
      </button>
    </Html>
  )
}
