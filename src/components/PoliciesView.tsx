import { useMemo, useState, type FormEvent } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import {
  Plus,
  Search,
  Download,
  Pencil,
  Trash2,
  RefreshCw,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  BILLING_CYCLES,
  CATEGORY_SHORT_LABELS,
  INSURANCE_CATEGORIES,
  POLICY_STATUSES,
  sanitizeString,
  stripUndefined,
  VALIDATION_BOUNDS,
} from '../lib/constants';
import {
  addDaysISO,
  annualizedPremium,
  downloadCSV,
  formatCompactCurrency,
  formatCurrency,
  formatDate,
  generateCode,
  policyStatusTextClass,
  todayISO,
} from '../lib/formatters';
import { Modal } from './Modal';
import { ConfirmDialog } from './ConfirmDialog';
import { EmptyState } from './EmptyState';
import type {
  Agent,
  BillingCycle,
  Customer,
  InsuranceCategory,
  Policy,
  PolicyStatus,
} from '../types/insurance';

interface PoliciesViewProps {
  policies: Policy[];
  customers: Customer[];
  agents: Agent[];
  uid: string;
  currency: 'INR' | 'USD';
  initialCategory?: InsuranceCategory | 'All';
  hasMore?: boolean;
  loadingMore?: boolean;
  onLoadMore?: () => void;
  onNotify: (type: 'success' | 'error' | 'info', msg: string) => void;
}

interface PolicyFormState {
  policyNumber: string;
  category: InsuranceCategory;
  planName: string;
  customerId: string;
  agentId: string;
  sumAssured: string;
  premiumAmount: string;
  billingCycle: BillingCycle;
  startDate: string;
  expiryDate: string;
  status: PolicyStatus;
  notes: string;
}

function defaultForm(category: InsuranceCategory = 'Life Insurance'): PolicyFormState {
  const start = todayISO();
  return {
    policyNumber: generateCode('PL'),
    category,
    planName: '',
    customerId: '',
    agentId: '',
    sumAssured: '1000000',
    premiumAmount: '25000',
    billingCycle: 'Annual',
    startDate: start,
    expiryDate: addDaysISO(365, start),
    status: 'Active',
    notes: '',
  };
}

