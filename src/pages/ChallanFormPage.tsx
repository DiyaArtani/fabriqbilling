import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  FileSpreadsheet,
  FileText,
  Plus,
  RotateCcw,
  Save,
  Trash2,
} from 'lucide-react';
import type {
  BusinessSettings,
  Challan,
  ChallanLineItem,
  CustomerMaster,
  ItemMaster,
  MakerMaster,
  MastersCollection,
  MasterType,
  PackagingMaster,
  SequenceState,
} from '../types/challan';
import { SearchableSelect, type SelectOption } from '../components/SearchableSelect';
import { QuickAddMasterModal } from '../components/QuickAddMasterModal';
import { ChallanPreviewModal } from '../components/ChallanPreviewModal';
import type { ChallanExportInput } from '../exports/excelExporter';
import { downloadChallanExcel } from '../exports/excelExporter';
import { downloadChallanPdf } from '../exports/pdfExporter';
import { api } from '../services/api';
import { useBusiness } from '../context/BusinessContext';
import {
  calculateRowAmount,
  calculateTotals,
  createEmptyRows,
  ddmmyyyyToIsoInput,
  formatINR,
  formatNumberIN,
  getTodayDDMMYYYY,
  isoInputToDdmmyyyy,
} from '../utils/formatters';

interface ChallanFormPageProps {
  settings: BusinessSettings;
  sequence: SequenceState;
  masters: MastersCollection;
  editingChallan: Challan | null;
  userEmail: string;
  onMastersUpdated: (masters: MastersCollection) => void;
  onChallanSaved: (challan: Challan, sequence?: SequenceState) => void;
  onCancelEdit: () => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

type QuickAddTarget =
  | { type: 'customers'; field: 'customer' }
  | { type: 'makers'; field: 'maker' }
  | { type: 'packaging'; field: 'packing' }
  | { type: 'items'; field: 'row-item'; rowIndex: number };

function makeIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `idem_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export const ChallanFormPage: React.FC<ChallanFormPageProps> = ({
  settings,
  sequence,
  masters,
  editingChallan,
  userEmail,
  onMastersUpdated,
  onChallanSaved,
  onCancelEdit,
  onToast,
}) => {
  const { businessId } = useBusiness();
  const defaultRows = settings.defaultItemRows || 15;

  const [customerId, setCustomerId] = useState('');
  const [date, setDate] = useState(getTodayDDMMYYYY());
  const [makerId, setMakerId] = useState('');
  const [packingId, setPackingId] = useState('');
  const [bagsText, setBagsText] = useState('');
  const [rows, setRows] = useState<ChallanLineItem[]>(() => createEmptyRows(defaultRows));

  const [saving, setSaving] = useState(false);
  const [exportingExcel, setExportingExcel] = useState(false);
  const [formError, setFormError] = useState('');
  const [lastSavedChallan, setLastSavedChallan] = useState<Challan | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [quickAddTarget, setQuickAddTarget] = useState<QuickAddTarget | null>(null);

  const idempotencyKeyRef = useRef<string>(makeIdempotencyKey());
  const prevEditingIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (editingChallan) {
      if (prevEditingIdRef.current !== editingChallan.id) {
        prevEditingIdRef.current = editingChallan.id;
        setCustomerId(editingChallan.customerId);
        setDate(editingChallan.date);
        setMakerId(editingChallan.makerId);
        setPackingId(editingChallan.packingId);
        setBagsText(editingChallan.bagsSnapshot?.name || '');
        const minLen = Math.max(defaultRows, editingChallan.items.length);
        const cloned = Array.from({ length: minLen }, (_, idx) => {
          const item = editingChallan.items[idx];
          return item
            ? { ...item, srNo: idx + 1 }
            : {
                srNo: idx + 1,
                jcNo: '',
                mkNo: '',
                itemId: '',
                itemName: '',
                qty: '' as const,
                rate: '' as const,
                amount: 0,
              };
        });
        setRows(cloned);
        setLastSavedChallan(null);
        setFormError('');
      }
    } else if (prevEditingIdRef.current !== null) {
      prevEditingIdRef.current = null;
      setCustomerId('');
      setDate(getTodayDDMMYYYY());
      setMakerId('');
      setPackingId('');
      setBagsText('');
      setRows(createEmptyRows(defaultRows));
      setLastSavedChallan(null);
      setFormError('');
      idempotencyKeyRef.current = makeIdempotencyKey();
    }
  }, [editingChallan, defaultRows]);

  const customerOptions: SelectOption[] = useMemo(() => {
    const activeList: SelectOption[] = masters.customers
      .filter((c) => c.active !== false || c.id === customerId)
      .map((c) => ({
        id: c.id,
        label: c.name,
        subLabel: [c.address, c.contactNumber].filter(Boolean).join(' · ') || undefined,
      }));
    if (editingChallan && customerId && !activeList.some((c) => c.id === customerId)) {
      activeList.unshift({
        id: customerId,
        label: `${editingChallan.customerSnapshot.name} (Snapshot)`,
      });
    }
    return activeList;
  }, [masters.customers, customerId, editingChallan]);

  const makerOptions: SelectOption[] = useMemo(() => {
    const list: SelectOption[] = masters.makers
      .filter((m) => m.active !== false || m.id === makerId)
      .map((m) => ({ id: m.id, label: m.name }));
    if (editingChallan && makerId && !list.some((m) => m.id === makerId)) {
      list.unshift({ id: makerId, label: `${editingChallan.makerSnapshot.name} (Snapshot)` });
    }
    return list;
  }, [masters.makers, makerId, editingChallan]);

  const packingOptions: SelectOption[] = useMemo(() => {
    const list: SelectOption[] = masters.packaging
      .filter((p) => p.active !== false || p.id === packingId)
      .map((p) => ({ id: p.id, label: p.name }));
    if (editingChallan && packingId && !list.some((p) => p.id === packingId)) {
      list.unshift({ id: packingId, label: `${editingChallan.packingSnapshot.name} (Snapshot)` });
    }
    return list;
  }, [masters.packaging, packingId, editingChallan]);

  const editingUsageByItem = useMemo(() => {
    const map = new Map<string, number>();
    if (!editingChallan) return map;
    for (const row of editingChallan.items || []) {
      if (!row.itemId) continue;
      const qty = row.qty === '' || row.qty === null || row.qty === undefined ? 0 : Number(row.qty);
      if (Number.isFinite(qty) && qty > 0) {
        map.set(row.itemId, Math.round(((map.get(row.itemId) || 0) + qty) * 1000) / 1000);
      }
    }
    return map;
  }, [editingChallan]);

  const getAvailableStockForRow = (itemId: string, rowIndex: number): number | null => {
    if (!itemId) return null;
    const inv = masters.items.find((i) => i.id === itemId);
    if (!inv) return null;
    const prevAllocated = editingUsageByItem.get(itemId) || 0;
    let usedInOtherRows = 0;
    rows.forEach((r, idx) => {
      if (idx === rowIndex || r.itemId !== itemId) return;
      const q = r.qty === '' || r.qty === null || r.qty === undefined ? 0 : Number(r.qty);
      if (Number.isFinite(q) && q > 0) usedInOtherRows += q;
    });
    return Math.round((inv.quantity + prevAllocated - usedInOtherRows) * 1000) / 1000;
  };

  const itemOptions: SelectOption[] = useMemo(() => {
    const selectedIds = new Set(rows.map((r) => r.itemId).filter(Boolean));
    return masters.items
      .filter((i) => i.active !== false || selectedIds.has(i.id))
      .map((i) => {
        const effectiveStock = Math.round(
          (i.quantity + (editingUsageByItem.get(i.id) || 0)) * 1000
        ) / 1000;
        return {
          id: i.id,
          label: i.name,
          subLabel: [
            i.jcNo ? `JC: ${i.jcNo}` : '',
            i.mkNo ? `MK: ${i.mkNo}` : '',
            i.partyName ? `Party: ${i.partyName}` : '',
            i.makerName ? `Maker: ${i.makerName}` : '',
            i.fabric ? `Fabric: ${i.fabric}` : '',
            `Avail: ${formatNumberIN(effectiveStock, 3)}`,
          ]
            .filter(Boolean)
            .join(' · '),
        };
      });
  }, [masters.items, rows, editingUsageByItem]);

  const totals = useMemo(() => calculateTotals(rows), [rows]);

  const updateRow = (index: number, updater: (prev: ChallanLineItem) => ChallanLineItem) => {
    setRows((prev) =>
      prev.map((row, idx) => {
        if (idx !== index) return row;
        const next = updater(row);
        return {
          ...next,
          srNo: idx + 1,
          amount: calculateRowAmount(next.qty, next.rate),
        };
      })
    );
  };

  const handleSelectItem = (rowIndex: number, selectedItemId: string) => {
    const item = masters.items.find((i) => i.id === selectedItemId);
    updateRow(rowIndex, (prev) => {
      if (!item) {
        return { ...prev, itemId: '', itemName: '' };
      }
      return {
        ...prev,
        itemId: item.id,
        itemName: item.name,
        jcNo: item.jcNo || prev.jcNo,
        mkNo: item.mkNo || prev.mkNo,
      };
    });
  };

  const handleAddRow = () => {
    setRows((prev) => [
      ...prev,
      {
        srNo: prev.length + 1,
        jcNo: '',
        mkNo: '',
        itemId: '',
        itemName: '',
        qty: '',
        rate: '',
        amount: 0,
      },
    ]);
  };

  const handleDeleteRow = (index: number) => {
    setRows((prev) => {
      if (prev.length <= 1) return createEmptyRows(1);
      return prev
        .filter((_, idx) => idx !== index)
        .map((row, idx) => ({ ...row, srNo: idx + 1 }));
    });
  };

  const handleQuickAddCreated = (
    type: MasterType,
    record: unknown,
    updatedMasters: MastersCollection
  ) => {
    onMastersUpdated(updatedMasters);
    const target = quickAddTarget;
    if (!target) return;

    if (target.field === 'customer' && type === 'customers') {
      const rec = record as CustomerMaster;
      setCustomerId(rec.id);
      onToast(`Customer "${rec.name}" added and selected.`, 'success');
    } else if (target.field === 'maker' && type === 'makers') {
      const rec = record as MakerMaster;
      setMakerId(rec.id);
      onToast(`Maker "${rec.name}" added and selected.`, 'success');
    } else if (target.field === 'packing' && type === 'packaging') {
      const rec = record as PackagingMaster;
      setPackingId(rec.id);
      onToast(`Packaging "${rec.name}" added and selected.`, 'success');
    } else if (target.field === 'row-item' && type === 'items') {
      const rec = record as ItemMaster;
      updateRow(target.rowIndex, (prev) => ({
        ...prev,
        itemId: rec.id,
        itemName: rec.name,
        jcNo: rec.jcNo || prev.jcNo,
        mkNo: rec.mkNo || prev.mkNo,
      }));
      onToast(`Inventory item "${rec.name}" added and selected.`, 'success');
    }
  };

  const buildExportInput = (challanNumOverride?: number | string): ChallanExportInput => {
    const selectedCustomer = masters.customers.find((c) => c.id === customerId);
    const selectedMaker = masters.makers.find((m) => m.id === makerId);
    const selectedPacking = masters.packaging.find((p) => p.id === packingId);

    const activeBusiness = editingChallan ? editingChallan.businessSnapshot : settings;

    return {
      challanNumber:
        challanNumOverride ??
        (editingChallan
          ? editingChallan.challanNumber
          : lastSavedChallan
            ? lastSavedChallan.challanNumber
            : sequence.nextAvailableNumber),
      date,
      customerName:
        selectedCustomer?.name || editingChallan?.customerSnapshot.name || '',
      customerAddress:
        selectedCustomer?.address || editingChallan?.customerSnapshot.address || '',
      makerName: selectedMaker?.name || editingChallan?.makerSnapshot.name || '',
      packingName: selectedPacking?.name || editingChallan?.packingSnapshot.name || '',
      bagsName: bagsText,
      items: rows,
      totalQty: totals.totalQty,
      totalAmount: totals.totalAmount,
      business: activeBusiness,
    };
  };

  const validateDraft = (): string | null => {
    if (!customerId) return 'Please select a Customer (To).';
    if (!date.trim()) return 'Please enter a Challan Date.';
    const hasRow = rows.some((r) => r.itemName.trim() || r.qty !== '' || r.jcNo || r.mkNo);
    if (!hasRow) return 'Please fill at least one item row in the Description of Goods table.';

    const totalByItem = new Map<string, number>();
    for (const r of rows) {
      if (!r.itemId) continue;
      const q = r.qty === '' || r.qty === null || r.qty === undefined ? 0 : Number(r.qty);
      if (Number.isFinite(q) && q > 0) {
        totalByItem.set(r.itemId, Math.round(((totalByItem.get(r.itemId) || 0) + q) * 1000) / 1000);
      }
    }
    for (const [itemId, reqQty] of totalByItem.entries()) {
      const inv = masters.items.find((i) => i.id === itemId);
      if (!inv) continue;
      const maxAvail = Math.round((inv.quantity + (editingUsageByItem.get(itemId) || 0)) * 1000) / 1000;
      if (reqQty > maxAvail + 1e-9) {
        return `Insufficient inventory for "${inv.name}"${inv.jcNo ? ` (JC: ${inv.jcNo})` : ''}. Available: ${formatNumberIN(maxAvail, 3)}, Requested: ${formatNumberIN(reqQty, 3)}.`;
      }
    }

    return null;
  };

  const handleSave = async () => {
    setFormError('');
    const err = validateDraft();
    if (err) {
      setFormError(err);
      onToast(err, 'error');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        date: date.trim(),
        customerId,
        makerId,
        packingId,
        bagsText: bagsText.trim(),
        items: rows,
      };

      if (!businessId) {
        throw new Error('Business context is not ready.');
      }
      if (editingChallan) {
        const res = await api.updateChallan(businessId, editingChallan.id, payload);
        setLastSavedChallan(res.challan);
        onChallanSaved(res.challan);
        onToast(`Challan #${res.challan.challanNumber} updated successfully.`, 'success');
      } else {
        const res = await api.createChallan(businessId, payload, idempotencyKeyRef.current, userEmail);
        setLastSavedChallan(res.challan);
        onChallanSaved(res.challan, res.sequence);
        onToast(`Challan #${res.challan.challanNumber} saved permanently.`, 'success');
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to save challan';
      setFormError(message);
      onToast(message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    setCustomerId('');
    setDate(getTodayDDMMYYYY());
    setMakerId('');
    setPackingId('');
    setBagsText('');
    setRows(createEmptyRows(defaultRows));
    setFormError('');
    setLastSavedChallan(null);
    idempotencyKeyRef.current = makeIdempotencyKey();
    if (editingChallan) {
      onCancelEdit();
    }
  };

  const handleDownloadPdf = () => {
    try {
      downloadChallanPdf(buildExportInput());
      onToast('PDF downloaded.', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'PDF export failed', 'error');
    }
  };

  const handleDownloadExcel = async () => {
    setExportingExcel(true);
    try {
      await downloadChallanExcel(buildExportInput());
      onToast('Excel file downloaded.', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Excel export failed', 'error');
    } finally {
      setExportingExcel(false);
    }
  };

  const displayChallanNumber = editingChallan
    ? `#${editingChallan.challanNumber}`
    : lastSavedChallan
      ? `#${lastSavedChallan.challanNumber} (Saved)`
      : `#${sequence.nextAvailableNumber} (Auto-Next)`;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {editingChallan && (
        <div className="alert-banner alert-warning">
          <span>
            Editing <strong>Challan #{editingChallan.challanNumber}</strong> · Original challan number is locked and preserved.
          </span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={handleReset}>
            Switch to New Challan
          </button>
        </div>
      )}

      {lastSavedChallan && !editingChallan && (
        <div className="alert-banner alert-success">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <CheckCircle2 size={18} />
            <span>
              <strong>Challan #{lastSavedChallan.challanNumber}</strong> saved permanently! Download PDF/Excel below or start a new challan.
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={handleDownloadPdf}>
              <FileText size={14} />
              <span>PDF</span>
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handleDownloadExcel}
              disabled={exportingExcel}
            >
              <FileSpreadsheet size={14} />
              <span>Excel</span>
            </button>
            <button type="button" className="btn btn-primary btn-sm" onClick={handleReset}>
              <Plus size={14} />
              <span>New Challan</span>
            </button>
          </div>
        </div>
      )}

      {formError && <div className="alert-banner alert-error">{formError}</div>}

      {/* Business Header Banner */}
      <div className="challan-form-biz-banner">
        <div className="challan-form-biz-center">
          <div className="challan-form-biz-tagline">{settings.tagline || 'HAR HAR MAHADEV'}</div>
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 12,
              margin: '4px 0',
            }}
          >
            {settings.logoDataUrl && (
              <img src={settings.logoDataUrl} alt="Business Logo" className="challan-form-logo" />
            )}
            <div className="challan-form-biz-name">{settings.businessName || 'Soham'}</div>
          </div>
          <div className="challan-form-biz-addr">{settings.address || 'ULHASNAGAR 421005'}</div>
        </div>
      </div>

      {/* Challan Information Section */}
      <div className="panel">
        <div className="panel-header">
          <div>
            <h3 className="panel-title">Challan Information</h3>
            <p className="panel-subtitle">
              Select saved Customers, Makers, and Packaging or click + Add New without leaving this form
            </p>
          </div>
        </div>

        <div className="panel-body">
          <div className="form-grid-3">
            <div className="field">
              <label className="field-label">
                <span>
                  To – Customer <span className="req-star">*</span>
                </span>
              </label>
              <SearchableSelect
                value={customerId}
                options={customerOptions}
                placeholder="Select Customer..."
                addNewLabel="Add New Customer"
                onChange={(id) => setCustomerId(id)}
                onAddNew={() => setQuickAddTarget({ type: 'customers', field: 'customer' })}
              />
            </div>

            <div className="field">
              <label className="field-label">
                <span>Challan Number</span>
                <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>Sequential · Auto</span>
              </label>
              <input
                className="input mono"
                value={displayChallanNumber}
                readOnly
                disabled
                style={{ fontWeight: 700 }}
              />
            </div>

            <div className="field">
              <label className="field-label">
                <span>
                  Date (DD/MM/YYYY) <span className="req-star">*</span>
                </span>
              </label>
              <div style={{ display: 'flex', gap: 6 }}>
                <input
                  className="input tabular-nums"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  placeholder="DD/MM/YYYY"
                />
                <input
                  type="date"
                  className="input"
                  style={{ width: 44, padding: '0 6px', flexShrink: 0 }}
                  value={ddmmyyyyToIsoInput(date)}
                  onChange={(e) => {
                    if (e.target.value) {
                      setDate(isoInputToDdmmyyyy(e.target.value));
                    }
                  }}
                  title="Pick date from calendar"
                />
              </div>
            </div>

            <div className="field">
              <label className="field-label">Maker</label>
              <SearchableSelect
                value={makerId}
                options={makerOptions}
                placeholder="Select Maker..."
                addNewLabel="Add New Maker"
                allowClear
                onChange={(id) => setMakerId(id)}
                onAddNew={() => setQuickAddTarget({ type: 'makers', field: 'maker' })}
              />
            </div>

            <div className="field">
              <label className="field-label">Packing</label>
              <SearchableSelect
                value={packingId}
                options={packingOptions}
                placeholder="Select Packing..."
                addNewLabel="Add New Packaging"
                allowClear
                onChange={(id) => setPackingId(id)}
                onAddNew={() => setQuickAddTarget({ type: 'packaging', field: 'packing' })}
              />
            </div>

            <div className="field">
              <label className="field-label">Bags</label>
              <input
                className="input"
                placeholder="Enter bags (e.g. 10 Bags / 25 Kg)"
                value={bagsText}
                onChange={(e) => setBagsText(e.target.value)}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Description of Goods Table */}
      <div className="panel">
        <div className="panel-header">
          <div>
            <h3 className="panel-title">Description of Goods</h3>
            <p className="panel-subtitle">
              Select items from Inventory to auto-deduct quantity on save · Enter unit price (Rate) directly for this bill
            </p>
          </div>
          <button type="button" className="btn btn-secondary btn-sm" onClick={handleAddRow}>
            <Plus size={15} />
            <span>Add Row</span>
          </button>
        </div>

        <div className="challan-items-wrap">
          <div className="challan-items-scroll">
            <table className="challan-entry-table">
              <thead>
                <tr>
                  <th style={{ width: 58 }}>Sr. No.</th>
                  <th style={{ width: 130 }}>JC No.</th>
                  <th style={{ width: 130 }}>MK No.</th>
                  <th style={{ minWidth: 250 }}>ITEM (Inventory)</th>
                  <th style={{ width: 120 }}>QTY</th>
                  <th style={{ width: 135 }}>RATE (INR)</th>
                  <th style={{ width: 135 }}>AMOUNT</th>
                  <th style={{ width: 48 }}></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, idx) => {
                  const invItem = row.itemId
                    ? masters.items.find((i) => i.id === row.itemId)
                    : undefined;
                  const availStock = row.itemId ? getAvailableStockForRow(row.itemId, idx) : null;
                  const qtyNum = row.qty === '' ? 0 : Number(row.qty);
                  const exceedsStock = availStock !== null && qtyNum > availStock + 1e-9;

                  return (
                  <tr key={idx}>
                    <td className="text-center mono" style={{ fontWeight: 700 }}>
                      {idx + 1}
                    </td>

                    <td>
                      <input
                        className="input input-sm"
                        placeholder="JC No."
                        value={row.jcNo}
                        onChange={(e) =>
                          updateRow(idx, (prev) => ({
                            ...prev,
                            jcNo: e.target.value,
                          }))
                        }
                      />
                    </td>

                    <td>
                      <input
                        className="input input-sm"
                        placeholder="MK No."
                        value={row.mkNo}
                        onChange={(e) =>
                          updateRow(idx, (prev) => ({
                            ...prev,
                            mkNo: e.target.value,
                          }))
                        }
                      />
                    </td>

                    <td>
                      <SearchableSelect
                        compact
                        allowClear
                        value={row.itemId}
                        options={itemOptions}
                        placeholder="Select Inventory Item..."
                        addNewLabel="Add New Inventory Item"
                        onChange={(id) => handleSelectItem(idx, id)}
                        onAddNew={() =>
                          setQuickAddTarget({ type: 'items', field: 'row-item', rowIndex: idx })
                        }
                      />
                      {invItem && (invItem.fabric || invItem.partyName || invItem.makerName) && (
                        <div
                          style={{
                            fontSize: 11,
                            color: 'var(--text-muted)',
                            marginTop: 3,
                            paddingLeft: 2,
                          }}
                        >
                          {[invItem.fabric, invItem.partyName, invItem.makerName]
                            .filter(Boolean)
                            .join(' · ')}
                        </div>
                      )}
                    </td>

                    <td>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        className="input input-sm text-right tabular-nums"
                        placeholder="0"
                        style={
                          exceedsStock
                            ? { borderColor: 'var(--danger)', color: 'var(--danger)' }
                            : undefined
                        }
                        value={row.qty}
                        onChange={(e) => {
                          const raw = e.target.value;
                          if (raw === '') {
                            updateRow(idx, (prev) => ({ ...prev, qty: '' }));
                            return;
                          }
                          const num = Number(raw);
                          if (!Number.isNaN(num) && num >= 0) {
                            updateRow(idx, (prev) => ({ ...prev, qty: num }));
                          }
                        }}
                      />
                      {availStock !== null && (
                        <div
                          className="tabular-nums"
                          style={{
                            fontSize: 11,
                            textAlign: 'right',
                            marginTop: 3,
                            color: exceedsStock ? 'var(--danger)' : 'var(--text-muted)',
                            fontWeight: exceedsStock ? 600 : 400,
                          }}
                        >
                          {exceedsStock
                            ? `Max: ${formatNumberIN(Math.max(0, availStock), 3)}`
                            : `Avail: ${formatNumberIN(Math.max(0, availStock), 3)}`}
                        </div>
                      )}
                    </td>

                    <td>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        className="input input-sm text-right tabular-nums"
                        placeholder="Enter rate"
                        value={row.rate}
                        onChange={(e) => {
                          const raw = e.target.value;
                          if (raw === '') {
                            updateRow(idx, (prev) => ({ ...prev, rate: '' }));
                            return;
                          }
                          const num = Number(raw);
                          if (!Number.isNaN(num) && num >= 0) {
                            updateRow(idx, (prev) => ({ ...prev, rate: num }));
                          }
                        }}
                      />
                    </td>

                    <td className="text-right tabular-nums" style={{ fontWeight: 600, paddingRight: 10 }}>
                      {row.qty !== '' && row.rate !== '' ? formatINR(row.amount) : '—'}
                    </td>

                    <td className="text-center">
                      <button
                        type="button"
                        className="btn btn-danger-ghost btn-icon"
                        onClick={() => handleDeleteRow(idx)}
                        title="Remove row"
                      >
                        <Trash2 size={15} />
                      </button>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={4} className="text-center">
                    Total QTY
                  </td>
                  <td className="text-right tabular-nums">{formatNumberIN(totals.totalQty, 3)}</td>
                  <td className="text-center">Total Amount</td>
                  <td className="text-right tabular-nums">{formatINR(totals.totalAmount)}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      </div>

      {/* Bottom Action Bar */}
      <div className="challan-action-bar">
        <div className="action-group">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={handleReset}
            disabled={saving}
          >
            <RotateCcw size={16} />
            <span>Reset Form</span>
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => setPreviewOpen(true)}
          >
            <Eye size={16} />
            <span>Preview Challan</span>
          </button>
        </div>

        <div className="action-group">
          <button type="button" className="btn btn-secondary" onClick={handleDownloadPdf}>
            <FileText size={16} />
            <span>Download PDF</span>
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={handleDownloadExcel}
            disabled={exportingExcel}
          >
            <FileSpreadsheet size={16} />
            <span>{exportingExcel ? 'Exporting...' : 'Download Excel'}</span>
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={handleSave}
            disabled={saving || (!editingChallan && lastSavedChallan !== null)}
          >
            <Save size={16} />
            <span>
              {saving
                ? 'Saving...'
                : editingChallan
                  ? 'Update Challan'
                  : lastSavedChallan
                    ? `Saved (#${lastSavedChallan.challanNumber})`
                    : 'Save Challan'}
            </span>
          </button>
        </div>
      </div>

      {/* Quick Add Master Modal */}
      <QuickAddMasterModal
        isOpen={quickAddTarget !== null}
        type={quickAddTarget?.type || null}
        masters={masters}
        onClose={() => setQuickAddTarget(null)}
        onCreated={handleQuickAddCreated}
      />

      {/* Exact Excel Template Preview Modal */}
      <ChallanPreviewModal
        isOpen={previewOpen}
        data={previewOpen ? buildExportInput() : null}
        onClose={() => setPreviewOpen(false)}
        onToast={onToast}
      />
    </div>
  );
};
