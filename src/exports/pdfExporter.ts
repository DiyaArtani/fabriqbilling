import { jsPDF } from 'jspdf';
import type { ChallanExportInput } from './excelExporter';
import type { ChallanLineItem } from '../types/challan';
import { formatNumberIN } from '../utils/formatters';

const LIGHT_BLUE: [number, number, number] = [220, 230, 241];
const LIGHT_GREY: [number, number, number] = [242, 242, 242];
const RED_TEXT: [number, number, number] = [255, 0, 0];
const BLACK: [number, number, number] = [0, 0, 0];

// Proportional widths matching Columns A..J (sum = 190mm on A4 portrait with 10mm margins)
const COL_W = {
  A: 12.2, // Sr No.
  B: 22.7, // JC No.
  C: 22.7, // MK No.
  D: 20.9, // ITEM 1
  E: 20.9, // ITEM 2
  F: 17.5, // ITEM 3 -> D+E+F = 59.3
  G: 12.2, // QTY 1
  H: 12.2, // QTY 2 -> G+H = 24.4
  I: 22.7, // RATE
  J: 26.0, // AMOUNT
};

function sumCols(keys: Array<keyof typeof COL_W>): number {
  return keys.reduce((acc, k) => acc + COL_W[k], 0);
}

function detectImageFormat(dataUrl: string): 'PNG' | 'JPEG' {
  if (dataUrl.toLowerCase().includes('image/png')) return 'PNG';
  return 'JPEG';
}

