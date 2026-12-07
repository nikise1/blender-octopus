import { Html } from '@react-three/drei'

export type LabelState = 'shown' | 'hidden' | 'eaten'

interface Props {
  text: string
  state: LabelState
  onSelect: () => void
  onHover: (hovered: boolean) => void
}

/** A menu item held at a tentacle tip. It's a real <button>, so it's sharp, translatable and keyboard reachable. */
export function TentacleLabel({ text, state, onSelect, onHover }: Props) {
  const hidden = state !== 'shown'
  return (
    <Html center zIndexRange={[10, 0]} style={{ pointerEvents: 'none' }}>
      <button
        type="button"
        className="tentacle-label"
        data-state={state}
        tabIndex={hidden ? -1 : 0}
        aria-hidden={hidden}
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
