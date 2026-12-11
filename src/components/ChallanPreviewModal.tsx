import React, { useState } from 'react';
import { FileSpreadsheet, FileText, X } from 'lucide-react';
import type { ChallanExportInput } from '../exports/excelExporter';
import { downloadChallanExcel } from '../exports/excelExporter';
import { downloadChallanPdf } from '../exports/pdfExporter';
import { ChallanDocument } from './ChallanDocument';

interface ChallanPreviewModalProps {
  isOpen: boolean;
  data: ChallanExportInput | null;
  onClose: () => void;
  onToast?: (msg: string, type?: 'success' | 'error') => void;
}

export const ChallanPreviewModal: React.FC<ChallanPreviewModalProps> = ({
  isOpen,
  data,
  onClose,
  onToast,
}) => {
  const [exportingExcel, setExportingExcel] = useState(false);

  if (!isOpen || !data) return null;

  const handleExcel = async () => {
    setExportingExcel(true);
    try {
      await downloadChallanExcel(data);
      onToast?.('Excel challan downloaded.', 'success');
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : 'Excel export failed', 'error');
    } finally {
      setExportingExcel(false);
    }
  };

  const handlePdf = () => {
    try {
      downloadChallanPdf(data);
      onToast?.('PDF challan downloaded.', 'success');
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : 'PDF export failed', 'error');
    }
  };

  return (
    <div className="soham-modal-backdrop" onClick={onClose}>
      <div className="soham-modal modal-xl" onClick={(e) => e.stopPropagation()}>
        <div className="soham-modal-header">
          <div>
            <h3 className="soham-modal-title">
              Challan Preview {data.challanNumber ? `· #${data.challanNumber}` : '· Draft'}
            </h3>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={handlePdf}>
              <FileText size={15} />
              <span>Download PDF</span>
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={handleExcel}
              disabled={exportingExcel}
            >
              <FileSpreadsheet size={15} />
              <span>{exportingExcel ? 'Generating...' : 'Download Excel'}</span>
            </button>
            <button type="button" className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Close">
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="soham-modal-body" style={{ backgroundColor: '#eae1d3' }}>
          <ChallanDocument data={data} />
        </div>
      </div>
    </div>
  );
};
