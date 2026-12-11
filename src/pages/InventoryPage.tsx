import React, { useMemo, useState } from 'react';
import { PackagePlus, Pencil, Plus, Power, Search, Trash2, X } from 'lucide-react';
import type { ItemMaster, MastersCollection } from '../types/challan';
import { api } from '../services/api';
import { useBusiness } from '../context/BusinessContext';
import { formatNumberIN } from '../utils/formatters';

interface InventoryPageProps {
  masters: MastersCollection;
  onMastersUpdated: (masters: MastersCollection) => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

export const InventoryPage: React.FC<InventoryPageProps> = ({
  masters,
  onMastersUpdated,
  onToast,
}) => {
  const { businessId } = useBusiness();
  const [search, setSearch] = useState('');
  const [stockFilter, setStockFilter] = useState<'all' | 'in_stock' | 'out_of_stock'>('all');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [confirmDeleteItem, setConfirmDeleteItem] = useState<ItemMaster | null>(null);
  const [adjustItem, setAdjustItem] = useState<ItemMaster | null>(null);
  const [adjustDelta, setAdjustDelta] = useState('');
  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState('');

  // Form fields (No predecided rate)
  const [name, setName] = useState('');
  const [jcNo, setJcNo] = useState('');
  const [mkNo, setMkNo] = useState('');
  const [partyName, setPartyName] = useState('');
  const [makerName, setMakerName] = useState('');
  const [fabric, setFabric] = useState('');
  const [quantity, setQuantity] = useState('');
  const [active, setActive] = useState(true);

  const partySuggestions = useMemo(() => {
    const set = new Set<string>();
    masters.customers.forEach((c) => {
      if (c.name) set.add(c.name);
    });
    masters.items.forEach((i) => {
      if (i.partyName) set.add(i.partyName);
    });
    return Array.from(set).sort();
  }, [masters.customers, masters.items]);

  const makerSuggestions = useMemo(() => {
    const set = new Set<string>();
    masters.makers.forEach((m) => {
      if (m.name) set.add(m.name);
    });
    masters.items.forEach((i) => {
      if (i.makerName) set.add(i.makerName);
    });
    return Array.from(set).sort();
  }, [masters.makers, masters.items]);

  const fabricSuggestions = useMemo(() => {
    const set = new Set<string>();
    masters.items.forEach((i) => {
      if (i.fabric) set.add(i.fabric);
    });
    return Array.from(set).sort();
  }, [masters.items]);

  const summary = useMemo(() => {
    let totalStock = 0;
    let inStockCount = 0;
    let outOfStockCount = 0;
    for (const item of masters.items) {
      const q = Number(item.quantity) || 0;
      totalStock += q;
      if (q > 0) inStockCount += 1;
      else outOfStockCount += 1;
    }
    return {
      totalItems: masters.items.length,
      totalStock: Math.round(totalStock * 1000) / 1000,
      inStockCount,
      outOfStockCount,
    };
  }, [masters.items]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return masters.items.filter((item) => {
      if (stockFilter === 'in_stock' && (Number(item.quantity) || 0) <= 0) return false;
      if (stockFilter === 'out_of_stock' && (Number(item.quantity) || 0) > 0) return false;
      if (!q) return true;
      return [
        item.name,
        item.jcNo,
        item.mkNo,
        item.partyName,
        item.makerName,
        item.fabric,
        String(item.quantity),
      ].some((val) => (val || '').toLowerCase().includes(q));
    });
  }, [masters.items, search, stockFilter]);

  const openCreateModal = () => {
    setEditingId(null);
    setName('');
    setJcNo('');
    setMkNo('');
    setPartyName('');
    setMakerName('');
    setFabric('');
    setQuantity('');
    setActive(true);
    setModalError('');
    setModalOpen(true);
  };

  const openEditModal = (item: ItemMaster) => {
    setEditingId(item.id);
    setName(item.name || '');
    setJcNo(item.jcNo || '');
    setMkNo(item.mkNo || '');
    setPartyName(item.partyName || '');
    setMakerName(item.makerName || '');
    setFabric(item.fabric || '');
    setQuantity(String(item.quantity ?? 0));
    setActive(item.active !== false);
    setModalError('');
    setModalOpen(true);
  };

