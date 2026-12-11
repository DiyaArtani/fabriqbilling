import type { ChallanLineItem } from '../types/challan';

export function formatINR(value: number | string | null | undefined): string {
  const num = Number(value);
  if (value === '' || value === null || value === undefined || Number.isNaN(num)) {
    return '₹0.00';
  }
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(num);
}

export function formatNumberIN(value: number | string | null | undefined, decimals = 2): string {
  const num = Number(value);
  if (value === '' || value === null || value === undefined || Number.isNaN(num)) {
    return '0';
  }
  const hasFraction = Math.abs(num % 1) > 0.0001;
  return new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: hasFraction ? decimals : 0,
    maximumFractionDigits: decimals,
  }).format(num);
}

export function getTodayDDMMYYYY(): string {
  const now = new Date();
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const yyyy = now.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

export function ddmmyyyyToIsoInput(ddmmyyyy: string): string {
  const parts = ddmmyyyy.split('/');
  if (parts.length !== 3) return '';
  const [dd, mm, yyyy] = parts;
  return `${yyyy}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}`;
}

export function isoInputToDdmmyyyy(iso: string): string {
  const parts = iso.split('-');
  if (parts.length !== 3) return '';
  const [yyyy, mm, dd] = parts;
  return `${dd}/${mm}/${yyyy}`;
}

export function parseDdmmyyyyTimestamp(ddmmyyyy: string): number {
  const parts = ddmmyyyy.split('/');
  if (parts.length !== 3) return 0;
  const [dd, mm, yyyy] = parts.map(Number);
  return new Date(yyyy, (mm || 1) - 1, dd || 1).getTime();
}

export function createEmptyRows(count = 15): ChallanLineItem[] {
  return Array.from({ length: count }, (_, idx) => ({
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
  }));
}

export function calculateRowAmount(qty: number | '', rate: number | ''): number {
  if (qty === '' || rate === '') return 0;
  const q = Number(qty);
  const r = Number(rate);
  if (Number.isNaN(q) || Number.isNaN(r) || q < 0 || r < 0) return 0;
  return Math.round(q * r * 100) / 100;
}

export function calculateTotals(items: ChallanLineItem[]): { totalQty: number; totalAmount: number } {
  let totalQty = 0;
  let totalAmount = 0;
  for (const row of items) {
    if (row.qty !== '' && !Number.isNaN(Number(row.qty))) {
      totalQty += Math.max(0, Number(row.qty));
    }
    totalAmount += Number(row.amount) || 0;
  }
  return {
    totalQty: Math.round(totalQty * 1000) / 1000,
    totalAmount: Math.round(totalAmount * 100) / 100,
  };
}
