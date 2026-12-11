import ExcelJS from 'exceljs';
import type { BusinessSettings, ChallanLineItem } from '../types/challan';

export interface ChallanExportInput {
  challanNumber: string | number;
  date: string;
  customerName: string;
  customerAddress?: string;
  makerName: string;
  packingName: string;
  bagsName: string;
  items: ChallanLineItem[];
  totalQty: number;
  totalAmount: number;
  business: BusinessSettings;
}

const LIGHT_BLUE = 'FFDCE6F1';
const LIGHT_GREY = 'FFF2F2F2';
const RED_HEX = 'FFFF0000';
const BLACK_HEX = 'FF000000';

const THIN_BORDER: Partial<ExcelJS.Border> = { style: 'thin', color: { argb: BLACK_HEX } };
const MEDIUM_BORDER: Partial<ExcelJS.Border> = { style: 'medium', color: { argb: BLACK_HEX } };

function parseDataUrlImage(dataUrl: string): { base64: string; extension: 'png' | 'jpeg' } | null {
  const match = dataUrl.match(/^data:image\/(png|jpeg|jpg);base64,(.+)$/i);
  if (!match) return null;
  const rawExt = match[1].toLowerCase();
  const extension: 'png' | 'jpeg' = rawExt === 'png' ? 'png' : 'jpeg';
  return { base64: match[2], extension };
}

async function normalizeLogoForExcel(
  dataUrl: string
): Promise<{ base64: string; extension: 'png' | 'jpeg'; width: number; height: number } | null> {
  const direct = parseDataUrlImage(dataUrl);
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return direct ? { ...direct, width: 52, height: 52 } : null;
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const ratio = img.width && img.height ? img.width / img.height : 1;
      const targetH = 52;
      const targetW = Math.min(96, Math.max(28, Math.round(targetH * ratio)));
      if (direct && direct.extension === 'png') {
        resolve({ ...direct, width: targetW, height: targetH });
        return;
      }
      const canvas = document.createElement('canvas');
      canvas.width = img.width || 128;
      canvas.height = img.height || 128;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(direct ? { ...direct, width: targetW, height: targetH } : null);
        return;
      }
      ctx.drawImage(img, 0, 0);
      const pngParsed = parseDataUrlImage(canvas.toDataURL('image/png'));
      resolve(pngParsed ? { ...pngParsed, width: targetW, height: targetH } : null);
    };
    img.onerror = () => {
      resolve(direct ? { ...direct, width: 52, height: 52 } : null);
    };
    img.src = dataUrl;
  });
}

function widthUnitsToColIndex(units: number, colWidths: number[]): number {
  let acc = 0;
  for (let i = 0; i < colWidths.length; i++) {
    if (units <= acc + colWidths[i]) {
      return i + Math.max(0, (units - acc) / colWidths[i]);
    }
    acc += colWidths[i];
  }
  return colWidths.length - 1;
}

function applyBoxBorder(
  ws: ExcelJS.Worksheet,
  r1: number,
  c1: number,
  r2: number,
  c2: number,
  borderStyle: Partial<ExcelJS.Border> = THIN_BORDER
) {
  for (let r = r1; r <= r2; r++) {
    for (let c = c1; c <= c2; c++) {
      const cell = ws.getCell(r, c);
      const existing = cell.border || {};
      cell.border = {
        top: r === r1 ? borderStyle : existing.top,
        bottom: r === r2 ? borderStyle : existing.bottom,
        left: c === c1 ? borderStyle : existing.left,
        right: c === c2 ? borderStyle : existing.right,
      };
    }
  }
}

