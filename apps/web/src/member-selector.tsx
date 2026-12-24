import { useEffect, useMemo, useRef, useState } from 'react';
import { Search, Users } from 'lucide-react';
import { roleLabel, type Role } from './api';

export type SelectableMember = {
  id: string;
  name: string;
  username?: string;
  email?: string;
  role: Role;
  active?: boolean;
};

const DEFAULT_ROLE_ORDER: Role[] = [
  'FOUNDER',
  'CO_FOUNDER',
  'INTERN_HEAD',
  'HR',
  'CORE_TEAM',
  'INTERN',
  'ADMIN',
];

function RoleGroupCheckbox({
  role,
  checked,
  indeterminate,
  disabled,
  count,
  selectedCount,
  onToggle,
}: {
  role: Role;
  checked: boolean;
  indeterminate: boolean;
  disabled?: boolean;
  count: number;
  selectedCount: number;
  onToggle: () => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminate;
  }, [indeterminate]);

  return (
    <div className="ms-group-head">
      <label className="ms-group-toggle">
        <input
          ref={ref}
          type="checkbox"
          checked={checked}
          disabled={disabled}
          onChange={onToggle}
          aria-label={`Select all ${roleLabel(role)}`}
        />
        <span className="ms-group-title">{roleLabel(role)}</span>
      </label>
      <span className="ms-group-count">
        {selectedCount} / {count} selected
      </span>
    </div>
  );
}

