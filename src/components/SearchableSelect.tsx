import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Plus, Search, X } from 'lucide-react';

export interface SelectOption {
  id: string;
  label: string;
  subLabel?: string;
}

interface SearchableSelectProps {
  value: string;
  options: SelectOption[];
  placeholder?: string;
  addNewLabel?: string;
  onChange: (id: string, option?: SelectOption) => void;
  onAddNew?: () => void;
  compact?: boolean;
  allowClear?: boolean;
  disabled?: boolean;
}

export const SearchableSelect: React.FC<SearchableSelectProps> = ({
  value,
  options,
  placeholder = 'Select...',
  addNewLabel,
  onChange,
  onAddNew,
  compact = false,
  allowClear = false,
  disabled = false,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const wrapperRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const selectedOption = useMemo(
    () => options.find((opt) => opt.id === value) || null,
    [options, value]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        (opt.subLabel && opt.subLabel.toLowerCase().includes(q))
    );
  }, [options, query]);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    if (open) {
      document.addEventListener('mousedown', handleOutside);
      setTimeout(() => searchInputRef.current?.focus(), 20);
    }
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  const handleToggle = () => {
    if (disabled) return;
    setOpen((prev) => {
      if (!prev) setQuery('');
      return !prev;
    });
  };

  return (
    <div className="ss-wrapper" ref={wrapperRef}>
      <button
        type="button"
        className={`ss-trigger ${compact ? 'ss-compact' : ''}`}
        onClick={handleToggle}
        disabled={disabled}
        aria-expanded={open}
      >
        <span className={`ss-value ${!selectedOption ? 'ss-placeholder' : ''}`}>
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
          {allowClear && selectedOption && (
            <span
              role="button"
              tabIndex={-1}
              title="Clear selection"
              onClick={(e) => {
                e.stopPropagation();
                onChange('', undefined);
                setOpen(false);
              }}
              style={{ display: 'inline-flex', color: 'var(--text-muted)' }}
            >
              <X size={13} />
            </span>
          )}
          <ChevronDown size={15} color="var(--text-muted)" />
        </span>
      </button>

      {open && (
        <div className="ss-dropdown">
          <div className="ss-search-box">
            <Search size={14} color="var(--text-muted)" />
            <input
              ref={searchInputRef}
              type="text"
              className="ss-search-input"
              placeholder="Search..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setOpen(false);
              }}
            />
          </div>

          <div className="ss-list">
            {filtered.length === 0 ? (
              <div className="ss-empty">No matching records</div>
            ) : (
              filtered.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`ss-option ${opt.id === value ? 'selected' : ''}`}
                  onClick={() => {
                    onChange(opt.id, opt);
                    setOpen(false);
                  }}
                >
                  <span>{opt.label}</span>
                  {opt.subLabel && <span className="ss-option-sub">{opt.subLabel}</span>}
                </button>
              ))
            )}
          </div>

          {onAddNew && addNewLabel && (
            <button
              type="button"
              className="ss-add-btn"
              onClick={() => {
                setOpen(false);
                onAddNew();
              }}
            >
              <Plus size={15} />
              <span>{addNewLabel}</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
};
