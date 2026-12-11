import React from 'react';
import { Eye, FileSpreadsheet, FileText, Pencil, Plus } from 'lucide-react';
import type { BusinessSettings, Challan, DashboardStats } from '../types/challan';
import type { ChallanExportInput } from '../exports/excelExporter';
import { downloadChallanExcel } from '../exports/excelExporter';
import { downloadChallanPdf } from '../exports/pdfExporter';
import { formatINR, formatNumberIN } from '../utils/formatters';

interface DashboardPageProps {
  stats: DashboardStats;
  challans: Challan[];
  settings: BusinessSettings;
  onCreateNew: () => void;
  onViewChallan: (challan: Challan) => void;
  onEditChallan: (challan: Challan) => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

export function challanToExportInput(
  challan: Challan,
  fallbackSettings?: BusinessSettings
): ChallanExportInput {
  return {
    challanNumber: challan.challanNumber,
    date: challan.date,
    customerName: challan.customerSnapshot.name,
    customerAddress: challan.customerSnapshot.address,
    makerName: challan.makerSnapshot.name,
    packingName: challan.packingSnapshot.name,
    bagsName: challan.bagsSnapshot.name,
    items: challan.items,
    totalQty: challan.totalQty,
    totalAmount: challan.totalAmount,
    business: {
      ...challan.businessSnapshot,
      logoDataUrl: challan.businessSnapshot.logoDataUrl || fallbackSettings?.logoDataUrl || null,
    },
  };
}

export const DashboardPage: React.FC<DashboardPageProps> = ({
  stats,
  challans,
  settings,
  onCreateNew,
  onViewChallan,
  onEditChallan,
  onToast,
}) => {
  const recentChallans = challans.slice(0, 10);

  const handleDownloadExcel = async (challan: Challan) => {
    try {
      await downloadChallanExcel(challanToExportInput(challan, settings));
      onToast(`Excel downloaded for Challan #${challan.challanNumber}`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to export Excel', 'error');
    }
  };

  const handleDownloadPdf = (challan: Challan) => {
    try {
      downloadChallanPdf(challanToExportInput(challan, settings));
      onToast(`PDF downloaded for Challan #${challan.challanNumber}`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to export PDF', 'error');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
      {/* Top Action Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 16,
          flexWrap: 'wrap',
        }}
      >
        <div>
          <h2 style={{ margin: 0, fontSize: 20, fontWeight: 700 }}>Business Overview</h2>
          <p style={{ margin: '2px 0 0', fontSize: 13, color: 'var(--text-muted)' }}>
            Live summary of issued challans, quantities, and master records
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <button type="button" className="btn btn-primary" onClick={onCreateNew}>
            <Plus size={16} />
            <span>Create New Challan</span>
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="stats-grid">
        <div className="stat-card">
          <span className="stat-label">Total Challans Generated</span>
          <span className="stat-value">{stats.totalChallans}</span>
          <span className="stat-sub">Permanent record count</span>
        </div>

        <div className="stat-card">
          <span className="stat-label">Challans Generated Today</span>
          <span className="stat-value">{stats.challansToday}</span>
          <span className="stat-sub">Issued today</span>
        </div>

        <div className="stat-card">
          <span className="stat-label">Total Quantity</span>
          <span className="stat-value">{formatNumberIN(stats.totalQuantity, 3)}</span>
          <span className="stat-sub">Across all challans</span>
        </div>

        <div className="stat-card">
          <span className="stat-label">Total Amount</span>
          <span className="stat-value">{formatINR(stats.totalAmount)}</span>
          <span className="stat-sub">Cumulative value</span>
        </div>

        <div className="stat-card">
          <span className="stat-label">Total Customers</span>
          <span className="stat-value">{stats.totalCustomers}</span>
          <span className="stat-sub">Active in master</span>
        </div>

        <div className="stat-card">
          <span className="stat-label">Total Items</span>
          <span className="stat-value">{stats.totalItems}</span>
          <span className="stat-sub">Active in master</span>
        </div>
      </div>

      {/* Recent Challans Table */}
      <div className="panel">
        <div className="panel-header">
          <div>
            <h3 className="panel-title">Recent Challans</h3>
            <p className="panel-subtitle">
              Latest challans generated · View, edit, or export to PDF and Excel
            </p>
          </div>
          <button type="button" className="btn btn-primary btn-sm" onClick={onCreateNew}>
            <Plus size={15} />
            <span>Create New Challan</span>
          </button>
        </div>

        {recentChallans.length === 0 ? (
          <div className="empty-state">
            <p className="empty-state-title">No challans generated yet</p>
            <p className="empty-state-desc">
              Create your first digital challan. You can add customers, makers, packaging, and items directly from the form dropdowns.
            </p>
            <button type="button" className="btn btn-primary" onClick={onCreateNew}>
              <Plus size={16} />
              <span>Create First Challan</span>
            </button>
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
                  <th className="text-right">Total Qty</th>
                  <th className="text-right">Total Amount</th>
                  <th>Status</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {recentChallans.map((ch) => (
                  <tr key={ch.id}>
                    <td className="mono" style={{ fontWeight: 700 }}>
                      #{ch.challanNumber}
                    </td>
                    <td className="tabular-nums">{ch.date}</td>
                    <td style={{ fontWeight: 600 }}>{ch.customerSnapshot.name}</td>
                    <td>{ch.makerSnapshot.name || '—'}</td>
                    <td className="text-right tabular-nums">{formatNumberIN(ch.totalQty, 3)}</td>
                    <td className="text-right tabular-nums" style={{ fontWeight: 600 }}>
                      {formatINR(ch.totalAmount)}
                    </td>
                    <td>
                      <span className="status-text-active">{ch.status}</span>
                    </td>
                    <td>
                      <div className="actions-cell">
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => onViewChallan(ch)}
                          title="View Challan"
                        >
                          <Eye size={14} />
                          <span>View</span>
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => onEditChallan(ch)}
                          title="Edit Challan"
                        >
                          <Pencil size={14} />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => handleDownloadPdf(ch)}
                          title="Download PDF"
                        >
                          <FileText size={14} />
                          <span>PDF</span>
                        </button>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => handleDownloadExcel(ch)}
                          title="Download Excel"
                        >
                          <FileSpreadsheet size={14} />
                          <span>Excel</span>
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
    </div>
  );
};