export async function generateChallanExcelBlob(data: ChallanExportInput): Promise<Blob> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = data.business.proprietorName || 'Soham Washers';
  workbook.created = new Date();

  const sheetName = `Challan ${data.challanNumber || 'Draft'}`;
  const ws = workbook.addWorksheet(sheetName, {
    views: [{ showGridLines: true }],
    pageSetup: {
      paperSize: 9, // A4
      orientation: 'portrait',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: data.items.length <= 22 ? 1 : 0,
      margins: {
        left: 0.35,
        right: 0.35,
        top: 0.35,
        bottom: 0.35,
        header: 0.2,
        footer: 0.2,
      },
    },
  });

  // Exact 10-column proportions matching the uploaded Excel template (A through J)
  ws.columns = [
    { key: 'A', width: 7 },   // Sr No.
    { key: 'B', width: 13 },  // JC No.
    { key: 'C', width: 13 },  // MK No.
    { key: 'D', width: 12 },  // ITEM part 1
    { key: 'E', width: 12 },  // ITEM part 2
    { key: 'F', width: 10 },  // ITEM part 3
    { key: 'G', width: 7 },   // QTY part 1
    { key: 'H', width: 7 },   // QTY part 2
    { key: 'I', width: 13 },  // RATE
    { key: 'J', width: 15 },  // AMOUNT
  ];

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

  // Row 1: Tagline
  ws.mergeCells('A1:J1');
  ws.getRow(1).height = 22;
  const c1 = ws.getCell('A1');
  c1.value = data.business.tagline || 'HAR HAR MAHADEV';
  c1.font = { name: 'Calibri', size: 10, bold: true, color: { argb: BLACK_HEX } };
  c1.alignment = { horizontal: 'center', vertical: 'middle' };

  // Row 2: Business Heading (Large red Soham on light blue, logo directly before business name)
  ws.mergeCells('A2:J2');
  ws.getRow(2).height = 54;
  const bizTitle = data.business.businessName || 'Soham';
  const c2 = ws.getCell('A2');
  c2.value = bizTitle;
  c2.font = { name: 'Times New Roman', size: 36, bold: true, color: { argb: RED_HEX } };
  c2.alignment = { horizontal: 'center', vertical: 'middle' };
  c2.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: LIGHT_BLUE } };

  // Embed business logo directly before the business name
  if (data.business.logoDataUrl) {
    const normalizedLogo = await normalizeLogoForExcel(data.business.logoDataUrl);
    if (normalizedLogo) {
      try {
        const colWidths = [7, 13, 13, 12, 12, 10, 7, 7, 13, 15];
        const totalUnits = colWidths.reduce((s, w) => s + w, 0); // 109
        const halfTextUnits = Math.min(34, Math.max(6, bizTitle.length * 1.48));
        const logoUnits = normalizedLogo.width / 7.5;
        const gapUnits = 1.6;
        const logoLeftUnits = Math.max(1.2, totalUnits / 2 - halfTextUnits - logoUnits - gapUnits);
        const startCol = widthUnitsToColIndex(logoLeftUnits, colWidths);

        const imageId = workbook.addImage({
          base64: normalizedLogo.base64,
          extension: normalizedLogo.extension,
        });
        ws.addImage(imageId, {
          tl: { col: startCol, row: 1.14 },
          ext: { width: normalizedLogo.width, height: normalizedLogo.height },
        });
      } catch {
        // Ignore invalid image format without failing export
      }
    }
  }

  // Row 3: Address
  ws.mergeCells('A3:J3');
  ws.getRow(3).height = 22;
  const c3 = ws.getCell('A3');
  c3.value = data.business.address || 'ULHASNAGAR 421005';
  c3.font = { name: 'Calibri', size: 10, bold: true, color: { argb: BLACK_HEX } };
  c3.alignment = { horizontal: 'center', vertical: 'middle' };
  c3.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: LIGHT_GREY } };

  // Row 4 & 5: To / Challan No / Date
  ws.getRow(4).height = 24;
  ws.getRow(5).height = 24;

  ws.mergeCells('A4:B5');
  const toLabel = ws.getCell('A4');
  toLabel.value = 'To :';
  toLabel.font = { name: 'Calibri', size: 11, bold: true, color: { argb: BLACK_HEX } };
  toLabel.alignment = { horizontal: 'center', vertical: 'middle' };

  ws.mergeCells('C4:E5');
  const toVal = ws.getCell('C4');
  toVal.value = data.customerAddress
    ? `${data.customerName}\n${data.customerAddress}`
    : data.customerName || '';
  toVal.font = { name: 'Calibri', size: 11, bold: true, color: { argb: BLACK_HEX } };
  toVal.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };

  ws.mergeCells('F4:H4');
  const chNoLabel = ws.getCell('F4');
  chNoLabel.value = 'Challan no. :';
  chNoLabel.font = { name: 'Calibri', size: 10, bold: true, color: { argb: BLACK_HEX } };
  chNoLabel.alignment = { horizontal: 'center', vertical: 'middle' };

  ws.mergeCells('I4:J4');
  const chNoVal = ws.getCell('I4');
  chNoVal.value = data.challanNumber ? String(data.challanNumber) : 'Pending';
  chNoVal.font = { name: 'Calibri', size: 11, bold: true, color: { argb: BLACK_HEX } };
  chNoVal.alignment = { horizontal: 'center', vertical: 'middle' };

  ws.mergeCells('F5:H5');
  const dateLabel = ws.getCell('F5');
  dateLabel.value = 'Date:';
  dateLabel.font = { name: 'Calibri', size: 10, bold: true, color: { argb: BLACK_HEX } };
  dateLabel.alignment = { horizontal: 'center', vertical: 'middle' };

  ws.mergeCells('I5:J5');
  const dateVal = ws.getCell('I5');
  dateVal.value = data.date || '';
  dateVal.font = { name: 'Calibri', size: 10, bold: true, color: { argb: BLACK_HEX } };
  dateVal.alignment = { horizontal: 'center', vertical: 'middle' };

  // Row 6 & 7: Maker / Packing
  ws.getRow(6).height = 24;
  ws.getRow(7).height = 24;

  ws.mergeCells('A6:B7');
  const makerLabel = ws.getCell('A6');
  makerLabel.value = 'Maker :';
  makerLabel.font = { name: 'Times New Roman', size: 14, bold: true, color: { argb: BLACK_HEX } };
  makerLabel.alignment = { horizontal: 'center', vertical: 'middle' };

  ws.mergeCells('C6:E7');
  const makerVal = ws.getCell('C6');
  makerVal.value = data.makerName || '';
  makerVal.font = { name: 'Calibri', size: 11, bold: true, color: { argb: BLACK_HEX } };
  makerVal.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };

  ws.mergeCells('F6:G7');
  const packLabel = ws.getCell('F6');
  packLabel.value = 'Packing :';
  packLabel.font = { name: 'Times New Roman', size: 14, bold: true, color: { argb: BLACK_HEX } };
  packLabel.alignment = { horizontal: 'center', vertical: 'middle' };

  ws.mergeCells('H6:J7');
  const packVal = ws.getCell('H6');
  packVal.value = data.packingName || '';
  packVal.font = { name: 'Calibri', size: 11, bold: true, color: { argb: BLACK_HEX } };
  packVal.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };

  // Row 8 & 9: Blank left area + Bags
  ws.getRow(8).height = 22;
  ws.getRow(9).height = 22;

  ws.mergeCells('A8:E9');
  ws.mergeCells('F8:G9');
  const bagsLabel = ws.getCell('F8');
  bagsLabel.value = 'Bags :';
  bagsLabel.font = { name: 'Times New Roman', size: 14, bold: true, color: { argb: BLACK_HEX } };
  bagsLabel.alignment = { horizontal: 'center', vertical: 'middle' };

  ws.mergeCells('H8:J8');
  const bagsVal = ws.getCell('H8');
  bagsVal.value = data.bagsName || '';
  bagsVal.font = { name: 'Calibri', size: 11, bold: true, color: { argb: BLACK_HEX } };
  bagsVal.alignment = { horizontal: 'center', vertical: 'middle' };

  ws.mergeCells('H9:J9');

  // Row 10 & 11: Description of Goods Header
  ws.getRow(10).height = 22;
  ws.getRow(11).height = 22;

  ws.mergeCells('A10:A11');
  ws.mergeCells('B10:F10');
  ws.mergeCells('D11:F11');
  ws.mergeCells('G10:H11');
  ws.mergeCells('I10:I11');
  ws.mergeCells('J10:J11');

  const headerCells: Array<[string, string]> = [
    ['A10', 'Sr No.'],
    ['B10', 'Description of Goods'],
    ['B11', 'JC No.'],
    ['C11', 'MK No.'],
    ['D11', 'ITEM'],
    ['G10', 'QTY'],
    ['I10', 'RATE'],
    ['J10', 'AMOUNT'],
  ];

  for (let r = 10; r <= 11; r++) {
    for (let c = 1; c <= 10; c++) {
      const cell = ws.getCell(r, c);
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: LIGHT_BLUE } };
      cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: BLACK_HEX } };
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
    }
  }
  for (const [ref, text] of headerCells) {
    ws.getCell(ref).value = text;
  }

  // Borders for top section and headers
  applyBoxBorder(ws, 1, 1, 1, 10, THIN_BORDER);
  applyBoxBorder(ws, 2, 1, 2, 10, THIN_BORDER);
  applyBoxBorder(ws, 3, 1, 3, 10, THIN_BORDER);
  applyBoxBorder(ws, 4, 1, 5, 2, THIN_BORDER);
  applyBoxBorder(ws, 4, 3, 5, 5, THIN_BORDER);
  applyBoxBorder(ws, 4, 6, 4, 8, THIN_BORDER);
  applyBoxBorder(ws, 4, 9, 4, 10, THIN_BORDER);
  applyBoxBorder(ws, 5, 6, 5, 8, THIN_BORDER);
  applyBoxBorder(ws, 5, 9, 5, 10, THIN_BORDER);
  applyBoxBorder(ws, 6, 1, 7, 2, THIN_BORDER);
  applyBoxBorder(ws, 6, 3, 7, 5, THIN_BORDER);
  applyBoxBorder(ws, 6, 6, 7, 7, THIN_BORDER);
  applyBoxBorder(ws, 6, 8, 7, 10, THIN_BORDER);
  applyBoxBorder(ws, 8, 1, 9, 5, THIN_BORDER);
  applyBoxBorder(ws, 8, 6, 9, 7, THIN_BORDER);
  applyBoxBorder(ws, 8, 8, 8, 10, THIN_BORDER);
  applyBoxBorder(ws, 9, 8, 9, 10, THIN_BORDER);
  applyBoxBorder(ws, 10, 1, 11, 1, THIN_BORDER);
  applyBoxBorder(ws, 10, 2, 10, 6, THIN_BORDER);
  applyBoxBorder(ws, 11, 2, 11, 2, THIN_BORDER);
  applyBoxBorder(ws, 11, 3, 11, 3, THIN_BORDER);
  applyBoxBorder(ws, 11, 4, 11, 6, THIN_BORDER);
  applyBoxBorder(ws, 10, 7, 11, 8, THIN_BORDER);
  applyBoxBorder(ws, 10, 9, 11, 9, THIN_BORDER);
  applyBoxBorder(ws, 10, 10, 11, 10, THIN_BORDER);

  // Item Rows starting at Row 12
  const firstItemRow = 12;
  const lastItemRow = firstItemRow + rowsToRender.length - 1;

  rowsToRender.forEach((row, idx) => {
    const r = firstItemRow + idx;
    ws.getRow(r).height = 24;
    ws.mergeCells(`D${r}:F${r}`);
    ws.mergeCells(`G${r}:H${r}`);

    const srCell = ws.getCell(`A${r}`);
    srCell.value = idx + 1;
    srCell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: BLACK_HEX } };
    srCell.alignment = { horizontal: 'center', vertical: 'middle' };

    const jcCell = ws.getCell(`B${r}`);
    jcCell.value = row.jcNo || '';
    jcCell.font = { name: 'Calibri', size: 10, color: { argb: BLACK_HEX } };
    jcCell.alignment = { horizontal: 'center', vertical: 'middle' };

    const mkCell = ws.getCell(`C${r}`);
    mkCell.value = row.mkNo || '';
    mkCell.font = { name: 'Calibri', size: 10, color: { argb: BLACK_HEX } };
    mkCell.alignment = { horizontal: 'center', vertical: 'middle' };

    const itemCell = ws.getCell(`D${r}`);
    itemCell.value = row.itemName || '';
    itemCell.font = { name: 'Calibri', size: 10, color: { argb: BLACK_HEX } };
    itemCell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true, indent: 1 };

    const qtyCell = ws.getCell(`G${r}`);
    const hasQty = row.qty !== '' && row.qty !== null && row.qty !== undefined;
    qtyCell.value = hasQty ? Number(row.qty) : null;
    qtyCell.font = { name: 'Calibri', size: 10, color: { argb: BLACK_HEX } };
    qtyCell.alignment = { horizontal: 'center', vertical: 'middle' };
    qtyCell.numFmt = '#,##0.###';

    const rateCell = ws.getCell(`I${r}`);
    const hasRate = row.rate !== '' && row.rate !== null && row.rate !== undefined;
    rateCell.value = hasRate ? Number(row.rate) : null;
    rateCell.font = { name: 'Calibri', size: 10, color: { argb: BLACK_HEX } };
    rateCell.alignment = { horizontal: 'right', vertical: 'middle' };
    rateCell.numFmt = '#,##0.00';

    const amtCell = ws.getCell(`J${r}`);
    amtCell.value = {
      formula: `IF(AND(G${r}<>"",I${r}<>""),G${r}*I${r},"")`,
      result: hasQty && hasRate ? Number(row.amount) : undefined,
    };
    amtCell.font = { name: 'Calibri', size: 10, color: { argb: BLACK_HEX } };
    amtCell.alignment = { horizontal: 'right', vertical: 'middle' };
    amtCell.numFmt = '#,##0.00';

    applyBoxBorder(ws, r, 1, r, 1, THIN_BORDER);
    applyBoxBorder(ws, r, 2, r, 2, THIN_BORDER);
    applyBoxBorder(ws, r, 3, r, 3, THIN_BORDER);
    applyBoxBorder(ws, r, 4, r, 6, THIN_BORDER);
    applyBoxBorder(ws, r, 7, r, 8, THIN_BORDER);
    applyBoxBorder(ws, r, 9, r, 9, THIN_BORDER);
    applyBoxBorder(ws, r, 10, r, 10, THIN_BORDER);
  });

  // Totals Row
  const totalRow = lastItemRow + 1;
  ws.getRow(totalRow).height = 24;
  ws.mergeCells(`B${totalRow}:F${totalRow}`);
  ws.mergeCells(`G${totalRow}:H${totalRow}`);

  for (let c = 1; c <= 10; c++) {
    const cell = ws.getCell(totalRow, c);
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: LIGHT_BLUE } };
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: BLACK_HEX } };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
  }

  ws.getCell(`B${totalRow}`).value = 'Total QTY';
  const totalQtyCell = ws.getCell(`G${totalRow}`);
  totalQtyCell.value = {
    formula: `SUM(G${firstItemRow}:G${lastItemRow})`,
    result: data.totalQty,
  };
  totalQtyCell.numFmt = '#,##0.###';

  ws.getCell(`I${totalRow}`).value = 'Total';
  const totalAmtCell = ws.getCell(`J${totalRow}`);
  totalAmtCell.value = {
    formula: `SUM(J${firstItemRow}:J${lastItemRow})`,
    result: data.totalAmount,
  };
  totalAmtCell.alignment = { horizontal: 'right', vertical: 'middle' };
  totalAmtCell.numFmt = '#,##0.00';

  applyBoxBorder(ws, totalRow, 1, totalRow, 1, THIN_BORDER);
  applyBoxBorder(ws, totalRow, 2, totalRow, 6, THIN_BORDER);
  applyBoxBorder(ws, totalRow, 7, totalRow, 8, THIN_BORDER);
  applyBoxBorder(ws, totalRow, 9, totalRow, 9, THIN_BORDER);
  applyBoxBorder(ws, totalRow, 10, totalRow, 10, THIN_BORDER);

  // Bottom Light-Blue Summary Bar
  const barRow = totalRow + 1;
  ws.getRow(barRow).height = 24;
  ws.mergeCells(`A${barRow}:J${barRow}`);
  const barCell = ws.getCell(`A${barRow}`);
  barCell.value = {
    formula: `J${totalRow}`,
    result: data.totalAmount,
  };
  barCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: LIGHT_BLUE } };
  barCell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: BLACK_HEX } };
  barCell.alignment = { horizontal: 'center', vertical: 'bottom' };
  barCell.numFmt = '#,##0.00';
  applyBoxBorder(ws, barRow, 1, barRow, 10, THIN_BORDER);

  // Signature Section
  const sigRow1 = barRow + 1;
  const sigRow2 = barRow + 2;
  ws.getRow(sigRow1).height = 42;
  ws.getRow(sigRow2).height = 22;

  ws.mergeCells(`A${sigRow1}:F${sigRow2}`);
  ws.mergeCells(`G${sigRow1}:J${sigRow1}`);
  ws.mergeCells(`G${sigRow2}:J${sigRow2}`);

  const forCell = ws.getCell(`G${sigRow1}`);
  forCell.value = `For ${data.business.proprietorName || 'Soham Washers'}`;
  forCell.font = { name: 'Times New Roman', size: 15, bold: true, color: { argb: BLACK_HEX } };
  forCell.alignment = { horizontal: 'center', vertical: 'middle' };

  const authCell = ws.getCell(`G${sigRow2}`);
  authCell.value = data.business.signatoryTitle || 'Authorised Signatory/Prop';
  authCell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: BLACK_HEX } };
  authCell.alignment = { horizontal: 'center', vertical: 'middle' };

  applyBoxBorder(ws, sigRow1, 1, sigRow2, 6, THIN_BORDER);
  applyBoxBorder(ws, sigRow1, 7, sigRow1, 10, THIN_BORDER);
  applyBoxBorder(ws, sigRow2, 7, sigRow2, 10, THIN_BORDER);

  // Medium outer frame matching the reference sheet's heavy outer border
  applyBoxBorder(ws, 1, 1, sigRow2, 10, MEDIUM_BORDER);
  applyBoxBorder(ws, 10, 1, 11, 10, MEDIUM_BORDER);
  applyBoxBorder(ws, sigRow1, 1, sigRow2, 10, MEDIUM_BORDER);

  ws.pageSetup.printArea = `A1:J${sigRow2}`;

  const buffer = await workbook.xlsx.writeBuffer();
  return new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

export async function downloadChallanExcel(data: ChallanExportInput): Promise<void> {
  const blob = await generateChallanExcelBlob(data);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `SOHAM_Challan_${data.challanNumber || 'Draft'}.xlsx`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
