import { useMemo, useState, type FormEvent } from 'react';
import {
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
  Pencil,
  Trash2,
  Mail,
  Phone,
  MapPin,
  FileText,
  Download,
  X,
} from 'lucide-react';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  CATEGORY_SHORT_LABELS,
  KYC_STATUSES,
  sanitizeString,
  stripUndefined,
  VALIDATION_BOUNDS,
} from '../lib/constants';
import {
  downloadCSV,
  formatCurrency,
  formatDate,
  getInitials,
  kycStatusTextClass,
  paymentStatusTextClass,
  policyStatusTextClass,
  todayISO,
} from '../lib/formatters';
import { buildNewCustomerMessage, buildWhatsAppUrl, sendWhatsAppAutoAlert } from '../lib/whatsapp';
import { Modal } from './Modal';
import { ConfirmDialog } from './ConfirmDialog';
import { EmptyState } from './EmptyState';
import type { Customer, KycStatus, Payment, Policy } from '../types/insurance';

interface CustomersViewProps {
  customers: Customer[];
  policies: Policy[];
  payments: Payment[];
  uid: string;
  currency: 'INR' | 'USD';
  whatsappNumber?: string;
  hasMore?: boolean;
  loadingMore?: boolean;
  onLoadMore?: () => void;
  onNotify: (
    type: 'success' | 'error' | 'info',
    msg: string,
    options?: { whatsappUrl?: string; actionLabel?: string },
  ) => void;
}

interface CustomerFormState {
  fullName: string;
  email: string;
  phone: string;
  address: string;
  city: string;
  dateOfBirth: string;
  nomineeName: string;
  occupation: string;
  kycStatus: KycStatus;
  joinedDate: string;
  notes: string;
}

function blankCustomerForm(): CustomerFormState {
  return {
    fullName: '',
    email: '',
    phone: '',
    address: '',
    city: '',
    dateOfBirth: '',
    nomineeName: '',
    occupation: '',
    kycStatus: 'Pending',
    joinedDate: todayISO(),
    notes: '',
  };
}

