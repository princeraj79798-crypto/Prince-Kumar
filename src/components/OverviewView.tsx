import { useMemo, useRef, useState, type FormEvent } from 'react';
import { collection, doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import {
  Users,
  Shield,
  ShieldCheck,
  ShieldOff,
  Clock,
  Wallet,
  TrendingUp,
  UserPlus,
  ArrowRight,
  AlertTriangle,
  Search,
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  Plus,
  Database,
  Award,
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  CATEGORY_SHORT_LABELS,
  INSURANCE_CATEGORIES,
  KYC_STATUSES,
  PRINCIPAL_ADVISOR,
  sanitizeString,
  stripUndefined,
  VALIDATION_BOUNDS,
} from '../lib/constants';
import {
  daysUntil,
  formatCompactCurrency,
  formatCurrency,
  formatDate,
  getInitials,
  kycStatusTextClass,
  policyStatusTextClass,
  todayISO,
} from '../lib/formatters';
import { buildNewCustomerMessage, buildWhatsAppUrl, sendWhatsAppAutoAlert } from '../lib/whatsapp';
import type {
  Customer,
  InsuranceCategory,
  KycStatus,
  NavSection,
  Payment,
  Policy,
} from '../types/insurance';

interface OverviewViewProps {
  customers: Customer[];
  policies: Policy[];
  payments: Payment[];
  uid: string;
  currency: 'INR' | 'USD';
  loading: boolean;
  isAdmin: boolean;
  onNavigate: (section: NavSection, categoryFilter?: InsuranceCategory | 'All') => void;
  onSeedSample: () => void;
  seeding: boolean;
  whatsappNumber?: string;
  hasMoreCustomers?: boolean;
  loadingMoreCustomers?: boolean;
  onLoadMoreCustomers?: () => void;
  onNotify: (
    type: 'success' | 'error' | 'info',
    msg: string,
    options?: { whatsappUrl?: string; actionLabel?: string },
  ) => void;
}

interface QuickCustomerForm {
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

function emptyCustomerForm(): QuickCustomerForm {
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

export function OverviewView({
  customers,
  policies,
  payments,
  uid,
  currency,
  loading,
  isAdmin,
  onNavigate,
  onSeedSample,
  seeding,
  whatsappNumber,
  hasMoreCustomers = false,
  loadingMoreCustomers = false,
  onLoadMoreCustomers,
  onNotify,
}: OverviewViewProps) {
  const [formOpen, setFormOpen] = useState(true);
  const [form, setForm] = useState<QuickCustomerForm>(emptyCustomerForm());
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [customerSearch, setCustomerSearch] = useState('');
  const formSectionRef = useRef<HTMLElement | null>(null);

  const scrollToCustomerForm = () => {
    setFormOpen(true);
    window.setTimeout(() => {
      formSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  const handleCreateCustomer = async (e: FormEvent) => {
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
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const batch = writeBatch(db);
      const customerRef = doc(collection(db, 'customers'));
      const notifRef = doc(collection(db, 'notifications'));
      batch.set(customerRef, payload);
      batch.set(notifRef, {
        title: 'New Customer Added',
        message: `${fullName} was added from the Prince Life dashboard.`,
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
      setForm(emptyCustomerForm());
      onNotify(
        'success',
        sendRes.sent
          ? `Saved customer details for ${fullName} and sent WhatsApp alert automatically.`
          : `Saved customer details for ${fullName}.`,
        {
          whatsappUrl: waUrl,
          actionLabel: sendRes.sent ? 'Open WhatsApp' : 'Send Alert on WhatsApp',
        },
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'customers');
    } finally {
      setSaving(false);
    }
  };

  const stats = useMemo(() => {
    const now = new Date();
    const currentMonthPrefix = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

    const totalCustomers = customers.length;
    const totalPolicies = policies.length;
    const activePolicies = policies.filter((p) => p.status === 'Active').length;
    const expiredPolicies = policies.filter((p) => p.status === 'Expired').length;

    const pendingPaymentsList = payments.filter((p) => p.status === 'Pending' || p.status === 'Overdue');
    const pendingPaymentsCount = pendingPaymentsList.length;
    const pendingPaymentsAmount = pendingPaymentsList.reduce((acc, p) => acc + p.amount, 0);

    const paidPayments = payments.filter((p) => p.status === 'Paid');
    const totalPremiumCollection = paidPayments.reduce((acc, p) => acc + p.amount, 0);

    const monthlyRevenue = paidPayments
      .filter((p) => (p.paidDate || p.dueDate).startsWith(currentMonthPrefix))
      .reduce((acc, p) => acc + p.amount, 0);

    const newCustomers = customers.filter((c) => {
      if (c.joinedDate.startsWith(currentMonthPrefix)) return true;
      const diff = (now.getTime() - new Date(c.joinedDate).getTime()) / (1000 * 60 * 60 * 24);
      return diff >= 0 && diff <= 30;
    }).length;

    return {
      totalCustomers,
      totalPolicies,
      activePolicies,
      expiredPolicies,
      pendingPaymentsCount,
      pendingPaymentsAmount,
      totalPremiumCollection,
      monthlyRevenue,
      newCustomers,
    };
  }, [customers, policies, payments]);

  const policyCountByCustomer = useMemo(() => {
    const map: Record<string, number> = {};
    for (const p of policies) {
      map[p.customerId] = (map[p.customerId] || 0) + 1;
    }
    return map;
  }, [policies]);

  const filteredCustomers = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    return customers
      .filter((c) => {
        if (!q) return true;
        return (
          c.fullName.toLowerCase().includes(q) ||
          c.email.toLowerCase().includes(q) ||
          c.phone.toLowerCase().includes(q) ||
          (c.city || '').toLowerCase().includes(q) ||
          (c.nomineeName || '').toLowerCase().includes(q) ||
          (c.occupation || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.joinedDate.localeCompare(a.joinedDate));
  }, [customers, customerSearch]);

  const monthlyTrend = useMemo(() => {
    const buckets: { key: string; label: string; collected: number; pending: number }[] = [];
    const now = new Date();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const label = d.toLocaleDateString('en-US', { month: 'short' });
      buckets.push({ key, label, collected: 0, pending: 0 });
    }
    for (const p of payments) {
      const refDate = p.status === 'Paid' ? p.paidDate || p.dueDate : p.dueDate;
      const key = refDate.slice(0, 7);
      const bucket = buckets.find((b) => b.key === key);
      if (bucket) {
        if (p.status === 'Paid') {
          bucket.collected += p.amount;
        } else {
          bucket.pending += p.amount;
        }
      }
    }
    return buckets;
  }, [payments]);

  const categoryBreakdown = useMemo(() => {
    return INSURANCE_CATEGORIES.map((category) => {
      const items = policies.filter((p) => p.category === category);
      return {
        category,
        shortName: CATEGORY_SHORT_LABELS[category],
        count: items.length,
        premium: items.reduce((sum, p) => sum + p.premiumAmount, 0),
      };
    });
  }, [policies]);

  const expiringSoon = useMemo(() => {
    return policies
      .filter((p) => {
        if (p.status === 'Cancelled') return false;
        const d = daysUntil(p.expiryDate);
        return d <= 45;
      })
      .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate))
      .slice(0, 5);
  }, [policies]);

  const recentPolicies = useMemo(() => {
    return [...policies]
      .sort((a, b) => b.startDate.localeCompare(a.startDate))
      .slice(0, 5);
  }, [policies]);

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="h-28 bg-white border border-slate-200 rounded-xl" />
          ))}
        </div>
        <div className="h-80 bg-white border border-slate-200 rounded-xl" />
      </div>
    );
  }

  const kpiCards = [
    {
      label: 'Total Customers',
      value: stats.totalCustomers.toLocaleString('en-IN'),
      meta: `${stats.newCustomers} new in 30 days`,
      icon: Users,
      accent: 'text-navy-900 bg-slate-100',
      onClick: () => onNavigate('customers'),
    },
    {
      label: 'Total Policies',
      value: stats.totalPolicies.toLocaleString('en-IN'),
      meta: 'Across 8 product lines',
      icon: Shield,
      accent: 'text-navy-900 bg-slate-100',
      onClick: () => onNavigate('policies', 'All'),
    },
    {
      label: 'Active Policies',
      value: stats.activePolicies.toLocaleString('en-IN'),
      meta:
        stats.totalPolicies > 0
          ? `${Math.round((stats.activePolicies / stats.totalPolicies) * 100)}% of portfolio`
          : '0% of portfolio',
      icon: ShieldCheck,
      accent: 'text-emerald-700 bg-emerald-50',
      onClick: () => onNavigate('policies', 'All'),
    },
    {
      label: 'Expired Policies',
      value: stats.expiredPolicies.toLocaleString('en-IN'),
      meta: stats.expiredPolicies > 0 ? 'Requires renewal follow-up' : 'All policies current',
      icon: ShieldOff,
      accent: 'text-red-700 bg-red-50',
      onClick: () => onNavigate('policies', 'All'),
    },
    {
      label: 'Pending Payments',
      value: stats.pendingPaymentsCount.toLocaleString('en-IN'),
      meta: `${formatCurrency(stats.pendingPaymentsAmount, currency)} due`,
      icon: Clock,
      accent: 'text-amber-700 bg-amber-50',
      onClick: () => onNavigate('payments'),
    },
    {
      label: 'Total Premium Collection',
      value: formatCompactCurrency(stats.totalPremiumCollection, currency),
      meta: formatCurrency(stats.totalPremiumCollection, currency),
      icon: Wallet,
      accent: 'text-gold-600 bg-gold-50',
      onClick: () => onNavigate('payments'),
    },
    {
      label: 'Monthly Revenue',
      value: formatCompactCurrency(stats.monthlyRevenue, currency),
      meta: new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' }),
      icon: TrendingUp,
      accent: 'text-gold-600 bg-gold-50',
      onClick: () => onNavigate('reports'),
    },
    {
      label: 'New Customers',
      value: stats.newCustomers.toLocaleString('en-IN'),
      meta: 'Joined last 30 days',
      icon: UserPlus,
      accent: 'text-navy-900 bg-slate-100',
      onClick: () => onNavigate('customers'),
    },
  ];

  const isEmptyPortfolio = customers.length === 0 && policies.length === 0 && payments.length === 0;

  return (
    <div className="space-y-6 animate-panel-in">
      {/* Quick Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={scrollToCustomerForm}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-navy-900 rounded-lg hover:bg-navy-800 transition-colors whitespace-nowrap"
          >
            <UserPlus className="w-4 h-4" />
            Fill Customer Details
          </button>
          <button
            type="button"
            onClick={() => onNavigate('policies', 'All')}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-navy-900 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Issue Policy
          </button>
          <button
            type="button"
            onClick={() => onNavigate('payments')}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-navy-900 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
          >
            <Wallet className="w-4 h-4" />
            Record Payment
          </button>
        </div>

        {isAdmin && isEmptyPortfolio && (
          <button
            type="button"
            onClick={onSeedSample}
            disabled={seeding}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-navy-900 bg-gold-50 border border-gold-300 rounded-lg hover:bg-gold-100 disabled:opacity-60 transition-colors whitespace-nowrap"
          >
            <Database className="w-4 h-4 text-gold-600" />
            {seeding ? 'Loading sample portfolio...' : 'Load Sample Portfolio'}
          </button>
        )}
      </div>

      {/* Principal Advisor & Certificate Strip */}
      <div className="bg-navy-900 text-white rounded-xl px-5 py-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start sm:items-center gap-3.5 min-w-0">
          <div className="p-2.5 rounded-lg bg-navy-800 text-gold-300 shrink-0">
            <Award className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-white truncate">
              {PRINCIPAL_ADVISOR.fullName} · {PRINCIPAL_ADVISOR.designation}
            </p>
            <p className="text-xs text-slate-300 truncate mt-0.5">
              ID <span className="font-mono text-gold-300">{PRINCIPAL_ADVISOR.advisorCode}</span> · DP{' '}
              <span className="font-mono">{PRINCIPAL_ADVISOR.dpNumber}</span> ·{' '}
              {PRINCIPAL_ADVISOR.city}, {PRINCIPAL_ADVISOR.state} {PRINCIPAL_ADVISOR.pincode} ·{' '}
              {PRINCIPAL_ADVISOR.policiesSold} policies sold · {PRINCIPAL_ADVISOR.coursesCompleted} courses
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('advisor')}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-navy-900 bg-gold-300 hover:bg-gold-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          View Profile & Certificate <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* 8-KPI Executive Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {kpiCards.map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.label}
              type="button"
              onClick={card.onClick}
              className="text-left bg-white border border-slate-200 rounded-xl p-5 hover:border-gold-400 transition-colors group"
            >
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-medium text-slate-500">{card.label}</span>
                <span className={`p-2 rounded-lg shrink-0 ${card.accent}`}>
                  <Icon className="w-4 h-4" />
                </span>
              </div>
              <p className="mt-3 text-2xl font-bold text-navy-900 font-mono tabular-nums tracking-tight">
                {card.value}
              </p>
              <p className="mt-1 text-xs text-slate-500 truncate">{card.meta}</p>
            </button>
          );
        })}
      </div>

      {/* Direct Customer Details Entry Form on Dashboard */}
      <section
        ref={formSectionRef}
        className="bg-white border border-slate-200 rounded-xl overflow-hidden scroll-mt-20"
      >
        <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-slate-200">
          <div className="flex items-center gap-3 min-w-0">
            <span className="p-2 rounded-lg bg-gold-50 text-gold-600 shrink-0">
              <UserPlus className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-navy-900 truncate">
                Add Customer Details
              </h2>
              <p className="text-xs text-slate-500 truncate">
                Fill in all policyholder fields directly from the dashboard — saved immediately to Firestore
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setFormOpen((prev) => !prev)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-navy-900 bg-slate-100 rounded-lg hover:bg-slate-200 transition-colors whitespace-nowrap shrink-0"
          >
            {formOpen ? (
              <>
                Hide Form <ChevronUp className="w-3.5 h-3.5" />
              </>
            ) : (
              <>
                Show Form <ChevronDown className="w-3.5 h-3.5" />
              </>
            )}
          </button>
        </div>

        {formOpen && (
          <form onSubmit={(e) => void handleCreateCustomer(e)} className="p-6 space-y-5">
            {formError && (
              <div className="px-4 py-2.5 rounded-lg border border-red-200 bg-red-50 text-xs text-red-700">
                {formError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <label className="block">
                <span className="text-xs font-medium text-slate-700">Full Name *</span>
                <input
                  type="text"
                  required
                  value={form.fullName}
                  onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                  placeholder="Enter full legal name"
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
                  placeholder="name@example.com"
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
                  placeholder="House/Flat no., Street, Locality"
                  className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15 focus:border-navy-900"
                />
              </label>

              <label className="block">
                <span className="text-xs font-medium text-slate-700">City</span>
                <input
                  type="text"
                  value={form.city}
                  onChange={(e) => setForm({ ...form, city: e.target.value })}
                  placeholder="Mumbai, Delhi, Bengaluru..."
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
                <span className="text-xs font-medium text-slate-700">Occupation</span>
                <input
                  type="text"
                  value={form.occupation}
                  onChange={(e) => setForm({ ...form, occupation: e.target.value })}
                  placeholder="e.g., Business Owner, Engineer"
                  className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15 focus:border-navy-900"
                />
              </label>

              <label className="block">
                <span className="text-xs font-medium text-slate-700">Nominee Name</span>
                <input
                  type="text"
                  value={form.nomineeName}
                  onChange={(e) => setForm({ ...form, nomineeName: e.target.value })}
                  placeholder="Spouse / Parent / Dependent"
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
                  {KYC_STATUSES.map((status) => (
                    <option key={status} value={status}>
                      {status}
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

              <label className="block">
                <span className="text-xs font-medium text-slate-700">Notes</span>
                <input
                  type="text"
                  maxLength={VALIDATION_BOUNDS.notesMax}
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  placeholder="Preferred reminder time or notes"
                  className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15 focus:border-navy-900"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
              <p className="text-xs text-slate-500">
                Fields marked with * are required. All details appear immediately in the table below.
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setForm(emptyCustomerForm());
                    setFormError('');
                  }}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors"
                >
                  Clear
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-2 px-5 py-2 text-sm font-medium text-white bg-navy-900 rounded-lg hover:bg-navy-800 disabled:opacity-60 transition-colors"
                >
                  <CheckCircle2 className="w-4 h-4 text-gold-300" />
                  {saving ? 'Saving Customer...' : 'Save Customer Details'}
                </button>
              </div>
            </div>
          </form>
        )}
      </section>

      {/* Complete Customer Details Table on Dashboard */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-6 py-4 border-b border-slate-200">
          <div>
            <h2 className="text-base font-semibold text-navy-900">
              All Customer Details ({customers.length})
            </h2>
            <p className="text-xs text-slate-500">
              Complete policyholder contact, address, DOB, nominee, KYC, and policy counts
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={customerSearch}
                onChange={(e) => setCustomerSearch(e.target.value)}
                placeholder="Filter customers..."
                className="pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15 w-48"
              />
            </div>
            <button
              type="button"
              onClick={() => onNavigate('customers')}
              className="inline-flex items-center gap-1 text-xs font-medium text-navy-900 hover:text-gold-600 transition-colors whitespace-nowrap"
            >
              Manage <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {filteredCustomers.length === 0 ? (
          <div className="px-6 py-10 text-center text-xs text-slate-500">
            {customers.length === 0
              ? 'No customers saved yet. Fill in the form above to add your first customer.'
              : 'No customers match your search filter.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 text-left text-xs font-medium text-slate-500 border-b border-slate-200 whitespace-nowrap">
                  <th className="px-5 py-3">Customer</th>
                  <th className="px-4 py-3">Email & Phone</th>
                  <th className="px-4 py-3">Address & City</th>
                  <th className="px-4 py-3">DOB</th>
                  <th className="px-4 py-3">Nominee</th>
                  <th className="px-4 py-3 text-right">Policies</th>
                  <th className="px-4 py-3">KYC</th>
                  <th className="px-4 py-3">Joined</th>
                  <th className="px-5 py-3">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredCustomers.map((c) => (
                  <tr
                    key={c.id}
                    onClick={() => onNavigate('customers')}
                    className="hover:bg-slate-50/80 cursor-pointer transition-colors"
                  >
                    <td className="px-5 py-3.5 whitespace-nowrap">
                      <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-full bg-navy-900 text-gold-300 text-xs font-semibold flex items-center justify-center shrink-0">
                          {getInitials(c.fullName)}
                        </div>
                        <div>
                          <p className="font-medium text-slate-900">{c.fullName}</p>
                          <p className="text-[11px] text-slate-500">{c.occupation || '—'}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <p className="text-xs text-slate-800">{c.email}</p>
                      <p className="text-xs text-slate-500 font-mono">{c.phone}</p>
                    </td>
                    <td className="px-4 py-3.5 max-w-[220px]">
                      <p className="text-xs text-slate-800 truncate">{c.address || '—'}</p>
                      <p className="text-[11px] text-slate-500 truncate">{c.city || '—'}</p>
                    </td>
                    <td className="px-4 py-3.5 font-mono tabular-nums text-xs text-slate-600 whitespace-nowrap">
                      {c.dateOfBirth ? formatDate(c.dateOfBirth) : '—'}
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-700 whitespace-nowrap">
                      {c.nomineeName || '—'}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono tabular-nums text-xs font-medium text-navy-900 whitespace-nowrap">
                      {policyCountByCustomer[c.id] || 0}
                    </td>
                    <td className="px-4 py-3.5 text-xs whitespace-nowrap">
                      <span className={kycStatusTextClass(c.kycStatus)}>{c.kycStatus}</span>
                    </td>
                    <td className="px-4 py-3.5 font-mono tabular-nums text-xs text-slate-600 whitespace-nowrap">
                      {formatDate(c.joinedDate)}
                    </td>
                    <td className="px-5 py-3.5 text-xs text-slate-500 max-w-[200px] truncate">
                      {c.notes || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {hasMoreCustomers && onLoadMoreCustomers && (
          <div className="px-5 py-3 border-t border-slate-100 bg-slate-50/50 text-center">
            <button
              type="button"
              onClick={onLoadMoreCustomers}
              disabled={loadingMoreCustomers}
              className="px-4 py-1.5 text-xs font-medium text-navy-900 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-60"
            >
              {loadingMoreCustomers ? 'Loading more customers...' : 'Load more customers'}
            </button>
          </div>
        )}
      </section>

      {/* Charts Row */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <section className="xl:col-span-2 bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-5">
            <div>
              <h2 className="text-base font-semibold text-navy-900">Premium Collection Trend</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Last 6 months collected versus pending premium amounts
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs text-slate-600">
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-navy-900" />
                Collected
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-gold-400" />
                Pending
              </span>
            </div>
          </div>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={monthlyTrend} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="navyGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#0B1F3A" stopOpacity={0.2} />
                    <stop offset="95%" stopColor="#0B1F3A" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="goldGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#C89B2B" stopOpacity={0.25} />
                    <stop offset="95%" stopColor="#C89B2B" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 12, fill: '#64748B' }} axisLine={false} tickLine={false} />
                <YAxis
                  tick={{ fontSize: 11, fill: '#64748B' }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v) => formatCompactCurrency(Number(v), currency)}
                  width={68}
                />
                <Tooltip
                  formatter={(value) => formatCurrency(Number(value), currency)}
                  contentStyle={{
                    backgroundColor: '#FFFFFF',
                    borderColor: '#E2E8F0',
                    borderRadius: '8px',
                    fontSize: '12px',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="collected"
                  name="Collected"
                  stroke="#0B1F3A"
                  strokeWidth={2}
                  fill="url(#navyGrad)"
                />
                <Area
                  type="monotone"
                  dataKey="pending"
                  name="Pending / Due"
                  stroke="#C89B2B"
                  strokeWidth={2}
                  fill="url(#goldGrad)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="bg-white border border-slate-200 rounded-xl p-6">
          <div className="mb-5">
            <h2 className="text-base font-semibold text-navy-900">Portfolio by Category</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Policy premium volume across all 8 lines
            </p>
          </div>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={categoryBreakdown}
                layout="vertical"
                margin={{ top: 0, right: 16, left: 0, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                <XAxis
                  type="number"
                  tick={{ fontSize: 11, fill: '#64748B' }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v) => formatCompactCurrency(Number(v), currency)}
                />
                <YAxis
                  type="category"
                  dataKey="shortName"
                  width={104}
                  tick={{ fontSize: 11, fill: '#334155' }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  formatter={(value) => formatCurrency(Number(value), currency)}
                  contentStyle={{
                    backgroundColor: '#FFFFFF',
                    borderColor: '#E2E8F0',
                    borderRadius: '8px',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="premium" name="Annual Premium" fill="#0B1F3A" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      {/* Operational Lists */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <section className="xl:col-span-2 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
            <div>
              <h2 className="text-base font-semibold text-navy-900">Recent Policies</h2>
              <p className="text-xs text-slate-500">Latest issued and active coverage records</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('policies', 'All')}
              className="inline-flex items-center gap-1 text-xs font-medium text-navy-900 hover:text-gold-600 transition-colors whitespace-nowrap"
            >
              View all <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          {recentPolicies.length === 0 ? (
            <div className="px-6 py-10 text-center text-xs text-slate-500">
              No policies issued yet. Click Issue Policy above to create your first record.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-slate-50 text-left text-xs font-medium text-slate-500 border-b border-slate-200">
                    <th className="px-6 py-3">Policy</th>
                    <th className="px-4 py-3">Customer</th>
                    <th className="px-4 py-3">Category</th>
                    <th className="px-4 py-3 text-right">Premium</th>
                    <th className="px-4 py-3">Expiry</th>
                    <th className="px-6 py-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {recentPolicies.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="px-6 py-3.5 font-mono text-xs text-navy-900 whitespace-nowrap">
                        {p.policyNumber}
                      </td>
                      <td className="px-4 py-3.5 font-medium text-slate-900 whitespace-nowrap">
                        {p.customerName}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-600 whitespace-nowrap">
                        {CATEGORY_SHORT_LABELS[p.category]}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono tabular-nums text-xs text-slate-900 whitespace-nowrap">
                        {formatCurrency(p.premiumAmount, currency)}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-600 whitespace-nowrap font-mono tabular-nums">
                        {formatDate(p.expiryDate)}
                      </td>
                      <td className="px-6 py-3.5 text-xs whitespace-nowrap">
                        <span className={policyStatusTextClass(p.status)}>{p.status}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
          <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
            <div>
              <h2 className="text-base font-semibold text-navy-900">Renewal Attention</h2>
              <p className="text-xs text-slate-500">Expired or expiring within 45 days</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('notifications')}
              className="text-xs font-medium text-navy-900 hover:text-gold-600 transition-colors whitespace-nowrap"
            >
              Alerts
            </button>
          </div>
          <div className="divide-y divide-slate-100 flex-1">
            {expiringSoon.length === 0 ? (
              <div className="px-6 py-10 text-center text-xs text-slate-500">
                No policies are expiring in the next 45 days.
              </div>
            ) : (
              expiringSoon.map((p) => {
                const days = daysUntil(p.expiryDate);
                return (
                  <div key={p.id} className="px-6 py-3.5 flex items-start gap-3 hover:bg-slate-50">
                    <AlertTriangle
                      className={`w-4 h-4 mt-0.5 shrink-0 ${
                        days < 0 ? 'text-red-700' : 'text-amber-700'
                      }`}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-slate-900 truncate">{p.customerName}</p>
                      <p className="text-xs text-slate-500 truncate">
                        {p.policyNumber} · {CATEGORY_SHORT_LABELS[p.category]}
                      </p>
                    </div>
                    <span
                      className={`text-xs font-mono tabular-nums whitespace-nowrap shrink-0 ${
                        days < 0 ? 'text-red-700 font-medium' : 'text-amber-700 font-medium'
                      }`}
                    >
                      {days < 0 ? `${Math.abs(days)}d overdue` : `${days}d left`}
                    </span>
                  </div>
                );
              })
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
