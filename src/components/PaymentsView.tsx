import { useMemo, useState, type FormEvent } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  Plus,
  Search,
  CheckCircle2,
  Receipt,
  BellRing,
  Printer,
  Trash2,
  Download,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
  sanitizeString,
  stripUndefined,
  VALIDATION_BOUNDS,
} from '../lib/constants';
import {
  downloadCSV,
  formatCompactCurrency,
  formatCurrency,
  formatDate,
  generateCode,
  paymentStatusTextClass,
  todayISO,
} from '../lib/formatters';
import { Modal } from './Modal';
import { ConfirmDialog } from './ConfirmDialog';
import { EmptyState } from './EmptyState';
import { BrandMark } from './BrandMark';
import type {
  BusinessSettings,
  Payment,
  PaymentMethod,
  PaymentStatus,
  Policy,
} from '../types/insurance';

interface PaymentsViewProps {
  payments: Payment[];
  policies: Policy[];
  settings: BusinessSettings;
  uid: string;
  currency: 'INR' | 'USD';
  hasMore?: boolean;
  loadingMore?: boolean;
  onLoadMore?: () => void;
  onNotify: (type: 'success' | 'error' | 'info', msg: string) => void;
}

interface PaymentFormState {
  receiptNumber: string;
  policyId: string;
  amount: string;
  dueDate: string;
  paidDate: string;
  paymentMethod: PaymentMethod;
  status: PaymentStatus;
  notes: string;
}

function defaultPaymentForm(): PaymentFormState {
  return {
    receiptNumber: generateCode('PL-RCP'),
    policyId: '',
    amount: '',
    dueDate: todayISO(),
    paidDate: todayISO(),
    paymentMethod: 'UPI',
    status: 'Paid',
    notes: '',
  };
}