export function CustomersView({
  customers,
  policies,
  payments,
  uid,
  currency,
  whatsappNumber,
  hasMore = false,
  loadingMore = false,
  onLoadMore,
  onNotify,
}: CustomersViewProps) {
  const [search, setSearch] = useState('');
  const [kycFilter, setKycFilter] = useState<KycStatus | 'All'>('All');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [form, setForm] = useState<CustomerFormState>(blankCustomerForm());
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Customer | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return customers
      .filter((c) => (kycFilter === 'All' ? true : c.kycStatus === kycFilter))
      .filter((c) => {
        if (!q) return true;
        return (
          c.fullName.toLowerCase().includes(q) ||
          c.email.toLowerCase().includes(q) ||
          c.phone.toLowerCase().includes(q) ||
          (c.city || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.joinedDate.localeCompare(a.joinedDate));
  }, [customers, search, kycFilter]);

  const policyCountByCustomer = useMemo(() => {
    const map: Record<string, number> = {};
    for (const p of policies) {
      map[p.customerId] = (map[p.customerId] || 0) + 1;
    }
    return map;
  }, [policies]);

  const selectedPolicies = useMemo(() => {
    if (!selectedCustomer) return [];
    return policies.filter((p) => p.customerId === selectedCustomer.id);
  }, [selectedCustomer, policies]);

  const selectedPayments = useMemo(() => {
    if (!selectedCustomer) return [];
    return payments.filter((p) => p.customerId === selectedCustomer.id);
  }, [selectedCustomer, payments]);

  const openCreate = () => {
    setEditing(null);
    setForm(blankCustomerForm());
    setFormError('');
    setModalOpen(true);
  };

  const openEdit = (customer: Customer) => {
    setEditing(customer);
    setForm({
      fullName: customer.fullName,
      email: customer.email,
      phone: customer.phone,
      address: customer.address || '',
      city: customer.city || '',
      dateOfBirth: customer.dateOfBirth || '',
      nomineeName: customer.nomineeName || '',
      occupation: customer.occupation || '',
      kycStatus: customer.kycStatus,
      joinedDate: customer.joinedDate,
      notes: customer.notes || '',
    });
    setFormError('');
    setModalOpen(true);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError('');

    const fullName = sanitizeString(form.fullName, VALIDATION_BOUNDS.displayNameMax);
    const email = sanitizeString(form.email, VALIDATION_BOUNDS.emailMax);
    const phone = sanitizeString(form.phone, VALIDATION_BOUNDS.phoneMax);

    if (!fullName) {
      setFormError('Full name is required.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setFormError('Please enter a valid email address.');
      return;
    }
    if (phone.length < VALIDATION_BOUNDS.phoneMin) {
      setFormError('Please enter a valid phone number.');
      return;
    }

    setSaving(true);
    try {
      const payload = stripUndefined({
        fullName,
        email,
        phone,
        address: sanitizeString(form.address, VALIDATION_BOUNDS.addressMax),
        city: sanitizeString(form.city, VALIDATION_BOUNDS.cityMax),
        dateOfBirth: form.dateOfBirth,
        nomineeName: sanitizeString(form.nomineeName, VALIDATION_BOUNDS.displayNameMax),
        occupation: sanitizeString(form.occupation, 100),
        kycStatus: form.kycStatus,
        joinedDate: form.joinedDate || todayISO(),
        notes: sanitizeString(form.notes, VALIDATION_BOUNDS.notesMax),
        updatedAt: serverTimestamp(),
      });

      if (editing) {
        await updateDoc(doc(db, 'customers', editing.id), payload);
        if (selectedCustomer?.id === editing.id) {
          setSelectedCustomer({ ...editing, ...(payload as Partial<Customer>) });
        }
        onNotify('success', `Updated customer profile for ${fullName}.`);
      } else {
        const batch = writeBatch(db);
        const customerRef = doc(collection(db, 'customers'));
        const notifRef = doc(collection(db, 'notifications'));
        batch.set(customerRef, {
          ...payload,
          createdBy: uid,
          createdAt: serverTimestamp(),
        });
        batch.set(notifRef, {
          title: 'New Customer Added',
          message: `${fullName} was added to Prince Life client directory.`,
          type: 'customer',
          priority: 'low',
          relatedEntityId: customerRef.id,
          relatedEntityType: 'customer',
          isRead: false,
          createdBy: uid,
          createdAt: serverTimestamp(),
        });
        await batch.commit();
        const waText = buildNewCustomerMessage({
          fullName,
          phone,
          email,
          city: sanitizeString(form.city, VALIDATION_BOUNDS.cityMax),
          address: sanitizeString(form.address, VALIDATION_BOUNDS.addressMax),
          dateOfBirth: form.dateOfBirth,
          occupation: sanitizeString(form.occupation, 100),
          nomineeName: sanitizeString(form.nomineeName, VALIDATION_BOUNDS.displayNameMax),
          kycStatus: form.kycStatus,
          joinedDate: form.joinedDate || todayISO(),
          notes: sanitizeString(form.notes, VALIDATION_BOUNDS.notesMax),
        });
        const waUrl = buildWhatsAppUrl(whatsappNumber, waText);
        const sendRes = await sendWhatsAppAutoAlert(auth.currentUser, {
          eventType: 'new_customer',
          text: waText,
        });
        onNotify(
          'success',
          sendRes.sent
            ? `Added new customer ${fullName} and sent WhatsApp alert automatically.`
            : `Added new customer ${fullName}.`,
          {
            whatsappUrl: waUrl,
            actionLabel: sendRes.sent ? 'Open WhatsApp' : 'Send Alert on WhatsApp',
          },
        );
      }
      setModalOpen(false);
    } catch (error) {
      handleFirestoreError(error, editing ? OperationType.UPDATE : OperationType.CREATE, 'customers');
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteDoc(doc(db, 'customers', deleteTarget.id));
      if (selectedCustomer?.id === deleteTarget.id) setSelectedCustomer(null);
      onNotify('info', `Deleted customer ${deleteTarget.fullName}.`);
      setDeleteTarget(null);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `customers/${deleteTarget.id}`);
    } finally {
      setDeleting(false);
    }
  };

  const handleExport = () => {
    downloadCSV(
      `prince-life-customers-${todayISO()}.csv`,
      ['Full Name', 'Occupation', 'Email', 'Phone', 'Address', 'City', 'Date of Birth', 'Nominee', 'KYC Status', 'Policies', 'Joined Date', 'Notes'],
      filtered.map((c) => [
        c.fullName,
        c.occupation || '',
        c.email,
        c.phone,
        c.address || '',
        c.city || '',
        c.dateOfBirth || '',
        c.nomineeName || '',
        c.kycStatus,
        policyCountByCustomer[c.id] || 0,
        c.joinedDate,
        c.notes || '',
      ]),
    );
    onNotify('success', `Exported ${filtered.length} customers to CSV.`);
  };

  return (
    <div className="space-y-5 animate-panel-in">
      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-1 flex-col sm:flex-row items-stretch sm:items-center gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, email, phone, or city..."
              className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15 focus:border-navy-900"
            />
          </div>
          <select
            value={kycFilter}
            onChange={(e) => setKycFilter(e.target.value as KycStatus | 'All')}
            aria-label="Filter by KYC status"
            className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15 focus:border-navy-900"
          >
            <option value="All">All KYC Statuses</option>
            {KYC_STATUSES.map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExport}
            disabled={filtered.length === 0}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-navy-900 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-navy-900 rounded-lg hover:bg-navy-800 transition-colors whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Add Customer
          </button>
        </div>
      </div>

      {/* Customer Directory Grid / Table */}
      {filtered.length === 0 ? (
        <EmptyState
          title="No customers found"
          description={
            customers.length === 0
              ? 'Add your first policyholder to track contact details, KYC status, and complete policy history.'
              : 'No customers match your current search or KYC filter.'
          }
          actionLabel="Add Customer"
          onAction={openCreate}
        />
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 text-left text-xs font-medium text-slate-500 border-b border-slate-200 whitespace-nowrap">
                  <th className="px-5 py-3">Customer</th>
                  <th className="px-4 py-3">Contact</th>
                  <th className="px-4 py-3">Address & City</th>
                  <th className="px-4 py-3">DOB</th>
                  <th className="px-4 py-3">Nominee</th>
                  <th className="px-4 py-3 text-right">Policies</th>
                  <th className="px-4 py-3">KYC</th>
                  <th className="px-4 py-3">Joined</th>
                  <th className="px-4 py-3">Notes</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((c) => (
                  <tr
                    key={c.id}
                    onClick={() => setSelectedCustomer(c)}
                    className="hover:bg-slate-50 cursor-pointer transition-colors"
                  >
                    <td className="px-5 py-3.5 whitespace-nowrap">
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-full bg-navy-900 text-gold-300 text-xs font-semibold flex items-center justify-center shrink-0">
                          {getInitials(c.fullName)}
                        </div>
                        <div className="min-w-0">
                          <p className="font-medium text-slate-900">{c.fullName}</p>
                          <p className="text-xs text-slate-500">{c.occupation || '—'}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <p className="text-xs text-slate-800">{c.email}</p>
                      <p className="text-xs text-slate-500 font-mono">{c.phone}</p>
                    </td>
                    <td className="px-4 py-3.5 max-w-[200px]">
                      <p className="text-xs text-slate-800 truncate">{c.address || '—'}</p>
                      <p className="text-[11px] text-slate-500 truncate">{c.city || '—'}</p>
                    </td>
                    <td className="px-4 py-3.5 font-mono tabular-nums text-xs text-slate-600 whitespace-nowrap">
                      {c.dateOfBirth ? formatDate(c.dateOfBirth) : '—'}
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-700 whitespace-nowrap">
                      {c.nomineeName || '—'}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono tabular-nums text-xs text-navy-900 font-medium whitespace-nowrap">
                      {policyCountByCustomer[c.id] || 0}
                    </td>
                    <td className="px-4 py-3.5 text-xs whitespace-nowrap">
                      <span className={kycStatusTextClass(c.kycStatus)}>{c.kycStatus}</span>
                    </td>
                    <td className="px-4 py-3.5 font-mono tabular-nums text-xs text-slate-600 whitespace-nowrap">
                      {formatDate(c.joinedDate)}
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-500 max-w-[180px] truncate">
                      {c.notes || '—'}
                    </td>
                    <td
                      className="px-5 py-3.5 text-right whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEdit(c)}
                          title="Edit customer"
                          className="p-1.5 rounded-md text-slate-500 hover:text-navy-900 hover:bg-slate-100 transition-colors"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(c)}
                          title="Delete customer"
                          className="p-1.5 rounded-md text-slate-500 hover:text-red-700 hover:bg-red-50 transition-colors"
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
                {loadingMore ? 'Loading more customers...' : 'Load more customers'}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Customer Detail Slide-Over Drawer */}
      {selectedCustomer && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-navy-950/50 backdrop-blur-[2px]"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedCustomer(null);
          }}
        >
          <div className="w-full max-w-lg bg-white h-full overflow-y-auto shadow-2xl animate-panel-in flex flex-col">
            <div className="sticky top-0 z-10 flex items-center justify-between px-6 py-4 bg-white border-b border-slate-200">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-full bg-navy-900 text-gold-300 text-sm font-semibold flex items-center justify-center shrink-0">
                  {getInitials(selectedCustomer.fullName)}
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-semibold text-navy-900 truncate">
                    {selectedCustomer.fullName}
                  </h3>
                  <p className="text-xs text-slate-500">
                    <span className={kycStatusTextClass(selectedCustomer.kycStatus)}>
                      KYC {selectedCustomer.kycStatus}
                    </span>{' '}
                    · Joined {formatDate(selectedCustomer.joinedDate)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCustomer(null)}
                aria-label="Close customer profile"
                className="p-2 rounded-lg text-slate-400 hover:text-navy-900 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-6 flex-1">
              {/* Contact Information */}
              <div>
                <div className="flex items-center justify-between mb-3">
                  <h4 className="text-xs font-semibold text-slate-500">Contact Information</h4>
                  <button
                    type="button"
                    onClick={() => openEdit(selectedCustomer)}
                    className="text-xs font-medium text-navy-900 hover:text-gold-600"
                  >
                    Edit Profile
                  </button>
                </div>
                <div className="space-y-2.5 text-sm text-slate-700 border-t border-b border-slate-100 py-4">
                  <div className="flex items-center gap-2.5">
                    <Mail className="w-4 h-4 text-slate-400 shrink-0" />
                    <span className="truncate">{selectedCustomer.email}</span>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <Phone className="w-4 h-4 text-slate-400 shrink-0" />
                    <span className="font-mono text-xs">{selectedCustomer.phone}</span>
                  </div>
                  {(selectedCustomer.address || selectedCustomer.city) && (
                    <div className="flex items-start gap-2.5">
                      <MapPin className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                      <span className="text-xs leading-relaxed">
                        {[selectedCustomer.address, selectedCustomer.city].filter(Boolean).join(', ')}
                      </span>
                    </div>
                  )}
                  <div className="grid grid-cols-2 gap-3 pt-2 text-xs">
                    <div>
                      <span className="text-slate-400 block">Nominee</span>
                      <span className="text-slate-800 font-medium">
                        {selectedCustomer.nomineeName || '—'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 block">Date of Birth</span>
                      <span className="text-slate-800 font-mono">
                        {selectedCustomer.dateOfBirth ? formatDate(selectedCustomer.dateOfBirth) : '—'}
                      </span>
                    </div>
                  </div>
                </div>
                {selectedCustomer.notes && (
                  <p className="mt-3 text-xs text-slate-600 leading-relaxed">
                    {selectedCustomer.notes}
                  </p>
                )}
              </div>

              {/* Policy History */}
              <div>
                <h4 className="text-xs font-semibold text-slate-500 mb-3 flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5" />
                  Customer Policy History ({selectedPolicies.length})
                </h4>
                {selectedPolicies.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4 border-t border-slate-100">
                    No policies issued for this customer yet.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 border-t border-b border-slate-100">
                    {selectedPolicies.map((p) => (
                      <div key={p.id} className="py-3 flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-navy-900 truncate">
                            {CATEGORY_SHORT_LABELS[p.category]} · {p.planName}
                          </p>
                          <p className="text-xs text-slate-500 font-mono">
                            {p.policyNumber} · Exp {formatDate(p.expiryDate)}
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="text-xs font-mono tabular-nums font-medium text-slate-900">
                            {formatCurrency(p.premiumAmount, currency)}
                          </p>
                          <p className={`text-[11px] ${policyStatusTextClass(p.status)}`}>
                            {p.status}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Payment History */}
              <div>
                <h4 className="text-xs font-semibold text-slate-500 mb-3">
                  Payment History ({selectedPayments.length})
                </h4>
                {selectedPayments.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4 border-t border-slate-100">
                    No payments recorded yet.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 border-t border-b border-slate-100">
                    {selectedPayments.map((pay) => (
                      <div key={pay.id} className="py-3 flex items-center justify-between gap-3">
                        <div>
                          <p className="text-xs font-mono text-navy-900">{pay.receiptNumber}</p>
                          <p className="text-[11px] text-slate-500">
                            {pay.policyNumber} · {formatDate(pay.paidDate || pay.dueDate)}
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="text-xs font-mono tabular-nums font-medium text-slate-900">
                            {formatCurrency(pay.amount, currency)}
                          </p>
                          <p className={`text-[11px] ${paymentStatusTextClass(pay.status)}`}>
                            {pay.status}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Create / Edit Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit Customer — ${editing.fullName}` : 'Add New Customer'}
        subtitle="Customer records are protected under role-based Firestore security rules."
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          {formError && (
            <div className="px-3.5 py-2.5 rounded-lg border border-red-200 bg-red-50 text-xs text-red-700">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block sm:col-span-2">
              <span className="text-xs font-medium text-slate-700">Full Name *</span>
              <input
                type="text"
                required
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15 focus:border-navy-900"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-700">Email Address *</span>
              <input
                type="email"
                required
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15 focus:border-navy-900"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-700">Phone Number *</span>
              <input
                type="tel"
                required
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                placeholder="+91 98200 00000"
                className="mt-1 w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15 focus:border-navy-900"
              />
            </label>
            <label className="block sm:col-span-2">
              <span className="text-xs font-medium text-slate-700">Street Address</span>
              <input
                type="text"
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15 focus:border-navy-900"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-700">City</span>
              <input
                type="text"
                value={form.city}
                onChange={(e) => setForm({ ...form, city: e.target.value })}
                className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15 focus:border-navy-900"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-700">Occupation</span>
              <input
                type="text"
                value={form.occupation}
                onChange={(e) => setForm({ ...form, occupation: e.target.value })}
                className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15 focus:border-navy-900"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-700">Date of Birth</span>
              <input
                type="date"
                value={form.dateOfBirth}
                onChange={(e) => setForm({ ...form, dateOfBirth: e.target.value })}
                className="mt-1 w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15 focus:border-navy-900"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-700">Nominee Name</span>
              <input
                type="text"
                value={form.nomineeName}
                onChange={(e) => setForm({ ...form, nomineeName: e.target.value })}
                className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15 focus:border-navy-900"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-700">KYC Status *</span>
              <select
                value={form.kycStatus}
                onChange={(e) => setForm({ ...form, kycStatus: e.target.value as KycStatus })}
                className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15 focus:border-navy-900"
              >
                {KYC_STATUSES.map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-700">Joined Date *</span>
              <input
                type="date"
                required
                value={form.joinedDate}
                onChange={(e) => setForm({ ...form, joinedDate: e.target.value })}
                className="mt-1 w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15 focus:border-navy-900"
              />
            </label>
            <label className="block sm:col-span-2">
              <span className="text-xs font-medium text-slate-700">Internal Notes</span>
              <textarea
                rows={2}
                maxLength={VALIDATION_BOUNDS.notesMax}
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15 focus:border-navy-900"
              />
            </label>
          </div>

          <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 text-sm font-medium text-white bg-navy-900 rounded-lg hover:bg-navy-800 disabled:opacity-60 transition-colors"
            >
              {saving ? 'Saving...' : editing ? 'Save Changes' : 'Add Customer'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={!!deleteTarget}
        title="Delete Customer"
        message={`Are you sure you want to delete ${deleteTarget?.fullName}? Linked policies will retain the customer name for historical compliance.`}
        loading={deleting}
        onConfirm={() => void confirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
