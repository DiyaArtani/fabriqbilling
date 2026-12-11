import React, { useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import type { MastersCollection, MasterType } from '../types/challan';
import { api } from '../services/api';
import { useBusiness } from '../context/BusinessContext';

interface QuickAddMasterModalProps {
  isOpen: boolean;
  type: MasterType | null;
  masters?: MastersCollection;
  onClose: () => void;
  onCreated: (type: MasterType, record: unknown, updatedMasters: MastersCollection) => void;
}

const TITLES: Record<MasterType, string> = {
  customers: 'Add New Customer',
  makers: 'Add New Maker',
  packaging: 'Add New Packaging',
  items: 'Add New Inventory Item',
};

export const QuickAddMasterModal: React.FC<QuickAddMasterModalProps> = ({
  isOpen,
  type,
  masters,
  onClose,
  onCreated,
}) => {
  const { businessId } = useBusiness();
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [contactNumber, setContactNumber] = useState('');
  const [jcNo, setJcNo] = useState('');
  const [mkNo, setMkNo] = useState('');
  const [partyName, setPartyName] = useState('');
  const [makerName, setMakerName] = useState('');
  const [fabric, setFabric] = useState('');
  const [quantity, setQuantity] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const partySuggestions = useMemo(() => {
    if (!masters) return [];
    const set = new Set<string>();
    masters.customers.forEach((c) => c.name && set.add(c.name));
    masters.items.forEach((i) => i.partyName && set.add(i.partyName));
    return Array.from(set).sort();
  }, [masters]);

  const makerSuggestions = useMemo(() => {
    if (!masters) return [];
    const set = new Set<string>();
    masters.makers.forEach((m) => m.name && set.add(m.name));
    masters.items.forEach((i) => i.makerName && set.add(i.makerName));
    return Array.from(set).sort();
  }, [masters]);

  useEffect(() => {
    if (isOpen) {
      setName('');
      setAddress('');
      setContactNumber('');
      setJcNo('');
      setMkNo('');
      setPartyName('');
      setMakerName('');
      setFabric('');
      setQuantity('');
      setError('');
      setSaving(false);
    }
  }, [isOpen, type]);

  if (!isOpen || !type) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      let payload: Record<string, unknown> = {};
      if (type === 'customers') {
        payload = { name, address, contactNumber, active: true };
      } else if (type === 'makers' || type === 'packaging') {
        payload = { name, active: true };
      } else if (type === 'items') {
        const qtyNum = quantity === '' ? 0 : Number(quantity);
        if (Number.isNaN(qtyNum) || qtyNum < 0) {
          throw new Error('Quantity must be a valid non-negative number.');
        }
        payload = {
          name,
          jcNo,
          mkNo,
          partyName,
          makerName,
          fabric,
          quantity: qtyNum,
          active: true,
        };
      }

      if (!businessId) {
        throw new Error('Business context is not ready.');
      }
      const res = await api.createMaster(businessId, type, payload);
      onCreated(type, res.record, res.masters);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save record');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="soham-modal-backdrop" onClick={onClose}>
      <div className="soham-modal" onClick={(e) => e.stopPropagation()}>
        <div className="soham-modal-header">
          <h3 className="soham-modal-title">{TITLES[type]}</h3>
          <button type="button" className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="soham-modal-body">
            {error && <div className="alert-banner alert-error">{error}</div>}

            {type === 'customers' && (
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
                    placeholder="e.g. Shree Ganesh Hardware"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label className="field-label">Address (optional)</label>
                  <input
                    className="input"
                    placeholder="City / Area"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label className="field-label">Contact Number (optional)</label>
                  <input
                    className="input"
                    placeholder="Phone / Mobile"
                    value={contactNumber}
                    onChange={(e) => setContactNumber(e.target.value)}
                  />
                </div>
              </>
            )}

            {(type === 'makers' || type === 'packaging') && (
              <div className="field">
                <label className="field-label">
                  <span>
                    {type === 'makers' ? 'Maker Name' : 'Packaging Name / Type'}{' '}
                    <span className="req-star">*</span>
                  </span>
                </label>
                <input
                  className="input"
                  required
                  autoFocus
                  placeholder={type === 'makers' ? 'e.g. Ramesh Steel Works' : 'e.g. Box Packing'}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
            )}

            {type === 'items' && (
              <>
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
                    placeholder="e.g. Cotton Kurti / MS Flat Washer"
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
                      list="quick-party-options"
                      placeholder="Party / Customer"
                      value={partyName}
                      onChange={(e) => setPartyName(e.target.value)}
                    />
                    <datalist id="quick-party-options">
                      {partySuggestions.map((p) => (
                        <option key={p} value={p} />
                      ))}
                    </datalist>
                  </div>
                  <div className="field">
                    <label className="field-label">Maker Name</label>
                    <input
                      className="input"
                      list="quick-maker-options"
                      placeholder="Maker Name"
                      value={makerName}
                      onChange={(e) => setMakerName(e.target.value)}
                    />
                    <datalist id="quick-maker-options">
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
                      placeholder="e.g. Cotton / Rayon"
                      value={fabric}
                      onChange={(e) => setFabric(e.target.value)}
                    />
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
              </>
            )}
          </div>

          <div className="soham-modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose} disabled={saving}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? 'Saving...' : 'Save & Select'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