export function PoliciesView({
  policies,
  customers,
  agents,
  uid,
  currency,
  initialCategory = 'All',
  hasMore = false,
  loadingMore = false,
  onLoadMore,
  onNotify,
}: PoliciesViewProps) {
  const [selectedCategory, setSelectedCategory] = useState<InsuranceCategory | 'All'>(initialCategory);
  const [statusFilter, setStatusFilter] = useState<PolicyStatus | 'All'>('All');
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Policy | null>(null);
  const [form, setForm] = useState<PolicyFormState>(defaultForm());
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Policy | null>(null);
  const [deleting, setDeleting] = useState(false);

  const categoryCounts = useMemo(() => {
    const map: Record<string, number> = { All: policies.length };
    for (const cat of INSURANCE_CATEGORIES) {
      map[cat] = policies.filter((p) => p.category === cat).length;
    }
    return map;
  }, [policies]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return policies
      .filter((p) => (selectedCategory === 'All' ? true : p.category === selectedCategory))
      .filter((p) => (statusFilter === 'All' ? true : p.status === statusFilter))
      .filter((p) => {
        if (!q) return true;
        return (
          p.policyNumber.toLowerCase().includes(q) ||
          p.customerName.toLowerCase().includes(q) ||
          p.planName.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q) ||
          (p.agentName || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.startDate.localeCompare(a.startDate));
  }, [policies, selectedCategory, statusFilter, search]);

  const summary = useMemo(() => {
    const active = filtered.filter((p) => p.status === 'Active').length;
    const totalSumAssured = filtered.reduce((s, p) => s + p.sumAssured, 0);
    const totalAnnualPremium = filtered.reduce(
      (s, p) => s + annualizedPremium(p.premiumAmount, p.billingCycle),
      0,
    );
    return { count: filtered.length, active, totalSumAssured, totalAnnualPremium };
  }, [filtered]);

  const openCreate = () => {
    setEditing(null);
    const defaultCat = selectedCategory === 'All' ? 'Life Insurance' : selectedCategory;
    const base = defaultForm(defaultCat);
    if (customers[0]) base.customerId = customers[0].id;
    if (agents[0]) base.agentId = agents[0].id;
    setForm(base);
    setFormError('');
    setModalOpen(true);
  };

  const openEdit = (policy: Policy) => {
    setEditing(policy);
    setForm({
      policyNumber: policy.policyNumber,
      category: policy.category,
      planName: policy.planName,
      customerId: policy.customerId,
      agentId: policy.agentId || '',
      sumAssured: String(policy.sumAssured),
      premiumAmount: String(policy.premiumAmount),
      billingCycle: policy.billingCycle,
      startDate: policy.startDate,
      expiryDate: policy.expiryDate,
      status: policy.status,
      notes: policy.notes || '',
    });
    setFormError('');
    setModalOpen(true);
  };

  const handleQuickRenew = async (policy: Policy) => {
    const newStart = todayISO();
    const newExpiry = addDaysISO(365, newStart);
    try {
      await updateDoc(doc(db, 'policies', policy.id), {
        startDate: newStart,
        expiryDate: newExpiry,
        status: 'Active',
        updatedAt: serverTimestamp(),
      });
      onNotify('success', `Policy ${policy.policyNumber} renewed through ${formatDate(newExpiry)}.`);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `policies/${policy.id}`);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError('');

    const polNum = sanitizeString(form.policyNumber, VALIDATION_BOUNDS.policyNumMax);
    if (!VALIDATION_BOUNDS.idPattern.test(polNum) || polNum.length < VALIDATION_BOUNDS.policyNumMin) {
      setFormError('Policy number must be 3–40 characters using letters, numbers, hyphens, or underscores.');
      return;
    }
    const plan = sanitizeString(form.planName, 120);
    if (!plan) {
      setFormError('Please enter a plan name.');
      return;
    }
    const customer = customers.find((c) => c.id === form.customerId);
    if (!customer) {
      setFormError('Please select a customer. Add a customer first if the list is empty.');
      return;
    }
    const sumAssured = Number(form.sumAssured);
    const premiumAmount = Number(form.premiumAmount);
    if (!Number.isFinite(sumAssured) || sumAssured < 0 || sumAssured > VALIDATION_BOUNDS.sumAssuredMax) {
      setFormError('Enter a valid sum assured amount.');
      return;
    }
    if (!Number.isFinite(premiumAmount) || premiumAmount <= 0 || premiumAmount > VALIDATION_BOUNDS.premiumMax) {
      setFormError('Enter a premium amount greater than zero.');
      return;
    }
    if (!form.startDate || !form.expiryDate || form.expiryDate < form.startDate) {
      setFormError('Expiry date must be on or after the policy start date.');
      return;
    }

    const agent = agents.find((a) => a.id === form.agentId);
    setSaving(true);
    try {
      const basePayload = stripUndefined({
        policyNumber: polNum,
        category: form.category,
        planName: plan,
        customerId: customer.id,
        customerName: customer.fullName.slice(0, 120),
        agentId: agent?.id,
        agentName: agent?.fullName.slice(0, 120),
        sumAssured,
        premiumAmount,
        billingCycle: form.billingCycle,
        startDate: form.startDate,
        expiryDate: form.expiryDate,
        status: form.status,
        notes: sanitizeString(form.notes, VALIDATION_BOUNDS.notesMax),
        updatedAt: serverTimestamp(),
      });

      if (editing) {
        await updateDoc(doc(db, 'policies', editing.id), basePayload);
        onNotify('success', `Updated policy ${polNum}.`);
      } else {
        await addDoc(collection(db, 'policies'), {
          ...basePayload,
          createdBy: uid,
          createdAt: serverTimestamp(),
        });
        onNotify('success', `Issued new ${form.category} policy ${polNum}.`);
      }
      setModalOpen(false);
    } catch (error) {
      handleFirestoreError(error, editing ? OperationType.UPDATE : OperationType.CREATE, 'policies');
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteDoc(doc(db, 'policies', deleteTarget.id));
      onNotify('info', `Deleted policy ${deleteTarget.policyNumber}.`);
      setDeleteTarget(null);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `policies/${deleteTarget.id}`);
    } finally {
      setDeleting(false);
    }
  };

  const handleExport = () => {
    downloadCSV(
      `prince-life-policies-${todayISO()}.csv`,
      [
        'Policy Number',
        'Category',
        'Plan Name',
        'Customer',
        'Agent',
        'Sum Assured',
        'Premium Amount',
        'Billing Cycle',
        'Start Date',
        'Expiry Date',
        'Status',
      ],
      filtered.map((p) => [
        p.policyNumber,
        p.category,
        p.planName,
        p.customerName,
        p.agentName || '',
        p.sumAssured,
        p.premiumAmount,
        p.billingCycle,
        p.startDate,
        p.expiryDate,
        p.status,
      ]),
    );
    onNotify('success', `Exported ${filtered.length} policies to CSV.`);
  };

  return (
    <div className="space-y-5 animate-panel-in">
      {/* Category Section Selector (All 8 Required Insurance Lines) */}
      <div className="bg-white border border-slate-200 rounded-xl p-2 overflow-x-auto">
        <div className="flex items-center gap-1 min-w-max">
          {(['All', ...INSURANCE_CATEGORIES] as const).map((cat) => {
            const active = selectedCategory === cat;
            const label = cat === 'All' ? 'All Policies' : CATEGORY_SHORT_LABELS[cat];
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`px-3 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap flex items-center gap-1.5 ${
                  active
                    ? 'bg-navy-900 text-white'
                    : 'text-slate-600 hover:text-navy-900 hover:bg-slate-100'
                }`}
              >
                <span>{label}</span>
                <span
                  className={`font-mono tabular-nums text-[11px] ${
                    active ? 'text-gold-300' : 'text-slate-400'
                  }`}
                >
                  {categoryCounts[cat] || 0}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Category KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl px-5 py-4">
          <p className="text-xs text-slate-500">
            {selectedCategory === 'All' ? 'All Categories' : selectedCategory}
          </p>
          <p className="mt-1 text-xl font-bold font-mono tabular-nums text-navy-900">
            {summary.count} policies
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl px-5 py-4">
          <p className="text-xs text-slate-500">Active Coverage</p>
          <p className="mt-1 text-xl font-bold font-mono tabular-nums text-emerald-700">
            {summary.active}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl px-5 py-4">
          <p className="text-xs text-slate-500">Total Sum Assured</p>
          <p className="mt-1 text-xl font-bold font-mono tabular-nums text-navy-900">
            {formatCompactCurrency(summary.totalSumAssured, currency)}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl px-5 py-4">
          <p className="text-xs text-slate-500">Annualized Premium</p>
          <p className="mt-1 text-xl font-bold font-mono tabular-nums text-gold-600">
            {formatCompactCurrency(summary.totalAnnualPremium, currency)}
          </p>
        </div>
      </div>

      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-1 flex-col sm:flex-row items-stretch sm:items-center gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search policy number, customer, plan, or agent..."
              className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15 focus:border-navy-900"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as PolicyStatus | 'All')}
            aria-label="Filter by status"
            className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15 focus:border-navy-900"
          >
            <option value="All">All Statuses</option>
            {POLICY_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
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
            Issue Policy
          </button>
        </div>
      </div>

      {/* Table */}
      {filtered.length === 0 ? (
        <EmptyState
          title="No matching policies"
          description={
            policies.length === 0
              ? 'Issue your first insurance policy across Life, Health, Motor, Vehicle, Term, Personal Accident, Travel, or Business.'
              : 'No policies match your current category, status, or search filters.'
          }
          actionLabel="Issue Policy"
          onAction={openCreate}
        />
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 text-left text-xs font-medium text-slate-500 border-b border-slate-200">
                  <th className="px-5 py-3">Policy No.</th>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Category & Plan</th>
                  <th className="px-4 py-3 text-right">Premium</th>
                  <th className="px-4 py-3">Start Date</th>
                  <th className="px-4 py-3">Expiry Date</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="px-5 py-3.5 font-mono text-xs text-navy-900 whitespace-nowrap">
                      {p.policyNumber}
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <p className="font-medium text-slate-900">{p.customerName}</p>
                      {p.agentName && (
                        <p className="text-xs text-slate-500">Advisor: {p.agentName}</p>
                      )}
                    </td>
                    <td className="px-4 py-3.5">
                      <p className="text-slate-900 font-medium whitespace-nowrap">
                        {CATEGORY_SHORT_LABELS[p.category]}
                      </p>
                      <p className="text-xs text-slate-500 truncate max-w-[200px]">{p.planName}</p>
                    </td>
                    <td className="px-4 py-3.5 text-right whitespace-nowrap">
                      <p className="font-mono tabular-nums text-xs font-medium text-slate-900">
                        {formatCurrency(p.premiumAmount, currency)}
                      </p>
                      <p className="text-[11px] text-slate-500">{p.billingCycle}</p>
                    </td>
                    <td className="px-4 py-3.5 font-mono tabular-nums text-xs text-slate-600 whitespace-nowrap">
                      {formatDate(p.startDate)}
                    </td>
                    <td className="px-4 py-3.5 font-mono tabular-nums text-xs text-slate-600 whitespace-nowrap">
                      {formatDate(p.expiryDate)}
                    </td>
                    <td className="px-4 py-3.5 text-xs whitespace-nowrap">
                      <span className={policyStatusTextClass(p.status)}>{p.status}</span>
                    </td>
                    <td className="px-5 py-3.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        {(p.status === 'Expired' || p.status === 'Pending Renewal') && (
                          <button
                            type="button"
                            onClick={() => void handleQuickRenew(p)}
                            title="Renew policy for 1 year"
                            className="p-1.5 rounded-md text-gold-600 hover:bg-gold-50 transition-colors"
                          >
                            <RefreshCw className="w-4 h-4" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openEdit(p)}
                          title="Edit policy"
                          className="p-1.5 rounded-md text-slate-500 hover:text-navy-900 hover:bg-slate-100 transition-colors"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(p)}
                          title="Delete policy"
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
                {loadingMore ? 'Loading more policies...' : 'Load more policies'}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Create / Edit Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit Policy ${editing.policyNumber}` : 'Issue New Insurance Policy'}
        subtitle="Complete all required policy details to persist directly to Firestore."
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          {formError && (
            <div className="px-3.5 py-2.5 rounded-lg border border-red-200 bg-red-50 text-xs text-red-700">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block">
              <span className="text-xs font-medium text-slate-700">Policy Number *</span>
              <input
                type="text"
                required
                value={form.policyNumber}
                onChange={(e) => setForm({ ...form, policyNumber: e.target.value.toUpperCase() })}
                className="mt-1 w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15 focus:border-navy-900"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-700">Insurance Category *</span>
              <select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value as InsuranceCategory })}
                className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15 focus:border-navy-900"
              >
                {INSURANCE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
            <label className="block sm:col-span-2">
              <span className="text-xs font-medium text-slate-700">Plan Name *</span>
              <input
                type="text"
                required
                value={form.planName}
                onChange={(e) => setForm({ ...form, planName: e.target.value })}
                placeholder="e.g., Sovereign Whole Life Guard"
                className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15 focus:border-navy-900"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-700">Customer *</span>
              <select
                required
                value={form.customerId}
                onChange={(e) => setForm({ ...form, customerId: e.target.value })}
                className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15 focus:border-navy-900"
              >
                <option value="">Select customer...</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.fullName} ({c.phone})
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-700">Assigned Agent</span>
              <select
                value={form.agentId}
                onChange={(e) => setForm({ ...form, agentId: e.target.value })}
                className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15 focus:border-navy-900"
              >
                <option value="">Direct / Unassigned</option>
                {agents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.fullName} ({a.agentCode})
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-700">Sum Assured ({currency}) *</span>
              <input
                type="number"
                required
                min="0"
                step="any"
                value={form.sumAssured}
                onChange={(e) => setForm({ ...form, sumAssured: e.target.value })}
                className="mt-1 w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15 focus:border-navy-900"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-700">Premium Amount ({currency}) *</span>
              <input
                type="number"
                required
                min="1"
                step="any"
                value={form.premiumAmount}
                onChange={(e) => setForm({ ...form, premiumAmount: e.target.value })}
                className="mt-1 w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15 focus:border-navy-900"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-700">Billing Cycle *</span>
              <select
                value={form.billingCycle}
                onChange={(e) => setForm({ ...form, billingCycle: e.target.value as BillingCycle })}
                className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15 focus:border-navy-900"
              >
                {BILLING_CYCLES.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-700">Policy Status *</span>
              <select
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value as PolicyStatus })}
                className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15 focus:border-navy-900"
              >
                {POLICY_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-700">Start Date *</span>
              <input
                type="date"
                required
                value={form.startDate}
                onChange={(e) => setForm({ ...form, startDate: e.target.value })}
                className="mt-1 w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15 focus:border-navy-900"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-700">Expiry Date *</span>
              <input
                type="date"
                required
                value={form.expiryDate}
                onChange={(e) => setForm({ ...form, expiryDate: e.target.value })}
                className="mt-1 w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15 focus:border-navy-900"
              />
            </label>
            <label className="block sm:col-span-2">
              <span className="text-xs font-medium text-slate-700">Riders / Coverage Notes</span>
              <textarea
                rows={2}
                maxLength={VALIDATION_BOUNDS.notesMax}
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                placeholder="Optional endorsements, riders, or renewal notes..."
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
              {saving ? 'Saving...' : editing ? 'Save Changes' : 'Issue Policy'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={!!deleteTarget}
        title="Delete Policy"
        message={`Are you sure you want to permanently remove policy ${deleteTarget?.policyNumber} for ${deleteTarget?.customerName}? This action cannot be undone.`}
        loading={deleting}
        onConfirm={() => void confirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
