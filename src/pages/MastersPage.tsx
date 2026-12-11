import React, { useMemo, useState } from 'react';
import { Pencil, Plus, Power, Search, Trash2, X } from 'lucide-react';
import type { MastersCollection, MasterType } from '../types/challan';
import { api } from '../services/api';
import { useBusiness } from '../context/BusinessContext';

interface MastersPageProps {
  activeCategory: MasterType;
  masters: MastersCollection;
  onSelectCategory: (cat: MasterType) => void;
  onMastersUpdated: (masters: MastersCollection) => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

const MASTER_CATEGORIES: Array<{ key: MasterType; label: string; singular: string }> = [
  { key: 'customers', label: 'Customers', singular: 'Customer' },
  { key: 'makers', label: 'Makers', singular: 'Maker' },
  { key: 'packaging', label: 'Packaging', singular: 'Packaging' },
];

export const MastersPage: React.FC<MastersPageProps> = ({
  activeCategory,
  masters,
  onSelectCategory,
  onMastersUpdated,
  onToast,
}) => {
  const { businessId } = useBusiness();
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState('');

  // Form fields for Customers, Makers, Packaging
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [contactNumber, setContactNumber] = useState('');
  const [active, setActive] = useState(true);

  const currentMeta = MASTER_CATEGORIES.find((c) => c.key === activeCategory) || MASTER_CATEGORIES[0];

  const openCreateModal = () => {
    setEditingId(null);
    setName('');
    setAddress('');
    setContactNumber('');
    setActive(true);
    setModalError('');
    setModalOpen(true);
  };

  const openEditModal = (rec: Record<string, unknown>) => {
    setEditingId(String(rec.id));
    setName(String(rec.name || ''));
    setAddress(String(rec.address || ''));
    setContactNumber(String(rec.contactNumber || ''));
    setActive(rec.active !== false);
    setModalError('');
    setModalOpen(true);
  };

  const handleSaveModal = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError('');
    setSaving(true);
    try {
      let payload: Record<string, unknown> = { active };
      if (activeCategory === 'customers') {
        payload = { name, address, contactNumber, active };
      } else if (activeCategory === 'makers' || activeCategory === 'packaging') {
        payload = { name, active };
      }

      if (!businessId) throw new Error('Business context is not ready.');
      const res = editingId
        ? await api.updateMaster(businessId, activeCategory, editingId, payload)
        : await api.createMaster(businessId, activeCategory, payload);

      onMastersUpdated(res.masters);
      setModalOpen(false);
      onToast(
        `${currentMeta.singular} ${editingId ? 'updated' : 'saved'} permanently.`,
        'success'
      );
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (id: string, currentActive: boolean) => {
    try {
      if (!businessId) throw new Error('Business context is not ready.');
      const res = await api.updateMaster(businessId, activeCategory, id, { active: !currentActive });
      onMastersUpdated(res.masters);
      onToast('Status updated.', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Update failed', 'error');
    }
  };

  const handleDeleteConfirmed = async () => {
    if (!confirmDeleteId) return;
    setSaving(true);
    try {
      if (!businessId) throw new Error('Business context is not ready.');
      const res = await api.deleteMaster(businessId, activeCategory, confirmDeleteId);
      onMastersUpdated(res.masters);
      setConfirmDeleteId(null);
      onToast(`${currentMeta.singular} deleted.`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Delete failed', 'error');
    } finally {
      setSaving(false);
    }
  };

  const filteredRows = useMemo(() => {
    if (activeCategory === 'items') return [];
    const q = search.trim().toLowerCase();
    const list = (masters[activeCategory] || []) as unknown as Array<Record<string, unknown>>;
    if (!q) return list;
    return list.filter((row) =>
      Object.values(row).some((val) => val !== null && val !== undefined && String(val).toLowerCase().includes(q))
    );
  }, [masters, activeCategory, search]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* Master Category Tabs */}
      <div className="master-tabs">
        {MASTER_CATEGORIES.map((cat) => (
          <button
            key={cat.key}
            type="button"
            className={`master-tab-btn ${activeCategory === cat.key ? 'active' : ''}`}
            onClick={() => {
              onSelectCategory(cat.key);
              setSearch('');
            }}
          >
            {cat.label} ({(masters[cat.key] || []).length})
          </button>
        ))}
      </div>

      <div className="panel">
        <div className="panel-header">
            <div>
              <h3 className="panel-title">{currentMeta.label} Master</h3>
              <p className="panel-subtitle">
                Reusable records across all future challans · Existing challan snapshots remain untouched
              </p>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div className="search-input-wrap" style={{ minWidth: 220 }}>
                <Search size={15} />
                <input
                  className="input"
                  placeholder={`Search ${currentMeta.label.toLowerCase()}...`}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              <button type="button" className="btn btn-primary" onClick={openCreateModal}>
                <Plus size={16} />
                <span>Add {currentMeta.singular}</span>
              </button>
            </div>
          </div>

          {filteredRows.length === 0 ? (
            <div className="empty-state">
              <p className="empty-state-title">No {currentMeta.label.toLowerCase()} found</p>
              <p className="empty-state-desc">
                Add your first {currentMeta.singular.toLowerCase()} here or directly from the Challan form dropdowns.
              </p>
              <button type="button" className="btn btn-primary" onClick={openCreateModal}>
                <Plus size={16} />
                <span>Add {currentMeta.singular}</span>
              </button>
            </div>
          ) : (
            <div className="table-scroll">
              <table className="soham-table">
                <thead>
                  <tr>
                    {activeCategory === 'customers' && (
                      <>
                        <th>Customer Name</th>
                        <th>Address</th>
                        <th>Contact Number</th>
                      </>
                    )}
                    {(activeCategory === 'makers' || activeCategory === 'packaging') && (
                      <th>Name / Type</th>
                    )}
                    <th>Status</th>
                    <th className="text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRows.map((row) => {
                    const id = String(row.id);
                    const isActive = row.active !== false;
                    return (
                      <tr key={id}>
                        {activeCategory === 'customers' && (
                          <>
                            <td style={{ fontWeight: 600 }}>{String(row.name)}</td>
                            <td>{String(row.address || '—')}</td>
                            <td className="tabular-nums">{String(row.contactNumber || '—')}</td>
                          </>
                        )}
                        {(activeCategory === 'makers' || activeCategory === 'packaging') && (
                          <td style={{ fontWeight: 600 }}>{String(row.name)}</td>
                        )}
                        <td>
                          <span className={isActive ? 'status-text-active' : 'status-text-inactive'}>
                            {isActive ? 'Active' : 'Inactive'}
                          </span>
                        </td>
                        <td>
                          <div className="actions-cell">
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => handleToggleActive(id, isActive)}
                              title={isActive ? 'Deactivate' : 'Activate'}
                            >
                              <Power size={13} />
                              <span>{isActive ? 'Deactivate' : 'Activate'}</span>
                            </button>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => openEditModal(row)}
                            >
                              <Pencil size={13} />
                              <span>Edit</span>
                            </button>
                            <button
                              type="button"
                              className="btn btn-danger-ghost btn-icon"
                              onClick={() => setConfirmDeleteId(id)}
                              title="Delete"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

      {/* Add / Edit Modal */}
      {modalOpen && (
        <div className="soham-modal-backdrop" onClick={() => !saving && setModalOpen(false)}>
          <div className="soham-modal" onClick={(e) => e.stopPropagation()}>
            <div className="soham-modal-header">
              <h3 className="soham-modal-title">
                {editingId ? `Edit ${currentMeta.singular}` : `Add ${currentMeta.singular}`}
              </h3>
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                onClick={() => setModalOpen(false)}
              >
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleSaveModal}>
              <div className="soham-modal-body">
                {modalError && <div className="alert-banner alert-error">{modalError}</div>}

                {activeCategory === 'customers' && (
                  <>
                    <div className="field">
                      <label className="field-label">
                        <span>
                          Customer Name <span className="req-star">*</span>
                        </span>
                      </label>
                      <input
                        className="input"
                        required
                        autoFocus
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                      />
                    </div>
                    <div className="field">
                      <label className="field-label">Address (optional)</label>
                      <input
                        className="input"
                        value={address}
                        onChange={(e) => setAddress(e.target.value)}
                      />
                    </div>
                    <div className="field">
                      <label className="field-label">Contact Number (optional)</label>
                      <input
                        className="input"
                        value={contactNumber}
                        onChange={(e) => setContactNumber(e.target.value)}
                      />
                    </div>
                  </>
                )}

                {(activeCategory === 'makers' || activeCategory === 'packaging') && (
                  <div className="field">
                    <label className="field-label">
                      <span>
                        Name / Type <span className="req-star">*</span>
                      </span>
                    </label>
                    <input
                      className="input"
                      required
                      autoFocus
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                    />
                  </div>
                )}

                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                  <input
                    type="checkbox"
                    checked={active}
                    onChange={(e) => setActive(e.target.checked)}
                  />
                  <span>Active (visible in challan form dropdowns)</span>
                </label>
              </div>
              <div className="soham-modal-footer">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setModalOpen(false)}
                  disabled={saving}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  {saving ? 'Saving...' : 'Save'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {confirmDeleteId && (
        <div
          className="soham-modal-backdrop"
          onClick={() => !saving && setConfirmDeleteId(null)}
        >
          <div className="soham-modal" onClick={(e) => e.stopPropagation()}>
            <div className="soham-modal-header">
              <h3 className="soham-modal-title">Delete {currentMeta.singular}?</h3>
            </div>
            <div className="soham-modal-body">
              <p style={{ margin: 0 }}>
                Are you sure you want to delete this record? Previously issued challans retain their saved historical snapshots.
              </p>
            </div>
            <div className="soham-modal-footer">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setConfirmDeleteId(null)}
                disabled={saving}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={handleDeleteConfirmed}
                disabled={saving}
              >
                {saving ? 'Deleting...' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