  const handleSaveModal = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError('');
    const qtyNum = quantity === '' ? 0 : Number(quantity);
    if (Number.isNaN(qtyNum) || qtyNum < 0) {
      setModalError('Quantity must be a valid non-negative number.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        name,
        jcNo,
        mkNo,
        partyName,
        makerName,
        fabric,
        quantity: qtyNum,
        active,
      };
      if (!businessId) throw new Error('Business context is not ready.');
      const res = editingId
        ? await api.updateMaster(businessId, 'items', editingId, payload)
        : await api.createMaster(businessId, 'items', payload);

      onMastersUpdated(res.masters);
      setModalOpen(false);
      onToast(
        `Inventory item ${editingId ? 'updated' : 'added'} permanently.`,
        'success'
      );
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const handleAdjustStock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustItem) return;
    setModalError('');
    const delta = Number(adjustDelta);
    if (!Number.isFinite(delta) || delta === 0) {
      setModalError('Please enter a non-zero quantity adjustment (positive to add, negative to deduct).');
      return;
    }

    setSaving(true);
    try {
      if (!businessId) throw new Error('Business context is not ready.');
      const res = await api.adjustInventoryStock(businessId, adjustItem.id, delta);
      onMastersUpdated(res.masters);
      setAdjustItem(null);
      setAdjustDelta('');
      onToast(
        `Stock updated for "${adjustItem.name}" (${delta > 0 ? `+${delta}` : delta}).`,
        'success'
      );
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Adjustment failed');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (item: ItemMaster) => {
    try {
      if (!businessId) throw new Error('Business context is not ready.');
      const res = await api.updateMaster(businessId, 'items', item.id, { active: item.active === false });
      onMastersUpdated(res.masters);
      onToast('Status updated.', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Update failed', 'error');
    }
  };

  const handleDeleteConfirmed = async () => {
    if (!confirmDeleteItem) return;
    setSaving(true);
    try {
      if (!businessId) throw new Error('Business context is not ready.');
      const res = await api.deleteMaster(businessId, 'items', confirmDeleteItem.id);
      onMastersUpdated(res.masters);
      setConfirmDeleteItem(null);
      onToast(`"${confirmDeleteItem.name}" removed from inventory.`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Delete failed', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="stats-grid stats-grid-4">
          <div className="stat-card">
            <span className="stat-label">Total Inventory Lots</span>
            <span className="stat-value">{summary.totalItems}</span>
            <span className="stat-sub">Distinct item entries</span>
          </div>
          <div className="stat-card">
            <span className="stat-label">Total Available Quantity</span>
            <span className="stat-value">{formatNumberIN(summary.totalStock, 3)}</span>
            <span className="stat-sub">Ready for challan dispatch</span>
          </div>
          <div className="stat-card">
            <span className="stat-label">In Stock</span>
            <span className="stat-value">{summary.inStockCount}</span>
            <span className="stat-sub">Quantity above 0</span>
          </div>
          <div className="stat-card">
            <span className="stat-label">Out of Stock</span>
            <span className="stat-value">{summary.outOfStockCount}</span>
            <span className="stat-sub">Needs restock</span>
          </div>
        </div>

      <div className="panel">
        <div className="panel-header">
          <div>
            <h3 className="panel-title">Inventory Management</h3>
            <p className="panel-subtitle">
              Track stock by JC No., MK No., Party, Maker, Fabric & Item · Quantities auto-deduct when issued in a challan (rates are entered directly per bill)
            </p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <div className="search-input-wrap" style={{ minWidth: 240 }}>
              <Search size={15} />
              <input
                className="input"
                placeholder="Search item, JC, MK, party, maker, fabric..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <select
              className="input"
              style={{ width: 150 }}
              value={stockFilter}
              onChange={(e) => setStockFilter(e.target.value as 'all' | 'in_stock' | 'out_of_stock')}
            >
              <option value="all">All Stock ({masters.items.length})</option>
              <option value="in_stock">In Stock ({summary.inStockCount})</option>
              <option value="out_of_stock">Out of Stock ({summary.outOfStockCount})</option>
            </select>
            <button type="button" className="btn btn-primary" onClick={openCreateModal}>
              <Plus size={16} />
              <span>Add Inventory Item</span>
            </button>
          </div>
        </div>

        {filteredItems.length === 0 ? (
          <div className="empty-state">
            <p className="empty-state-title">No inventory items found</p>
            <p className="empty-state-desc">
              Add items with JC No., MK No., Party Name, Maker Name, Fabric, and Quantity so they can be selected and automatically deducted in challans.
            </p>
            <button type="button" className="btn btn-primary" onClick={openCreateModal}>
              <Plus size={16} />
              <span>Add Inventory Item</span>
            </button>
          </div>
        ) : (
          <div className="table-scroll">
            <table className="soham-table">
              <thead>
                <tr>
                  <th>JC No.</th>
                  <th>MK No.</th>
                  <th>Party Name</th>
                  <th>Maker Name</th>
                  <th>Fabric</th>
                  <th>Item Name</th>
                  <th className="text-right">Available Qty</th>
                  <th>Status</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredItems.map((item) => {
                  const isActive = item.active !== false;
                  const qty = Number(item.quantity) || 0;
                  return (
                    <tr key={item.id}>
                      <td className="mono">{item.jcNo || '—'}</td>
                      <td className="mono">{item.mkNo || '—'}</td>
                      <td>{item.partyName || '—'}</td>
                      <td>{item.makerName || '—'}</td>
                      <td>{item.fabric || '—'}</td>
                      <td style={{ fontWeight: 600 }}>{item.name}</td>
                      <td
                        className="text-right tabular-nums"
                        style={{
                          fontWeight: 700,
                          color: qty <= 0 ? 'var(--danger)' : 'var(--text-primary)',
                        }}
                      >
                        {formatNumberIN(qty, 3)}
                      </td>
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
                            onClick={() => {
                              setAdjustItem(item);
                              setAdjustDelta('');
                              setModalError('');
                            }}
                            title="Add or adjust stock quantity"
                          >
                            <PackagePlus size={13} />
                            <span>Stock</span>
                          </button>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => handleToggleActive(item)}
                            title={isActive ? 'Deactivate' : 'Activate'}
                          >
                            <Power size={13} />
                            <span>{isActive ? 'Deactivate' : 'Activate'}</span>
                          </button>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => openEditModal(item)}
                          >
                            <Pencil size={13} />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            className="btn btn-danger-ghost btn-icon"
                            onClick={() => setConfirmDeleteItem(item)}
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

      {/* Add / Edit Inventory Item Modal */}
      {modalOpen && (
        <div className="soham-modal-backdrop" onClick={() => !saving && setModalOpen(false)}>
          <div className="soham-modal" onClick={(e) => e.stopPropagation()}>
            <div className="soham-modal-header">
              <h3 className="soham-modal-title">
                {editingId ? 'Edit Inventory Item' : 'Add Inventory Item'}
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

                <div className="field">
                  <label className="field-label">
                    <span>
                      Item Name <span className="req-star">*</span>
                    </span>
                  </label>
                  <input
                    className="input"
                    required
                    autoFocus
                    placeholder="e.g. Cotton Printed Kurti / MS Washer"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </div>

                <div className="form-grid-2">
                  <div className="field">
                    <label className="field-label">JC No.</label>
                    <input
                      className="input"
                      placeholder="e.g. JC-101"
                      value={jcNo}
                      onChange={(e) => setJcNo(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label className="field-label">MK No.</label>
                    <input
                      className="input"
                      placeholder="e.g. MK-201"
                      value={mkNo}
                      onChange={(e) => setMkNo(e.target.value)}
                    />
                  </div>
                </div>

                <div className="form-grid-2">
                  <div className="field">
                    <label className="field-label">Party Name</label>
                    <input
                      className="input"
                      list="inv-party-options"
                      placeholder="Customer / Party Name"
                      value={partyName}
                      onChange={(e) => setPartyName(e.target.value)}
                    />
                    <datalist id="inv-party-options">
                      {partySuggestions.map((p) => (
                        <option key={p} value={p} />
                      ))}
                    </datalist>
                  </div>
                  <div className="field">
                    <label className="field-label">Maker Name</label>
                    <input
                      className="input"
                      list="inv-maker-options"
                      placeholder="Maker / Karigar Name"
                      value={makerName}
                      onChange={(e) => setMakerName(e.target.value)}
                    />
                    <datalist id="inv-maker-options">
                      {makerSuggestions.map((m) => (
                        <option key={m} value={m} />
                      ))}
                    </datalist>
                  </div>
                </div>

                <div className="form-grid-2">
                  <div className="field">
                    <label className="field-label">Fabric</label>
                    <input
                      className="input"
                      list="inv-fabric-options"
                      placeholder="e.g. Cotton / Rayon / Steel"
                      value={fabric}
                      onChange={(e) => setFabric(e.target.value)}
                    />
                    <datalist id="inv-fabric-options">
                      {fabricSuggestions.map((f) => (
                        <option key={f} value={f} />
                      ))}
                    </datalist>
                  </div>
                  <div className="field">
                    <label className="field-label">
                      <span>
                        Quantity <span className="req-star">*</span>
                      </span>
                    </label>
                    <input
                      className="input tabular-nums"
                      type="number"
                      min="0"
                      step="any"
                      required
                      placeholder="0"
                      value={quantity}
                      onChange={(e) => setQuantity(e.target.value)}
                    />
                  </div>
                </div>

                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                  <input
                    type="checkbox"
                    checked={active}
                    onChange={(e) => setActive(e.target.checked)}
                  />
                  <span>Active (visible when selecting items in challans)</span>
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
                  {saving ? 'Saving...' : 'Save Item'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Quick Stock Adjustment Modal */}
      {adjustItem && (
        <div className="soham-modal-backdrop" onClick={() => !saving && setAdjustItem(null)}>
          <div className="soham-modal" onClick={(e) => e.stopPropagation()}>
            <div className="soham-modal-header">
              <h3 className="soham-modal-title">Adjust Stock · {adjustItem.name}</h3>
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                onClick={() => setAdjustItem(null)}
              >
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleAdjustStock}>
              <div className="soham-modal-body">
                {modalError && <div className="alert-banner alert-error">{modalError}</div>}
                <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                  Current Available Stock:{' '}
                  <strong className="tabular-nums">{formatNumberIN(adjustItem.quantity, 3)}</strong>
                  {adjustItem.jcNo ? ` · JC: ${adjustItem.jcNo}` : ''}
                  {adjustItem.mkNo ? ` · MK: ${adjustItem.mkNo}` : ''}
                </div>
                <div className="field">
                  <label className="field-label">
                    <span>
                      Quantity to Add / Deduct <span className="req-star">*</span>
                    </span>
                  </label>
                  <input
                    className="input tabular-nums"
                    type="number"
                    step="any"
                    required
                    autoFocus
                    placeholder="e.g. 50 to add stock, or -10 to deduct"
                    value={adjustDelta}
                    onChange={(e) => setAdjustDelta(e.target.value)}
                  />
                </div>
              </div>
              <div className="soham-modal-footer">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setAdjustItem(null)}
                  disabled={saving}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  {saving ? 'Updating...' : 'Update Stock'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {confirmDeleteItem && (
        <div
          className="soham-modal-backdrop"
          onClick={() => !saving && setConfirmDeleteItem(null)}
        >
          <div className="soham-modal" onClick={(e) => e.stopPropagation()}>
            <div className="soham-modal-header">
              <h3 className="soham-modal-title">Delete Inventory Item?</h3>
            </div>
            <div className="soham-modal-body">
              <p style={{ margin: 0 }}>
                Are you sure you want to delete <strong>{confirmDeleteItem.name}</strong>? Previously
                issued challans retain their saved historical snapshots.
              </p>
            </div>
            <div className="soham-modal-footer">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setConfirmDeleteItem(null)}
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
