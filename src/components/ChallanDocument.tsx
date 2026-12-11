import React from 'react';
import type { ChallanExportInput } from '../exports/excelExporter';
import type { ChallanLineItem } from '../types/challan';
import { formatNumberIN } from '../utils/formatters';

interface ChallanDocumentProps {
  data: ChallanExportInput;
}

export const ChallanDocument: React.FC<ChallanDocumentProps> = ({ data }) => {
  const minRows = Math.max(data.business.defaultItemRows || 15, data.items.length, 15);
  const rowsToRender: ChallanLineItem[] = Array.from({ length: minRows }, (_, idx) => {
    const existing = data.items[idx];
    if (existing) return { ...existing, srNo: idx + 1 };
    return {
      srNo: idx + 1,
      jcNoId: '',
      jcNo: '',
      mkNoId: '',
      mkNo: '',
      itemId: '',
      itemName: '',
      qty: '',
      rate: '',
      amount: 0,
    };
  });

  const customerText = data.customerAddress
    ? `${data.customerName}\n${data.customerAddress}`
    : data.customerName;

  return (
    <div className="challan-preview-scroll">
      <div className="challan-sheet">
        <table className="challan-sheet-table">
          <colgroup>
            <col className="col-a" />
            <col className="col-b" />
            <col className="col-c" />
            <col className="col-d" />
            <col className="col-e" />
            <col className="col-f" />
            <col className="col-g" />
            <col className="col-h" />
            <col className="col-i" />
            <col className="col-j" />
          </colgroup>
          <tbody>
            {/* Row 1: Tagline */}
            <tr>
              <td colSpan={10} className="cs-tagline">
                {data.business.tagline || 'HAR HAR MAHADEV'}
              </td>
            </tr>

            {/* Row 2: Large Red Heading + Optional Logo */}
            <tr>
              <td colSpan={10} className="cs-brand-row">
                <div className="cs-brand-inner">
                  {data.business.logoDataUrl && (
                    <img
                      src={data.business.logoDataUrl}
                      alt="Business Logo"
                      className="cs-brand-logo"
                    />
                  )}
                  <span className="cs-brand-title">{data.business.businessName || 'Soham'}</span>
                </div>
              </td>
            </tr>

            {/* Row 3: Address */}
            <tr>
              <td colSpan={10} className="cs-address-row">
                {data.business.address || 'ULHASNAGAR 421005'}
              </td>
            </tr>

            {/* Row 4 & 5: To / Challan No / Date */}
            <tr className="cs-row-meta">
              <td colSpan={2} rowSpan={2} className="cs-meta-label">
                To :
              </td>
              <td colSpan={3} rowSpan={2} className="cs-meta-value">
                {customerText}
              </td>
              <td colSpan={3} className="cs-meta-label">
                Challan no. :
              </td>
              <td colSpan={2} className="cs-meta-value">
                {data.challanNumber || 'Pending'}
              </td>
            </tr>
            <tr className="cs-row-meta">
              <td colSpan={3} className="cs-meta-label">
                Date:
              </td>
              <td colSpan={2} className="cs-meta-value">
                {data.date}
              </td>
            </tr>

            {/* Row 6 & 7: Maker / Packing */}
            <tr className="cs-row-meta">
              <td colSpan={2} rowSpan={2} className="cs-meta-label-lg">
                Maker :
              </td>
              <td colSpan={3} rowSpan={2} className="cs-meta-value">
                {data.makerName}
              </td>
              <td colSpan={2} rowSpan={2} className="cs-meta-label-lg">
                Packing :
              </td>
              <td colSpan={3} rowSpan={2} className="cs-meta-value">
                {data.packingName}
              </td>
            </tr>
            <tr className="cs-row-meta" />

            {/* Row 8 & 9: Blank left + Bags */}
            <tr className="cs-row-bags">
              <td colSpan={5} rowSpan={2} />
              <td colSpan={2} rowSpan={2} className="cs-meta-label-lg">
                Bags :
              </td>
              <td colSpan={3} className="cs-meta-value">
                {data.bagsName}
              </td>
            </tr>
            <tr className="cs-row-bags">
              <td colSpan={3} />
            </tr>

            {/* Row 10 & 11: Table Header */}
            <tr>
              <th rowSpan={2} className="cs-th-blue">
                Sr No.
              </th>
              <th colSpan={5} className="cs-th-blue">
                Description of Goods
              </th>
              <th colSpan={2} rowSpan={2} className="cs-th-blue">
                QTY
              </th>
              <th rowSpan={2} className="cs-th-blue">
                RATE
              </th>
              <th rowSpan={2} className="cs-th-blue">
                AMOUNT
              </th>
            </tr>
            <tr>
              <th className="cs-th-blue">JC No.</th>
              <th className="cs-th-blue">MK No.</th>
              <th colSpan={3} className="cs-th-blue">
                ITEM
              </th>
            </tr>

            {/* Item Rows */}
            {rowsToRender.map((row, idx) => {
              const hasQty = row.qty !== '' && row.qty !== null && row.qty !== undefined;
              const hasRate = row.rate !== '' && row.rate !== null && row.rate !== undefined;
              return (
                <tr key={idx} className="cs-item-row">
                  <td className="cs-sr">{idx + 1}</td>
                  <td className="cs-center">{row.jcNo}</td>
                  <td className="cs-center">{row.mkNo}</td>
                  <td colSpan={3} className="cs-left">
                    {row.itemName}
                  </td>
                  <td colSpan={2} className="cs-center tabular-nums">
                    {hasQty ? formatNumberIN(row.qty, 3) : ''}
                  </td>
                  <td className="cs-right">{hasRate ? formatNumberIN(row.rate, 2) : ''}</td>
                  <td className="cs-right">
                    {hasQty && hasRate ? formatNumberIN(row.amount, 2) : ''}
                  </td>
                </tr>
              );
            })}

            {/* Totals Row */}
            <tr className="cs-total-row">
              <td />
              <td colSpan={5} className="cs-center">
                Total QTY
              </td>
              <td colSpan={2} className="cs-center tabular-nums">
                {formatNumberIN(data.totalQty, 3)}
              </td>
              <td className="cs-center">Total</td>
              <td className="cs-right">{formatNumberIN(data.totalAmount, 2)}</td>
            </tr>

            {/* Bottom Summary Bar */}
            <tr>
              <td colSpan={10} className="cs-bottom-bar tabular-nums">
                {formatNumberIN(data.totalAmount, 2)}
              </td>
            </tr>

            {/* Signature Section */}
            <tr>
              <td colSpan={6} rowSpan={2} />
              <td colSpan={4} className="cs-sig-title">
                For {data.business.proprietorName || 'Soham Washers'}
              </td>
            </tr>
            <tr>
              <td colSpan={4} className="cs-sig-sub">
                {data.business.signatoryTitle || 'Authorised Signatory/Prop'}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
};
