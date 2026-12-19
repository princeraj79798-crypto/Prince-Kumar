import type { BillingCycle, KycStatus, PaymentStatus, PolicyStatus } from '../types/insurance';

export function formatCurrency(amount: number, currency: 'INR' | 'USD' = 'INR'): string {
  const locale = currency === 'INR' ? 'en-IN' : 'en-US';
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    maximumFractionDigits: 0,
  }).format(Number.isFinite(amount) ? amount : 0);
}

export function formatCompactCurrency(amount: number, currency: 'INR' | 'USD' = 'INR'): string {
  if (currency === 'INR') {
    if (amount >= 10000000) return `₹${(amount / 10000000).toFixed(2)} Cr`;
    if (amount >= 100000) return `₹${(amount / 100000).toFixed(2)} L`;
    if (amount >= 1000) return `₹${(amount / 1000).toFixed(1)}K`;
    return `₹${Math.round(amount)}`;
  }
  if (amount >= 1000000) return `$${(amount / 1000000).toFixed(2)}M`;
  if (amount >= 1000) return `$${(amount / 1000).toFixed(1)}K`;
  return `$${Math.round(amount)}`;
}

export function formatDate(dateStr?: string): string {
  if (!dateStr) return '—';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

export function addDaysISO(days: number, fromDate?: string): string {
  const base = fromDate ? new Date(fromDate) : new Date();
  base.setDate(base.getDate() + days);
  return base.toISOString().slice(0, 10);
}

export function daysUntil(dateStr: string): number {
  const target = new Date(dateStr);
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  target.setHours(0, 0, 0, 0);
  return Math.ceil((target.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
}

export function annualizedPremium(amount: number, cycle: BillingCycle): number {
  switch (cycle) {
    case 'Monthly':
      return amount * 12;
    case 'Quarterly':
      return amount * 4;
    case 'Half-Yearly':
      return amount * 2;
    case 'Annual':
    default:
      return amount;
  }
}

export function generateCode(prefix: string): string {
  const stamp = Date.now().toString(36).toUpperCase().slice(-5);
  const rand = Math.floor(100 + Math.random() * 900);
  return `${prefix}-${stamp}${rand}`;
}

export function getInitials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('');
}

export function policyStatusTextClass(status: PolicyStatus): string {
  switch (status) {
    case 'Active':
      return 'text-emerald-700 font-medium';
    case 'Pending Renewal':
      return 'text-amber-700 font-medium';
    case 'Expired':
      return 'text-red-700 font-medium';
    case 'Cancelled':
      return 'text-slate-500 font-medium';
    default:
      return 'text-slate-700';
  }
}

export function paymentStatusTextClass(status: PaymentStatus): string {
  switch (status) {
    case 'Paid':
      return 'text-emerald-700 font-medium';
    case 'Pending':
      return 'text-amber-700 font-medium';
    case 'Overdue':
      return 'text-red-700 font-medium';
    default:
      return 'text-slate-700';
  }
}

export function kycStatusTextClass(status: KycStatus): string {
  switch (status) {
    case 'Verified':
      return 'text-emerald-700 font-medium';
    case 'Pending':
      return 'text-amber-700 font-medium';
    case 'Incomplete':
      return 'text-red-700 font-medium';
    default:
      return 'text-slate-700';
  }
}

export function downloadCSV(filename: string, headers: string[], rows: (string | number)[][]): void {
  const escapeCell = (cell: string | number) => {
    const str = String(cell ?? '');
    if (/[",\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csv = [headers.map(escapeCell).join(','), ...rows.map((r) => r.map(escapeCell).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