export function MemberSelector({
  members,
  selectedIds,
  onChange,
  excludeAdmin = true,
  allowCohortWide = false,
  cohortWide = false,
  onCohortWideChange,
  cohortWideLabel = 'Entire cohort',
  selectedLabel = 'Selected members',
  showSearch = true,
  searchPlaceholder = 'Search name, email or username',
  emptyMessage = 'No eligible members found in this cohort.',
  disabled = false,
  label = 'Target members',
}: {
  members: SelectableMember[];
  selectedIds: string[];
  onChange: (nextIds: string[]) => void;
  excludeAdmin?: boolean;
  allowCohortWide?: boolean;
  cohortWide?: boolean;
  onCohortWideChange?: (value: boolean) => void;
  cohortWideLabel?: string;
  selectedLabel?: string;
  showSearch?: boolean;
  searchPlaceholder?: string;
  emptyMessage?: string;
  disabled?: boolean;
  label?: string;
}) {
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<Role | ''>('');

  const eligible = useMemo(() => {
    return members.filter((m) => {
      if (excludeAdmin && m.role === 'ADMIN') return false;
      if (m.active === false) return false;
      return true;
    });
  }, [members, excludeAdmin]);

  const availableRoles = useMemo(() => {
    const present = new Set(eligible.map((m) => m.role));
    return DEFAULT_ROLE_ORDER.filter((r) => present.has(r));
  }, [eligible]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return eligible.filter((m) => {
      if (roleFilter && m.role !== roleFilter) return false;
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        (m.username ?? '').toLowerCase().includes(q) ||
        (m.email ?? '').toLowerCase().includes(q)
      );
    });
  }, [eligible, search, roleFilter]);

  const grouped = useMemo(() => {
    const groups: Array<{ role: Role; items: SelectableMember[] }> = [];
    for (const role of DEFAULT_ROLE_ORDER) {
      const items = filtered
        .filter((m) => m.role === role)
        .sort((a, b) => a.name.localeCompare(b.name));
      if (items.length > 0) groups.push({ role, items });
    }
    return groups;
  }, [filtered]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const eligibleIds = useMemo(() => new Set(eligible.map((m) => m.id)), [eligible]);
  const activeSelectedCount = useMemo(
    () => selectedIds.filter((id) => eligibleIds.has(id)).length,
    [selectedIds, eligibleIds],
  );

  function toggleOne(id: string) {
    if (selectedSet.has(id)) {
      onChange(selectedIds.filter((x) => x !== id));
    } else {
      onChange([...selectedIds, id]);
    }
  }

  function toggleRole(items: SelectableMember[]) {
    const ids = items.map((m) => m.id);
    const allSelected = ids.every((id) => selectedSet.has(id));
    if (allSelected) {
      const removeSet = new Set(ids);
      onChange(selectedIds.filter((id) => !removeSet.has(id)));
    } else {
      const next = new Set(selectedIds);
      for (const id of ids) next.add(id);
      onChange([...next]);
    }
  }

  function selectRoleMembers(role: Role) {
    const ids = eligible.filter((m) => m.role === role).map((m) => m.id);
    const allSelected = ids.length > 0 && ids.every((id) => selectedSet.has(id));
    if (allSelected) {
      const removeSet = new Set(ids);
      onChange(selectedIds.filter((id) => !removeSet.has(id)));
    } else {
      const next = new Set(selectedIds);
      for (const id of ids) next.add(id);
      onChange([...next]);
    }
  }

  return (
    <fieldset className="member-selector" disabled={disabled}>
      <legend className="ms-legend">{label}</legend>

      {allowCohortWide && onCohortWideChange && (
        <div className="ms-scope-toggle" role="radiogroup" aria-label="Target audience">
          <label className={`ms-scope-option ${cohortWide ? 'is-active' : ''}`}>
            <input
              type="radio"
              checked={cohortWide}
              onChange={() => onCohortWideChange(true)}
            />
            <span>{cohortWideLabel}</span>
          </label>
          <label className={`ms-scope-option ${!cohortWide ? 'is-active' : ''}`}>
            <input
              type="radio"
              checked={!cohortWide}
              onChange={() => onCohortWideChange(false)}
            />
            <span>{selectedLabel}</span>
          </label>
        </div>
      )}

      {(!allowCohortWide || !cohortWide) && (
        <div className="ms-body">
          <div className="ms-summary">
            <span className="ms-summary-text">
              <Users size={14} aria-hidden="true" />
              <strong>{activeSelectedCount}</strong> of {eligible.length} selected
            </span>
            {activeSelectedCount > 0 && (
              <button
                type="button"
                className="ms-clear-btn"
                onClick={() => onChange([])}
              >
                Clear selection
              </button>
            )}
          </div>

          {availableRoles.length > 1 && (
            <div className="ms-role-chips" role="group" aria-label="Filter or quick-select roles">
              <button
                type="button"
                className={`ms-chip ${roleFilter === '' ? 'is-active' : ''}`}
                onClick={() => setRoleFilter('')}
              >
                All roles ({eligible.length})
              </button>
              {availableRoles.map((r) => {
                const roleMembers = eligible.filter((m) => m.role === r);
                const selectedInRole = roleMembers.filter((m) => selectedSet.has(m.id)).length;
                return (
                  <button
                    key={r}
                    type="button"
                    className={`ms-chip ${roleFilter === r ? 'is-active' : ''} ${selectedInRole === roleMembers.length && roleMembers.length > 0 ? 'is-selected' : ''}`}
                    onClick={() => setRoleFilter((prev) => (prev === r ? '' : r))}
                    onDoubleClick={() => selectRoleMembers(r)}
                    title="Click to filter by role, double-click to toggle all in role"
                  >
                    {roleLabel(r)} ({selectedInRole}/{roleMembers.length})
                  </button>
                );
              })}
            </div>
          )}

          {showSearch && (
            <div className="ms-search-wrap">
              <Search size={15} className="ms-search-icon" aria-hidden="true" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={searchPlaceholder}
                aria-label={searchPlaceholder}
              />
            </div>
          )}

          <div className="ms-groups">
            {grouped.length === 0 ? (
              <p className="ms-empty muted">
                {search.trim() || roleFilter ? 'No members match your filter.' : emptyMessage}
              </p>
            ) : (
              grouped.map(({ role, items }) => {
                const selectedInGroup = items.filter((m) => selectedSet.has(m.id)).length;
                const allSelected = selectedInGroup === items.length && items.length > 0;
                const someSelected = selectedInGroup > 0 && !allSelected;
                return (
                  <div className="ms-group" key={role}>
                    <RoleGroupCheckbox
                      role={role}
                      checked={allSelected}
                      indeterminate={someSelected}
                      disabled={disabled}
                      count={items.length}
                      selectedCount={selectedInGroup}
                      onToggle={() => toggleRole(items)}
                    />
                    <div className="ms-list">
                      {items.map((m) => {
                        const checked = selectedSet.has(m.id);
                        return (
                          <label
                            key={m.id}
                            className={`ms-item ${checked ? 'is-checked' : ''}`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={disabled}
                              onChange={() => toggleOne(m.id)}
                            />
                            <span className="ms-item-info">
                              <b>{m.name}</b>
                              {(m.username || m.email) && (
                                <small>
                                  {[m.username, m.email].filter(Boolean).join(' · ')}
                                </small>
                              )}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </fieldset>
  );
}
