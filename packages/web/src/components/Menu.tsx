import { useEffect, useRef, useState } from 'react';
import { useBackHandler } from '../focus/hooks';
import { focusFirst } from '../focus/navigation';

export interface MenuOption<T extends string> {
  value: T;
  label: string;
}

interface Props<T extends string> {
  label: string;
  value: T;
  options: readonly MenuOption<T>[];
  onSelect: (value: T) => void;
  /** Where the list opens relative to the button. */
  placement?: 'down' | 'up';
  align?: 'left' | 'right';
  /** False when the label is already shown next to the menu. */
  showLabel?: boolean;
  /** Marks the button as where focus starts on its screen. */
  autoFocus?: boolean;
}

/**
 * A button that opens a list of choices. Used instead of <select>, whose
 * native popup cannot be driven reliably by a TV remote.
 */
export function Menu<T extends string>({ label, value, options, onSelect, placement = 'down', align = 'left', showLabel = true, autoFocus = false }: Props<T>) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const current = options.find((o) => o.value === value);

  const close = () => {
    setOpen(false);
    button.current?.focus();
  };

  useEffect(() => {
    if (open) focusFirst();
  }, [open]);

  return (
    <div className="menu">
      <button
        type="button"
        ref={button}
        className="btn btn-secondary menu-button"
        aria-haspopup="listbox"
        aria-expanded={open}
        data-autofocus={autoFocus || undefined}
        aria-label={showLabel ? undefined : `${label}: ${current?.label ?? ''}`}
        onClick={() => setOpen(true)}
      >
        {showLabel ? <span className="muted">{label}</span> : null}
        <span>{current?.label ?? '—'}</span>
        <span aria-hidden="true">▾</span>
      </button>
      {open ? (
        <>
          <div className="menu-backdrop" onClick={close} />
          <MenuList label={label} value={value} options={options} placement={placement} align={align} onClose={close} onSelect={(v) => { close(); onSelect(v); }} />
        </>
      ) : null}
    </div>
  );
}

function MenuList<T extends string>({
  label,
  value,
  options,
  onSelect,
  onClose,
  placement,
  align,
}: Props<T> & { onClose: () => void }) {
  useBackHandler(onClose);
  return (
    <div className={`menu-list menu-${placement} menu-${align}`} role="listbox" aria-label={label} data-focus-trap>
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="option"
            aria-selected={selected}
            className="menu-option"
            data-autofocus={selected || undefined}
            onClick={() => onSelect(option.value)}
          >
            <span className="menu-check" aria-hidden="true">
              {selected ? '✓' : ''}
            </span>
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