export function PaymentsView({
  payments,
  policies,
  settings,
  uid,
  currency,
  hasMore = false,
  loadingMore = false,
  onLoadMore,
  onNotify,
}: PaymentsViewProps) {
  const [statusFilter, setStatusFilter] = useState<PaymentStatus | 'All'>('All');
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<PaymentFormState>(defaultPaymentForm());
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [receiptTarget, setReceiptTarget] = useState<Payment | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Payment | null>(null);
  const [deleting, setDeleting] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return payments
      .filter((p) => (statusFilter === 'All' ? true : p.status === statusFilter))
      .filter((p) => {
        if (!q) return true;
        return (
          p.receiptNumber.toLowerCase().includes(q) ||
          p.policyNumber.toLowerCase().includes(q) ||
          p.customerName.toLowerCase().includes(q) ||
          p.paymentMethod.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => (b.paidDate || b.dueDate).localeCompare(a.paidDate || a.dueDate));
  }, [payments, statusFilter, search]);

  const totals = useMemo(() => {
    const paid = payments.filter((p) => p.status === 'Paid').reduce((s, p) => s + p.amount, 0);
    const pending = payments.filter((p) => p.status === 'Pending').reduce((s, p) => s + p.amount, 0);
    const overdue = payments.filter((p) => p.status === 'Overdue').reduce((s, p) => s + p.amount, 0);
    return { paid, pending, overdue };
  }, [payments]);

  const openCreate = () => {
    const base = defaultPaymentForm();
    if (policies[0]) {
      base.policyId = policies[0].id;
      base.amount = String(policies[0].premiumAmount);
    }
    setForm(base);
    setFormError('');
    setModalOpen(true);
  };

  const handlePolicySelect = (policyId: string) => {
    const pol = policies.find((p) => p.id === policyId);
    setForm((prev) => ({
      ...prev,
      policyId,
      amount: pol ? String(pol.premiumAmount) : prev.amount,
    }));
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError('');

    const receiptNumber = sanitizeString(form.receiptNumber, VALIDATION_BOUNDS.receiptNumMax);
    if (!VALIDATION_BOUNDS.idPattern.test(receiptNumber) || receiptNumber.length < 3) {
      setFormError('Receipt number must be 3–40 characters using letters, numbers, hyphens, or underscores.');
      return;
    }
    const policy = policies.find((p) => p.id === form.policyId);
    if (!policy) {
      setFormError('Please select a policy. Issue a policy first if none exist.');
      return;
    }
    const amount = Number(form.amount);
    if (!Number.isFinite(amount) || amount <= 0 || amount > VALIDATION_BOUNDS.premiumMax) {
      setFormError('Payment amount must be greater than zero.');
      return;
    }

    setSaving(true);
    try {
      const payload = stripUndefined({
        receiptNumber,
        policyId: policy.id,
        policyNumber: policy.policyNumber,
        category: policy.category,
        customerId: policy.customerId,
        customerName: policy.customerName,
        agentId: policy.agentId,
        agentName: policy.agentName,
        amount,
        dueDate: form.dueDate || todayISO(),
        paidDate: form.status === 'Paid' ? form.paidDate || todayISO() : undefined,
        paymentMethod: form.paymentMethod,
        status: form.status,
        notes: sanitizeString(form.notes, VALIDATION_BOUNDS.paymentNotesMax),
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await addDoc(collection(db, 'payments'), payload);
      onNotify('success', `Recorded ${form.status.toLowerCase()} payment ${receiptNumber}.`);
      setModalOpen(false);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'payments');
    } finally {
      setSaving(false);
    }
  };

  const handleMarkPaid = async (payment: Payment) => {
    try {
      await updateDoc(doc(db, 'payments', payment.id), {
        status: 'Paid',
        paidDate: todayISO(),
        updatedAt: serverTimestamp(),
      });
      onNotify('success', `Marked receipt ${payment.receiptNumber} as Paid.`);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `payments/${payment.id}`);
    }
  };

  const handleSendReminder = async (payment: Payment) => {
    try {
      const sentStamp = new Date().toISOString();
      const batch = writeBatch(db);
      batch.update(doc(db, 'payments', payment.id), {
        reminderSentAt: sentStamp,
        updatedAt: serverTimestamp(),
      });
      const notifRef = doc(collection(db, 'notifications'));
      batch.set(notifRef, {
        title: `Payment Reminder Sent`,
        message: `Reminder logged for ${payment.customerName} (${payment.policyNumber}) — ${formatCurrency(payment.amount, currency)} due ${formatDate(payment.dueDate)}.`,
        type: 'payment',
        priority: payment.status === 'Overdue' ? 'high' : 'medium',
        relatedEntityId: payment.id,
        relatedEntityType: 'payment',
        isRead: false,
        createdBy: uid,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      onNotify('success', `Payment reminder logged for ${payment.customerName}.`);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `payments/${payment.id}`);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteDoc(doc(db, 'payments', deleteTarget.id));
      onNotify('info', `Deleted payment record ${deleteTarget.receiptNumber}.`);
      setDeleteTarget(null);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `payments/${deleteTarget.id}`);
    } finally {
      setDeleting(false);
    }
  };

  const handleExport = () => {
    downloadCSV(
      `prince-life-payments-${todayISO()}.csv`,
      ['Receipt Number', 'Policy Number', 'Category', 'Customer', 'Amount', 'Method', 'Due Date', 'Paid Date', 'Status'],
      filtered.map((p) => [
        p.receiptNumber,
        p.policyNumber,
        p.category || '',
        p.customerName,
        p.amount,
        p.paymentMethod,
        p.dueDate,
        p.paidDate || '',
        p.status,
      ]),
    );
    onNotify('success', `Exported ${filtered.length} payment records.`);
  };

  return (
    <div className="space-y-5 animate-panel-in">
      {/* Financial Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs text-slate-500">Collected Premium</p>
          <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-emerald-700">
            {formatCompactCurrency(totals.paid, currency)}
          </p>
          <p className="text-xs text-slate-500 mt-0.5">{formatCurrency(totals.paid, currency)}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs text-slate-500">Pending Dues</p>
          <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-amber-700">
            {formatCompactCurrency(totals.pending, currency)}
          </p>
          <p className="text-xs text-slate-500 mt-0.5">{formatCurrency(totals.pending, currency)}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs text-slate-500">Overdue Balance</p>
          <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-red-700">
            {formatCompactCurrency(totals.overdue, currency)}
          </p>
          <p className="text-xs text-slate-500 mt-0.5">{formatCurrency(totals.overdue, currency)}</p>
        </div>
      </div>

      {/* Filter Bar & Actions */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 flex-1">
          <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg shrink-0">
            {(['All', ...PAYMENT_STATUSES] as const).map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => setStatusFilter(status)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  statusFilter === status
                    ? 'bg-white text-navy-900 shadow-sm'
                    : 'text-slate-600 hover:text-navy-900'
                }`}
              >
                {status}
              </button>
            ))}
          </div>
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search receipt, policy, customer, or method..."
              className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15 focus:border-navy-900"
            />
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExport}
            disabled={filtered.length === 0}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-navy-900 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-navy-900 rounded-lg hover:bg-navy-800 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Record Payment
          </button>
        </div>
      </div>

      {/* Table */}
      {filtered.length === 0 ? (
        <EmptyState
          title="No payment records found"
          description="Record premium collections, track pending dues, issue printable receipts, and send reminders."
          actionLabel="Record Payment"
          onAction={openCreate}
        />
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 text-left text-xs font-medium text-slate-500 border-b border-slate-200">
                  <th className="px-5 py-3">Receipt No.</th>
                  <th className="px-4 py-3">Customer & Policy</th>
                  <th className="px-4 py-3">Method</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3">Due / Paid</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((pay) => (
                  <tr key={pay.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="px-5 py-3.5 font-mono text-xs text-navy-900 whitespace-nowrap">
                      {pay.receiptNumber}
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <p className="font-medium text-slate-900">{pay.customerName}</p>
                      <p className="text-xs text-slate-500 font-mono">{pay.policyNumber}</p>
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-600 whitespace-nowrap">
                      {pay.paymentMethod}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono tabular-nums text-xs font-medium text-slate-900 whitespace-nowrap">
                      {formatCurrency(pay.amount, currency)}
                    </td>
                    <td className="px-4 py-3.5 text-xs whitespace-nowrap">
                      <p className="font-mono tabular-nums text-slate-700">
                        {formatDate(pay.paidDate || pay.dueDate)}
                      </p>
                      {pay.reminderSentAt && pay.status !== 'Paid' && (
                        <p className="text-[11px] text-gold-600">Reminder sent</p>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-xs whitespace-nowrap">
                      <span className={paymentStatusTextClass(pay.status)}>{pay.status}</span>
                    </td>
                    <td className="px-5 py-3.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        {pay.status !== 'Paid' && (
                          <>
                            <button
                              type="button"
                              onClick={() => void handleMarkPaid(pay)}
                              title="Mark as Paid"
                              className="p-1.5 rounded-md text-emerald-700 hover:bg-emerald-50 transition-colors"
                            >
                              <CheckCircle2 className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleSendReminder(pay)}
                              title="Send Payment Reminder"
                              className="p-1.5 rounded-md text-gold-600 hover:bg-gold-50 transition-colors"
                            >
                              <BellRing className="w-4 h-4" />
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => setReceiptTarget(pay)}
                          title="View Official Receipt"
                          className="p-1.5 rounded-md text-slate-600 hover:text-navy-900 hover:bg-slate-100 transition-colors"
                        >
                          <Receipt className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(pay)}
                          title="Delete record"
                          className="p-1.5 rounded-md text-slate-400 hover:text-red-700 hover:bg-red-50 transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {hasMore && onLoadMore && (
            <div className="px-5 py-3 border-t border-slate-100 bg-slate-50/50 text-center">
              <button
                type="button"
                onClick={onLoadMore}
                disabled={loadingMore}
                className="px-4 py-1.5 text-xs font-medium text-navy-900 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-60"
              >
                {loadingMore ? 'Loading more payments...' : 'Load more payments'}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Record Payment Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Record Premium Payment"
        subtitle="Creates a permanent payment ledger entry and receipt number."
        maxWidthClass="max-w-xl"
      >
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          {formError && (
            <div className="px-3.5 py-2.5 rounded-lg border border-red-200 bg-red-50 text-xs text-red-700">
              {formError}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block">
              <span className="text-xs font-medium text-slate-700">Receipt Number *</span>
              <input
                type="text"
                required
                value={form.receiptNumber}
                onChange={(e) => setForm({ ...form, receiptNumber: e.target.value.toUpperCase() })}
                className="mt-1 w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15 focus:border-navy-900"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-700">Status *</span>
              <select
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value as PaymentStatus })}
                className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15 focus:border-navy-900"
              >
                {PAYMENT_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </label>
            <label className="block sm:col-span-2">
              <span className="text-xs font-medium text-slate-700">Policy *</span>
              <select
                required
                value={form.policyId}
                onChange={(e) => handlePolicySelect(e.target.value)}
                className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15 focus:border-navy-900"
              >
                <option value="">Select policy...</option>
                {policies.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.policyNumber} — {p.customerName} ({formatCurrency(p.premiumAmount, currency)})
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-700">Amount ({currency}) *</span>
              <input
                type="number"
                required
                min="1"
                step="any"
                value={form.amount}
                onChange={(e) => setForm({ ...form, amount: e.target.value })}
                className="mt-1 w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15 focus:border-navy-900"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-700">Payment Method *</span>
              <select
                value={form.paymentMethod}
                onChange={(e) => setForm({ ...form, paymentMethod: e.target.value as PaymentMethod })}
                className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15 focus:border-navy-900"
              >
                {PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-700">Due Date *</span>
              <input
                type="date"
                required
                value={form.dueDate}
                onChange={(e) => setForm({ ...form, dueDate: e.target.value })}
                className="mt-1 w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15 focus:border-navy-900"
              />
            </label>
            {form.status === 'Paid' && (
              <label className="block">
                <span className="text-xs font-medium text-slate-700">Paid Date *</span>
                <input
                  type="date"
                  required
                  value={form.paidDate}
                  onChange={(e) => setForm({ ...form, paidDate: e.target.value })}
                  className="mt-1 w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15 focus:border-navy-900"
                />
              </label>
            )}
            <label className="block sm:col-span-2">
              <span className="text-xs font-medium text-slate-700">Notes</span>
              <textarea
                rows={2}
                maxLength={VALIDATION_BOUNDS.paymentNotesMax}
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                placeholder="Transaction reference or cheque number..."
                className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15 focus:border-navy-900"
              />
            </label>
          </div>
          <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 text-sm font-medium text-white bg-navy-900 rounded-lg hover:bg-navy-800 disabled:opacity-60"
            >
              {saving ? 'Saving...' : 'Save Payment'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Official Printable Receipt Modal */}
      {receiptTarget && (
        <Modal
          open={!!receiptTarget}
          onClose={() => setReceiptTarget(null)}
          title="Official Payment Receipt"
          maxWidthClass="max-w-xl"
        >
          <div id="printable-receipt" className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-5">
              <div className="flex items-center gap-3">
                <BrandMark className="w-10 h-10 shrink-0" />
                <div>
                  <h3 className="font-serif text-lg font-bold text-navy-900 leading-none">
                    {settings.companyName}
                  </h3>
                  <p className="text-xs text-gold-600 mt-1">{settings.tagline}</p>
                  {settings.licenseNumber && (
                    <p className="text-[11px] font-mono text-slate-500 mt-1">
                      License: {settings.licenseNumber}
                    </p>
                  )}
                </div>
              </div>
              <div className="text-right">
                <p className="text-xs text-slate-500">Receipt No.</p>
                <p className="text-sm font-mono font-semibold text-navy-900">
                  {receiptTarget.receiptNumber}
                </p>
                <p className={`text-xs mt-1 ${paymentStatusTextClass(receiptTarget.status)}`}>
                  {receiptTarget.status}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4 text-xs">
              <div>
                <span className="text-slate-400 block">Policyholder</span>
                <span className="text-sm font-semibold text-navy-900">
                  {receiptTarget.customerName}
                </span>
              </div>
              <div className="text-right">
                <span className="text-slate-400 block">Policy Number</span>
                <span className="text-sm font-mono font-medium text-navy-900">
                  {receiptTarget.policyNumber}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block">Insurance Category</span>
                <span className="text-slate-800">{receiptTarget.category || 'Insurance Policy'}</span>
              </div>
              <div className="text-right">
                <span className="text-slate-400 block">Payment Method</span>
                <span className="text-slate-800">{receiptTarget.paymentMethod}</span>
              </div>
              <div>
                <span className="text-slate-400 block">Due Date</span>
                <span className="font-mono text-slate-800">{formatDate(receiptTarget.dueDate)}</span>
              </div>
              <div className="text-right">
                <span className="text-slate-400 block">Payment Date</span>
                <span className="font-mono text-slate-800">
                  {receiptTarget.paidDate ? formatDate(receiptTarget.paidDate) : 'Pending'}
                </span>
              </div>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 flex items-center justify-between">
              <span className="text-sm font-medium text-slate-700">Total Premium Amount</span>
              <span className="text-xl font-bold font-mono tabular-nums text-navy-900">
                {formatCurrency(receiptTarget.amount, currency)}
              </span>
            </div>

            {receiptTarget.notes && (
              <p className="text-xs text-slate-600">Reference Note: {receiptTarget.notes}</p>
            )}

            <div className="pt-4 border-t border-slate-100 text-[11px] text-slate-500 flex flex-wrap items-center justify-between gap-2">
              <span>{settings.branchAddress || 'Prince Life Corporate Office'}</span>
              <span>{settings.supportEmail || 'support@princelife.in'}</span>
            </div>
          </div>

          <div className="mt-5 flex items-center justify-end gap-3 no-print">
            <button
              type="button"
              onClick={() => setReceiptTarget(null)}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
            >
              Close
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 px-5 py-2 text-sm font-medium text-white bg-navy-900 rounded-lg hover:bg-navy-800"
            >
              <Printer className="w-4 h-4" />
              Print Receipt
            </button>
          </div>
        </Modal>
      )}

      <ConfirmDialog
        open={!!deleteTarget}
        title="Delete Payment Record"
        message={`Remove receipt ${deleteTarget?.receiptNumber} (${deleteTarget ? formatCurrency(deleteTarget.amount, currency) : ''}) from the ledger?`}
        loading={deleting}
        onConfirm={() => void confirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