export function generateChallanPdfDoc(data: ChallanExportInput): jsPDF {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const leftX = 10;
  const totalW = 190;

  const colStart = {
    A: leftX,
    B: leftX + COL_W.A,
    C: leftX + sumCols(['A', 'B']),
    D: leftX + sumCols(['A', 'B', 'C']),
    F: leftX + sumCols(['A', 'B', 'C', 'D', 'E']),
    G: leftX + sumCols(['A', 'B', 'C', 'D', 'E', 'F']),
    H: leftX + sumCols(['A', 'B', 'C', 'D', 'E', 'F', 'G']),
    I: leftX + sumCols(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']),
    J: leftX + sumCols(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I']),
  };

  const wAB = COL_W.A + COL_W.B;
  const wCE = COL_W.C + COL_W.D + COL_W.E;
  const wFH = COL_W.F + COL_W.G + COL_W.H;
  const wIJ = COL_W.I + COL_W.J;
  const wFG = COL_W.F + COL_W.G;
  const wHJ = COL_W.H + COL_W.I + COL_W.J;
  const wAE = sumCols(['A', 'B', 'C', 'D', 'E']);
  const wBF = sumCols(['B', 'C', 'D', 'E', 'F']);
  const wDF = sumCols(['D', 'E', 'F']);
  const wGH = COL_W.G + COL_W.H;
  const wAF = sumCols(['A', 'B', 'C', 'D', 'E', 'F']);
  const wGJ = sumCols(['G', 'H', 'I', 'J']);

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

  const rowH = rowsToRender.length <= 15 ? 7.8 : rowsToRender.length <= 20 ? 6.8 : 6.4;

  const drawRect = (
    x: number,
    y: number,
    w: number,
    h: number,
    fill?: [number, number, number],
    lineWidth = 0.25
  ) => {
    doc.setDrawColor(...BLACK);
    doc.setLineWidth(lineWidth);
    if (fill) {
      doc.setFillColor(...fill);
      doc.rect(x, y, w, h, 'FD');
    } else {
      doc.rect(x, y, w, h, 'S');
    }
  };

  const drawTextCentered = (
    text: string,
    x: number,
    y: number,
    w: number,
    h: number,
    options: {
      font?: 'helvetica' | 'times';
      style?: 'normal' | 'bold';
      size?: number;
      color?: [number, number, number];
      align?: 'center' | 'left' | 'right';
      padX?: number;
    } = {}
  ) => {
    const {
      font = 'helvetica',
      style = 'normal',
      size = 9.5,
      color = BLACK,
      align = 'center',
      padX = 1.8,
    } = options;
    doc.setFont(font, style);
    doc.setFontSize(size);
    doc.setTextColor(...color);

    const maxW = Math.max(4, w - padX * 2);
    const lines = doc.splitTextToSize(text || '', maxW) as string[];
    const lineHeight = size * 0.3527 * 1.18;
    const totalTextH = lines.length * lineHeight;
    let startY = y + (h - totalTextH) / 2 + lineHeight * 0.78;

    if (lines.length === 1) {
      startY = y + h / 2 + size * 0.12;
    }

    lines.forEach((line, idx) => {
      let tx = x + w / 2;
      if (align === 'left') tx = x + padX;
      if (align === 'right') tx = x + w - padX;
      doc.text(line, tx, startY + idx * lineHeight, { align });
    });
  };

  let y = 10;
  const pageStartY = y;

  // Row 1: Tagline
  const r1H = 7;
  drawRect(leftX, y, totalW, r1H);
  drawTextCentered(data.business.tagline || 'HAR HAR MAHADEV', leftX, y, totalW, r1H, {
    style: 'bold',
    size: 9.5,
  });
  y += r1H;

  // Row 2: Red Soham Heading (with logo directly before business name)
  const r2H = 19;
  drawRect(leftX, y, totalW, r2H, LIGHT_BLUE);
  const bizTitle = data.business.businessName || 'Soham';
  if (data.business.logoDataUrl) {
    try {
      doc.setFont('times', 'bold');
      doc.setFontSize(32);
      const titleW = doc.getTextWidth(bizTitle);
      const imgProps = doc.getImageProperties(data.business.logoDataUrl);
      const ratio = imgProps.width && imgProps.height ? imgProps.width / imgProps.height : 1;
      const logoH = 14.5;
      const logoW = Math.min(26, Math.max(8, logoH * ratio));
      const gap = 3.5;
      const groupW = logoW + gap + titleW;
      const startX = Math.max(leftX + 3, leftX + (totalW - groupW) / 2);

      doc.addImage(
        data.business.logoDataUrl,
        detectImageFormat(data.business.logoDataUrl),
        startX,
        y + (r2H - logoH) / 2,
        logoW,
        logoH
      );

      doc.setFont('times', 'bold');
      doc.setFontSize(32);
      doc.setTextColor(...RED_TEXT);
      const baselineY = y + r2H / 2 + 32 * 0.12;
      doc.text(bizTitle, startX + logoW + gap, baselineY);
    } catch {
      drawTextCentered(bizTitle, leftX, y, totalW, r2H, {
        font: 'times',
        style: 'bold',
        size: 32,
        color: RED_TEXT,
      });
    }
  } else {
    drawTextCentered(bizTitle, leftX, y, totalW, r2H, {
      font: 'times',
      style: 'bold',
      size: 32,
      color: RED_TEXT,
    });
  }
  y += r2H;

  // Row 3: Address
  const r3H = 7.2;
  drawRect(leftX, y, totalW, r3H, LIGHT_GREY);
  drawTextCentered(data.business.address || 'ULHASNAGAR 421005', leftX, y, totalW, r3H, {
    style: 'bold',
    size: 9.5,
  });
  y += r3H;

  // Row 4 & 5: To / Challan No / Date
  const r4H = 8;
  const r5H = 8;
  drawRect(colStart.A, y, wAB, r4H + r5H);
  drawTextCentered('To :', colStart.A, y, wAB, r4H + r5H, { style: 'bold', size: 10.5 });

  drawRect(colStart.C, y, wCE, r4H + r5H);
  const custText = data.customerAddress ? `${data.customerName}\n${data.customerAddress}` : data.customerName;
  drawTextCentered(custText, colStart.C, y, wCE, r4H + r5H, { style: 'bold', size: 10 });

  drawRect(colStart.F, y, wFH, r4H);
  drawTextCentered('Challan no. :', colStart.F, y, wFH, r4H, { style: 'bold', size: 9.5 });
  drawRect(colStart.I, y, wIJ, r4H);
  drawTextCentered(String(data.challanNumber || ''), colStart.I, y, wIJ, r4H, { style: 'bold', size: 10.5 });

  drawRect(colStart.F, y + r4H, wFH, r5H);
  drawTextCentered('Date:', colStart.F, y + r4H, wFH, r5H, { style: 'bold', size: 9.5 });
  drawRect(colStart.I, y + r4H, wIJ, r5H);
  drawTextCentered(data.date || '', colStart.I, y + r4H, wIJ, r5H, { style: 'bold', size: 9.5 });
  y += r4H + r5H;

  // Row 6 & 7: Maker / Packing
  const r67H = 16;
  drawRect(colStart.A, y, wAB, r67H);
  drawTextCentered('Maker :', colStart.A, y, wAB, r67H, { font: 'times', style: 'bold', size: 13 });

  drawRect(colStart.C, y, wCE, r67H);
  drawTextCentered(data.makerName || '', colStart.C, y, wCE, r67H, { style: 'bold', size: 10 });

  drawRect(colStart.F, y, wFG, r67H);
  drawTextCentered('Packing :', colStart.F, y, wFG, r67H, { font: 'times', style: 'bold', size: 13 });

  drawRect(colStart.H, y, wHJ, r67H);
  drawTextCentered(data.packingName || '', colStart.H, y, wHJ, r67H, { style: 'bold', size: 10 });
  y += r67H;

  // Row 8 & 9: Blank left + Bags
  const r8H = 7.5;
  const r9H = 7.5;
  drawRect(colStart.A, y, wAE, r8H + r9H);
  drawRect(colStart.F, y, wFG, r8H + r9H);
  drawTextCentered('Bags :', colStart.F, y, wFG, r8H + r9H, { font: 'times', style: 'bold', size: 13 });
  drawRect(colStart.H, y, wHJ, r8H);
  drawTextCentered(data.bagsName || '', colStart.H, y, wHJ, r8H, { style: 'bold', size: 10 });
  drawRect(colStart.H, y + r8H, wHJ, r9H);
  y += r8H + r9H;

  // Table Header Renderer (reusable across pages if >26 rows)
  const drawTableHeader = (startY: number): number => {
    const h1 = 7.2;
    const h2 = 7.2;
    drawRect(colStart.A, startY, COL_W.A, h1 + h2, LIGHT_BLUE, 0.35);
    drawTextCentered('Sr No.', colStart.A, startY, COL_W.A, h1 + h2, { style: 'bold', size: 9 });

    drawRect(colStart.B, startY, wBF, h1, LIGHT_BLUE, 0.35);
    drawTextCentered('Description of Goods', colStart.B, startY, wBF, h1, { style: 'bold', size: 9 });

    drawRect(colStart.B, startY + h1, COL_W.B, h2, LIGHT_BLUE, 0.35);
    drawTextCentered('JC No.', colStart.B, startY + h1, COL_W.B, h2, { style: 'bold', size: 9 });

    drawRect(colStart.C, startY + h1, COL_W.C, h2, LIGHT_BLUE, 0.35);
    drawTextCentered('MK No.', colStart.C, startY + h1, COL_W.C, h2, { style: 'bold', size: 9 });

    drawRect(colStart.D, startY + h1, wDF, h2, LIGHT_BLUE, 0.35);
    drawTextCentered('ITEM', colStart.D, startY + h1, wDF, h2, { style: 'bold', size: 9 });

    drawRect(colStart.G, startY, wGH, h1 + h2, LIGHT_BLUE, 0.35);
    drawTextCentered('QTY', colStart.G, startY, wGH, h1 + h2, { style: 'bold', size: 9 });

    drawRect(colStart.I, startY, COL_W.I, h1 + h2, LIGHT_BLUE, 0.35);
    drawTextCentered('RATE', colStart.I, startY, COL_W.I, h1 + h2, { style: 'bold', size: 9 });

    drawRect(colStart.J, startY, COL_W.J, h1 + h2, LIGHT_BLUE, 0.35);
    drawTextCentered('AMOUNT', colStart.J, startY, COL_W.J, h1 + h2, { style: 'bold', size: 9 });

    return startY + h1 + h2;
  };

  y = drawTableHeader(y);

  // Render rows with automatic page break only when exceeding A4 printable space
  const footerReserveH = 38;
  const maxPageY = 287 - footerReserveH;

  rowsToRender.forEach((row, idx) => {
    if (y + rowH > maxPageY && idx < rowsToRender.length) {
      drawRect(leftX, pageStartY, totalW, y - pageStartY, undefined, 0.55);
      doc.addPage();
      y = 12;
      y = drawTableHeader(y);
    }

    drawRect(colStart.A, y, COL_W.A, rowH);
    drawTextCentered(String(idx + 1), colStart.A, y, COL_W.A, rowH, { style: 'bold', size: 9 });

    drawRect(colStart.B, y, COL_W.B, rowH);
    drawTextCentered(row.jcNo || '', colStart.B, y, COL_W.B, rowH, { size: 9 });

    drawRect(colStart.C, y, COL_W.C, rowH);
    drawTextCentered(row.mkNo || '', colStart.C, y, COL_W.C, rowH, { size: 9 });

    drawRect(colStart.D, y, wDF, rowH);
    drawTextCentered(row.itemName || '', colStart.D, y, wDF, rowH, {
      size: 9,
      align: 'left',
      padX: 2.2,
    });

    const hasQty = row.qty !== '' && row.qty !== null && row.qty !== undefined;
    drawRect(colStart.G, y, wGH, rowH);
    drawTextCentered(hasQty ? formatNumberIN(row.qty, 3) : '', colStart.G, y, wGH, rowH, { size: 9 });

    const hasRate = row.rate !== '' && row.rate !== null && row.rate !== undefined;
    drawRect(colStart.I, y, COL_W.I, rowH);
    drawTextCentered(hasRate ? formatNumberIN(row.rate, 2) : '', colStart.I, y, COL_W.I, rowH, {
      size: 9,
      align: 'right',
    });

    drawRect(colStart.J, y, COL_W.J, rowH);
    drawTextCentered(hasQty && hasRate ? formatNumberIN(row.amount, 2) : '', colStart.J, y, COL_W.J, rowH, {
      size: 9,
      align: 'right',
    });

    y += rowH;
  });

  // Totals Row
  const totH = 8;
  drawRect(colStart.A, y, COL_W.A, totH, LIGHT_BLUE);
  drawRect(colStart.B, y, wBF, totH, LIGHT_BLUE);
  drawTextCentered('Total QTY', colStart.B, y, wBF, totH, { style: 'bold', size: 9.5 });

  drawRect(colStart.G, y, wGH, totH, LIGHT_BLUE);
  drawTextCentered(formatNumberIN(data.totalQty, 3), colStart.G, y, wGH, totH, { style: 'bold', size: 9.5 });

  drawRect(colStart.I, y, COL_W.I, totH, LIGHT_BLUE);
  drawTextCentered('Total', colStart.I, y, COL_W.I, totH, { style: 'bold', size: 9.5 });

  drawRect(colStart.J, y, COL_W.J, totH, LIGHT_BLUE);
  drawTextCentered(formatNumberIN(data.totalAmount, 2), colStart.J, y, COL_W.J, totH, {
    style: 'bold',
    size: 9.5,
    align: 'right',
  });
  y += totH;

  // Bottom Light Blue Bar
  const barH = 8;
  drawRect(leftX, y, totalW, barH, LIGHT_BLUE);
  drawTextCentered(formatNumberIN(data.totalAmount, 2), leftX, y, totalW, barH, {
    style: 'bold',
    size: 9.5,
  });
  y += barH;

  // Signature Block
  const sigTopH = 14;
  const sigBotH = 7.5;
  drawRect(colStart.A, y, wAF, sigTopH + sigBotH, undefined, 0.35);
  drawRect(colStart.G, y, wGJ, sigTopH, undefined, 0.35);
  drawTextCentered(`For ${data.business.proprietorName || 'Soham Washers'}`, colStart.G, y, wGJ, sigTopH, {
    font: 'times',
    style: 'bold',
    size: 13.5,
  });
  drawRect(colStart.G, y + sigTopH, wGJ, sigBotH, undefined, 0.35);
  drawTextCentered(
    data.business.signatoryTitle || 'Authorised Signatory/Prop',
    colStart.G,
    y + sigTopH,
    wGJ,
    sigBotH,
    { style: 'bold', size: 8.5 }
  );
  y += sigTopH + sigBotH;

  // Heavy Outer Frame
  drawRect(leftX, pageStartY, totalW, y - pageStartY, undefined, 0.55);

  return doc;
}

export function downloadChallanPdf(data: ChallanExportInput): void {
  const doc = generateChallanPdfDoc(data);
  doc.save(`SOHAM_Challan_${data.challanNumber || 'Draft'}.pdf`);
}
