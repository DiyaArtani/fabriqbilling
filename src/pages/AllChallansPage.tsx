import React, { useMemo, useState } from 'react';
import {
  ArrowUpDown,
  Eye,
  FileSpreadsheet,
  FileText,
  Pencil,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import type { BusinessSettings, Challan, MastersCollection } from '../types/challan';
import { downloadChallanExcel } from '../exports/excelExporter';
import { downloadChallanPdf } from '../exports/pdfExporter';
import { challanToExportInput } from './DashboardPage';
import {
  ddmmyyyyToIsoInput,
  formatINR,
  formatNumberIN,
  isoInputToDdmmyyyy,
  parseDdmmyyyyTimestamp,
} from '../utils/formatters';

interface AllChallansPageProps {
  challans: Challan[];
  masters: MastersCollection;
  settings: BusinessSettings;
  onCreateNew: () => void;
  onViewChallan: (challan: Challan) => void;
  onEditChallan: (challan: Challan) => void;
  onDeleteChallan: (id: string) => Promise<void>;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

export const AllChallansPage: React.FC<AllChallansPageProps> = ({
  challans,
  masters,
  settings,
  onCreateNew,
  onViewChallan,
  onEditChallan,
  onDeleteChallan,
  onToast,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [filterDate, setFilterDate] = useState('');
  const [filterMaker, setFilterMaker] = useState('');
  const [filterPacking, setFilterPacking] = useState('');
  const [sortOrder, setSortOrder] = useState<'newest' | 'oldest'>('newest');
  const [confirmDelete, setConfirmDelete] = useState<Challan | null>(null);
  const [deleting, setDeleting] = useState(false);

  const uniqueMakers = useMemo(() => {
    const names = new Set<string>();
    masters.makers.forEach((m) => names.add(m.name));
    challans.forEach((c) => {
      if (c.makerSnapshot.name) names.add(c.makerSnapshot.name);
    });
    return Array.from(names).sort();
  }, [masters.makers, challans]);

  const uniquePackings = useMemo(() => {
    const names = new Set<string>();
    masters.packaging.forEach((p) => names.add(p.name));
    challans.forEach((c) => {
      if (c.packingSnapshot.name) names.add(c.packingSnapshot.name);
    });
    return Array.from(names).sort();
  }, [masters.packaging, challans]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = challans.filter((ch) => {
      if (q) {
        const matchNum = String(ch.challanNumber).toLowerCase().includes(q);
        const matchCust = ch.customerSnapshot.name.toLowerCase().includes(q);
        if (!matchNum && !matchCust) return false;
      }
      if (filterDate && ch.date !== filterDate) return false;
      if (filterMaker && ch.makerSnapshot.name !== filterMaker) return false;
      if (filterPacking && ch.packingSnapshot.name !== filterPacking) return false;
      return true;
    });

    list.sort((a, b) => {
      const diff =
        parseDdmmyyyyTimestamp(a.date) - parseDdmmyyyyTimestamp(b.date) ||
        a.challanNumber - b.challanNumber;
      return sortOrder === 'newest' ? -diff : diff;
    });
    return list;
  }, [challans, searchQuery, filterDate, filterMaker, filterPacking, sortOrder]);

  const handleExcel = async (ch: Challan) => {
    try {
      await downloadChallanExcel(challanToExportInput(ch, settings));
      onToast(`Excel downloaded for Challan #${ch.challanNumber}`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Excel export failed', 'error');
    }
  };

  const handlePdf = (ch: Challan) => {
    try {
      downloadChallanPdf(challanToExportInput(ch, settings));
      onToast(`PDF downloaded for Challan #${ch.challanNumber}`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'PDF export failed', 'error');
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDelete) return;
    setDeleting(true);
    try {
      await onDeleteChallan(confirmDelete.id);
      onToast(
        `Challan #${confirmDelete.challanNumber} deleted. Its number remains permanently retired.`,
        'success'
      );
      setConfirmDelete(null);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Delete failed', 'error');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="panel">
        <div className="panel-header">
          <div>
            <h3 className="panel-title">All Challans ({filtered.length})</h3>
            <p className="panel-subtitle">
              Search, filter, view, edit, or export historical challans
            </p>
          </div>
          <button type="button" className="btn btn-primary btn-sm" onClick={onCreateNew}>
            <Plus size={15} />
            <span>Create New Challan</span>
          </button>
        </div>

        <div className="panel-body" style={{ borderBottom: '1px solid var(--border-hairline)' }}>
          <div className="filter-bar">
            <div className="search-input-wrap">
              <Search size={15} />
              <input
                className="input"
                placeholder="Search by Challan No. or Customer..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <input
                type="date"
                className="input"
                style={{ width: 155 }}
                value={ddmmyyyyToIsoInput(filterDate)}
                onChange={(e) =>
                  setFilterDate(e.target.value ? isoInputToDdmmyyyy(e.target.value) : '')
                }
                title="Filter by Date"
              />
              {filterDate && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setFilterDate('')}
                >
                  Clear
                </button>
              )}
            </div>

            <select
              className="input"
              style={{ width: 170 }}
              value={filterMaker}
              onChange={(e) => setFilterMaker(e.target.value)}
            >
              <option value="">All Makers</option>
              {uniqueMakers.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>

            <select
              className="input"
              style={{ width: 170 }}
              value={filterPacking}
              onChange={(e) => setFilterPacking(e.target.value)}
            >
              <option value="">All Packaging</option>
              {uniquePackings.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>

            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setSortOrder((s) => (s === 'newest' ? 'oldest' : 'newest'))}
            >
              <ArrowUpDown size={15} />
              <span>{sortOrder === 'newest' ? 'Newest First' : 'Oldest First'}</span>
            </button>
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="empty-state">
            <p className="empty-state-title">No matching challans found</p>
            <p className="empty-state-desc">
              Adjust your search filters or create a new challan.
            </p>
          </div>
        ) : (
          <div className="table-scroll">
            <table className="soham-table">
              <thead>
                <tr>
                  <th>Challan No.</th>
                  <th>Date</th>
                  <th>Customer</th>
                  <th>Maker</th>
                  <th>Packing</th>
                  <th>Bags</th>
                  <th className="text-right">Total Qty</th>
                  <th className="text-right">Total Amount</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((ch) => (
                  <tr key={ch.id}>
                    <td className="mono" style={{ fontWeight: 700 }}>
                      #{ch.challanNumber}
                    </td>
                    <td className="tabular-nums">{ch.date}</td>
                    <td style={{ fontWeight: 600 }}>{ch.customerSnapshot.name}</td>
                    <td>{ch.makerSnapshot.name || '—'}</td>
                    <td>{ch.packingSnapshot.name || '—'}</td>
                    <td>{ch.bagsSnapshot.name || '—'}</td>
                    <td className="text-right tabular-nums">{formatNumberIN(ch.totalQty, 3)}</td>
                    <td className="text-right tabular-nums" style={{ fontWeight: 600 }}>
                      {formatINR(ch.totalAmount)}
                    </td>
                    <td>
                      <div className="actions-cell">
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => onViewChallan(ch)}
                        >
                          <Eye size={14} />
                          <span>View</span>
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => onEditChallan(ch)}
                        >
                          <Pencil size={14} />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => handlePdf(ch)}
                        >
                          <FileText size={14} />
                          <span>PDF</span>
                        </button>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => handleExcel(ch)}
                        >
                          <FileSpreadsheet size={14} />
                          <span>Excel</span>
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger-ghost btn-icon"
                          onClick={() => setConfirmDelete(ch)}
                          title="Delete Challan"
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Delete Confirmation Modal */}
      {confirmDelete && (
        <div className="soham-modal-backdrop" onClick={() => !deleting && setConfirmDelete(null)}>
          <div className="soham-modal" onClick={(e) => e.stopPropagation()}>
            <div className="soham-modal-header">
              <h3 className="soham-modal-title">Delete Challan #{confirmDelete.challanNumber}?</h3>
            </div>
            <div className="soham-modal-body">
              <p style={{ margin: 0 }}>
                Are you sure you want to delete Challan{' '}
                <strong>#{confirmDelete.challanNumber}</strong> for{' '}
                <strong>{confirmDelete.customerSnapshot.name}</strong>?
              </p>
              <div className="alert-banner alert-warning">
                Sequential numbering integrity: Challan number #{confirmDelete.challanNumber} will NEVER be reused for future challans.
              </div>
            </div>
            <div className="soham-modal-footer">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setConfirmDelete(null)}
                disabled={deleting}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={handleConfirmDelete}
                disabled={deleting}
              >
                {deleting ? 'Deleting...' : 'Delete Permanently'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
