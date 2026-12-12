'use client';

import { useEffect, useId, useMemo, useState } from 'react';
import { ArenaDialog } from './arena-settings';
import styles from './arena.module.css';

export type ArenaCommand = { id: string; label: string; terms?: string; section: string };

function commandMatches(command: ArenaCommand, query: string) {
  const searchable = [command.label, command.section, command.terms].join(' ').toLowerCase();
  return query.toLowerCase().trim().split(/\s+/).every(word => searchable.includes(word));
}

export function CommandPalette({ commands, onRun, onClose }: { commands: readonly ArenaCommand[]; onRun: (id: string) => void; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const id = useId();
  const matches = useMemo(() => commands.filter(command => commandMatches(command, query)), [commands, query]);
  const optionId = (index: number) => id + '-option-' + index;
  useEffect(() => {
    document.getElementById(id + '-option-' + active)?.scrollIntoView({ block: 'nearest' });
  }, [active, id]);

  return <ArenaDialog title="Commands" onClose={onClose}>
    <label className={styles.search}>Search commands
      <input type="search" role="combobox" aria-expanded={matches.length > 0} aria-autocomplete="list"
        aria-controls={id} aria-activedescendant={matches[active] ? optionId(active) : undefined}
        placeholder="Try Hindi, 60 seconds, or caret" data-dialog-focus value={query}
        onChange={event => { setQuery(event.target.value); setActive(0); }}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Escape') {
            event.preventDefault();
            event.currentTarget.closest('dialog')?.close();
          } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            if (!matches.length) return;
            event.preventDefault();
            setActive(index => (index + (event.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length);
          } else if (event.key === 'Enter' && matches[active]) {
            event.preventDefault();
            onRun(matches[active].id);
          }
        }} />
    </label>
    <ul id={id} className={styles.paletteOptions} role="listbox" aria-label="Matching commands">
      {matches.map((command, index) => <li key={command.id} id={optionId(index)} role="option" aria-label={command.label} aria-selected={index === active}
        onPointerMove={() => setActive(index)} onMouseDown={event => event.preventDefault()} onClick={() => onRun(command.id)}>
        <span>{command.label}</span><small>{command.section}</small>
      </li>)}
    </ul>
    {!matches.length && <p role="status">No matching commands.</p>}
    <p className={styles.paletteHint}><kbd>↑</kbd> <kbd>↓</kbd> Navigate <kbd>Enter</kbd> Open <kbd>Esc</kbd> Close</p>
  </ArenaDialog>;
}
