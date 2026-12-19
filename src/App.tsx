import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  doc,
  documentId,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  startAfter,
  where,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { Bell, Menu, MessageCircle, RefreshCw, WifiOff, X } from 'lucide-react';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthScreen } from './components/AuthScreen';
import { Sidebar } from './components/Sidebar';
import { OverviewView } from './components/OverviewView';
import { PoliciesView } from './components/PoliciesView';
import { CustomersView } from './components/CustomersView';
import { AgentsView } from './components/AgentsView';
import { PaymentsView } from './components/PaymentsView';
import { ReportsView } from './components/ReportsView';
import { NotificationsView } from './components/NotificationsView';
import { SettingsView } from './components/SettingsView';
import { AdvisorProfileView } from './components/AdvisorProfileView';
import { QuotesView } from './components/QuotesView';
import { ToastContainer, type ToastMessage } from './components/Toast';
import { BRAND_DEFAULTS } from './lib/constants';
import {
  db,
  isOfflineError,
  logFirestoreError,
  OperationType,
} from './lib/firebase';
import { seedSamplePortfolio } from './lib/sampleData';
import { buildWhatsAppUrl } from './lib/whatsapp';
import type {
  Agent,
  BusinessSettings,
  Customer,
  InsuranceCategory,
  NavSection,
  NotificationItem,
  Payment,
  Policy,
} from './types/insurance';

const SECTION_META: Record<NavSection, { title: string; subtitle: string }> = {
  overview: {
    title: 'Prince Life Insurance Management System',
    subtitle: 'Executive portfolio overview, live revenue, and renewals',
  },
  advisor: {
    title: 'Advisor Profiles & Cards',
    subtitle: 'ICICI Prudential Life (ICI01668614) & Turtlemint General (PRI3658898)',
  },
  quotes: {
    title: 'Health & Life Insurance Quotes',
    subtitle: 'Indicative proposals with WhatsApp sharing, PDF print, and lead capture',
  },
  policies: {
    title: 'Insurance Policies',
    subtitle: 'Manage all eight protection lines, renewals, and coverage schedules',
  },
  customers: {
    title: 'Customer Directory',
    subtitle: 'Policyholder contact records, KYC tracking, and policy history',
  },
  agents: {
    title: 'Agent Network',
    subtitle: 'Advisor profiles, policies sold, targets, and commission tracking',
  },
  payments: {
    title: 'Payments & Receipts',
    subtitle: 'Premium collections, pending dues, reminders, and printable receipts',
  },
  reports: {
    title: 'Reports & Analytics',
    subtitle: 'Monthly sales, annual revenue, category share, and growth charts',
  },
  notifications: {
    title: 'Notifications & Alerts',
    subtitle: 'Expiry reminders, upcoming premiums, and overdue payment alerts',
  },
  settings: {
    title: 'Admin & Settings',
    subtitle: 'Profile settings, branding configuration, and role-based access control',
  },
};

function DashboardShell() {
  const {
    user,
    profile,
    isAdmin,
    authReady,
    offlineWarning,
    lastLoginAlert,
    dismissLoginAlert,
    refreshProfile,
    logout,
  } = useAuth();
  const [activeSection, setActiveSection] = useState<NavSection>('overview');
  const [policyInitialCategory, setPolicyInitialCategory] = useState<InsuranceCategory | 'All'>('All');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [customersLive, setCustomersLive] = useState<Customer[]>([]);
  const [customersExtra, setCustomersExtra] = useState<Customer[]>([]);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [policiesLive, setPoliciesLive] = useState<Policy[]>([]);
  const [policiesExtra, setPoliciesExtra] = useState<Policy[]>([]);
  const [paymentsLive, setPaymentsLive] = useState<Payment[]>([]);
  const [paymentsExtra, setPaymentsExtra] = useState<Payment[]>([]);
  const [notificationsLive, setNotificationsLive] = useState<NotificationItem[]>([]);
  const [notificationsExtra, setNotificationsExtra] = useState<NotificationItem[]>([]);
  const [hasMore, setHasMore] = useState({
    customers: false,
    policies: false,
    payments: false,
    notifications: false,
  });
  const [loadingMore, setLoadingMore] = useState({
    customers: false,
    policies: false,
    payments: false,
    notifications: false,
  });
  const cursorsRef = useRef<Record<'customers' | 'policies' | 'payments' | 'notifications', QueryDocumentSnapshot | null>>({
    customers: null,
    policies: null,
    payments: null,
    notifications: null,
  });
  const extraLoadedRef = useRef<Record<'customers' | 'policies' | 'payments' | 'notifications', boolean>>({
    customers: false,
    policies: false,
    payments: false,
    notifications: false,
  });
  const [dataLoading, setDataLoading] = useState(true);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const [settings, setSettings] = useState<BusinessSettings>({
    ...BRAND_DEFAULTS,
    updatedBy: '',
  });

  const pushToast = useCallback(
    (
      type: 'success' | 'error' | 'info',
      message: string,
      options?: { whatsappUrl?: string; actionLabel?: string },
    ) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [
        ...prev.slice(-3),
        {
          id,
          type,
          message,
          whatsappUrl: options?.whatsappUrl,
          actionLabel: options?.actionLabel,
        },
      ]);
      const duration = options?.whatsappUrl ? 9000 : 4500;
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, duration);
    },
    [],
  );

  const uid = user?.uid;

  const PAGE_SIZE = 50;

  const mergeById = useCallback(<T extends { id: string }>(live: T[], extra: T[]): T[] => {
    if (extra.length === 0) return live;
    const map = new Map<string, T>();
    for (const item of extra) map.set(item.id, item);
    for (const item of live) map.set(item.id, item);
    return Array.from(map.values());
  }, []);

  const customers = useMemo(() => mergeById(customersLive, customersExtra), [customersLive, customersExtra, mergeById]);
  const policies = useMemo(() => mergeById(policiesLive, policiesExtra), [policiesLive, policiesExtra, mergeById]);
  const payments = useMemo(() => mergeById(paymentsLive, paymentsExtra), [paymentsLive, paymentsExtra, mergeById]);
  const notifications = useMemo(
    () => mergeById(notificationsLive, notificationsExtra),
    [notificationsLive, notificationsExtra, mergeById],
  );

  const ORDER_FIELDS: Record<'customers' | 'policies' | 'payments' | 'notifications', string> = {
    customers: 'joinedDate',
    policies: 'startDate',
    payments: 'dueDate',
    notifications: 'createdAt',
  };

  useEffect(() => {
    if (!authReady || !uid) {
      setCustomersLive([]);
      setCustomersExtra([]);
      setAgents([]);
      setPoliciesLive([]);
      setPoliciesExtra([]);
      setPaymentsLive([]);
      setPaymentsExtra([]);
      setNotificationsLive([]);
      setNotificationsExtra([]);
      setHasMore({ customers: false, policies: false, payments: false, notifications: false });
      cursorsRef.current = { customers: null, policies: null, payments: null, notifications: null };
      extraLoadedRef.current = { customers: false, policies: false, payments: false, notifications: false };
      setDataLoading(false);
      setConnectionError(null);
      return;
    }

    setDataLoading(true);
    setConnectionError(null);
    setCustomersExtra([]);
    setPoliciesExtra([]);
    setPaymentsExtra([]);
    setNotificationsExtra([]);
    cursorsRef.current = { customers: null, policies: null, payments: null, notifications: null };
    extraLoadedRef.current = { customers: false, policies: false, payments: false, notifications: false };

    let readyCount = 0;
    const settled = new Set<string>();
    const markSettled = (key: string) => {
      if (settled.has(key)) return;
      settled.add(key);
      readyCount += 1;
      if (readyCount >= 4) setDataLoading(false);
    };

    const handleListenerError = (colName: string, err: unknown) => {
      const code = (err as { code?: string })?.code;
      if (isOfflineError(err)) {
        setConnectionError('Unable to reach Firestore right now. Check your internet connection and retry.');
      } else if (code === 'failed-precondition') {
        logFirestoreError(err, OperationType.LIST, colName);
        setConnectionError(
          `Missing Firestore composite index for ${colName}. Deploy firestore.indexes.json to enable scoped sorting.`,
        );
      } else {
        logFirestoreError(err, OperationType.LIST, colName);
        setConnectionError(`Unable to sync ${colName}. Please verify permissions and retry.`);
      }
      markSettled(colName);
    };

    const buildPagedQuery = (colName: 'customers' | 'policies' | 'payments' | 'notifications') => {
      const field = ORDER_FIELDS[colName];
      return isAdmin
        ? query(collection(db, colName), orderBy(field, 'desc'), orderBy(documentId(), 'desc'), limit(PAGE_SIZE))
        : query(
            collection(db, colName),
            where('createdBy', '==', uid),
            orderBy(field, 'desc'),
            orderBy(documentId(), 'desc'),
            limit(PAGE_SIZE),
          );
    };

    const unsubCustomers = onSnapshot(
      buildPagedQuery('customers'),
      (snap) => {
        setCustomersLive(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Customer, 'id'>) })));
        if (!extraLoadedRef.current.customers) {
          cursorsRef.current.customers = snap.docs[snap.docs.length - 1] || null;
          setHasMore((prev) => ({ ...prev, customers: snap.docs.length === PAGE_SIZE }));
        }
        setConnectionError(null);
        markSettled('customers');
      },
      (err) => handleListenerError('customers', err),
    );

    const agentQuery = isAdmin
      ? query(collection(db, 'agents'), orderBy('joinedDate', 'desc'), orderBy(documentId(), 'desc'), limit(PAGE_SIZE))
      : query(
          collection(db, 'agents'),
          where('linkedUid', '==', uid),
          orderBy('joinedDate', 'desc'),
          orderBy(documentId(), 'desc'),
          limit(PAGE_SIZE),
        );

    const unsubAgents = onSnapshot(
      agentQuery,
      (snap) => {
        setAgents(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Agent, 'id'>) })));
        markSettled('agents');
      },
      (err) => {
        if (!isOfflineError(err)) {
          logFirestoreError(err, OperationType.LIST, 'agents');
        }
        markSettled('agents');
      },
    );

    const unsubPolicies = onSnapshot(
      buildPagedQuery('policies'),
      (snap) => {
        setPoliciesLive(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Policy, 'id'>) })));
        if (!extraLoadedRef.current.policies) {
          cursorsRef.current.policies = snap.docs[snap.docs.length - 1] || null;
          setHasMore((prev) => ({ ...prev, policies: snap.docs.length === PAGE_SIZE }));
        }
        setConnectionError(null);
        markSettled('policies');
      },
      (err) => handleListenerError('policies', err),
    );

    const unsubPayments = onSnapshot(
      buildPagedQuery('payments'),
      (snap) => {
        setPaymentsLive(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Payment, 'id'>) })));
        if (!extraLoadedRef.current.payments) {
          cursorsRef.current.payments = snap.docs[snap.docs.length - 1] || null;
          setHasMore((prev) => ({ ...prev, payments: snap.docs.length === PAGE_SIZE }));
        }
        setConnectionError(null);
        markSettled('payments');
      },
      (err) => handleListenerError('payments', err),
    );

    const unsubNotifications = onSnapshot(
      buildPagedQuery('notifications'),
      (snap) => {
        setNotificationsLive(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<NotificationItem, 'id'>) })),
        );
        if (!extraLoadedRef.current.notifications) {
          cursorsRef.current.notifications = snap.docs[snap.docs.length - 1] || null;
          setHasMore((prev) => ({ ...prev, notifications: snap.docs.length === PAGE_SIZE }));
        }
      },
      (err) => {
        if (!isOfflineError(err)) {
          logFirestoreError(err, OperationType.LIST, 'notifications');
        }
      },
    );

    const loadSettings = async () => {
      try {
        const snap = await getDoc(doc(db, 'settings', 'prince_life_config'));
        if (snap.exists()) {
          setSettings({
            ...BRAND_DEFAULTS,
            ...(snap.data() as Partial<BusinessSettings>),
            updatedBy: String(snap.data().updatedBy || uid),
          });
        }
      } catch (err) {
        if (!isOfflineError(err)) {
          console.warn('Using default settings:', err);
        }
      }
    };
    void loadSettings();

    // Ensure loading skeleton never hangs indefinitely on slow connections
    const fallbackTimer = window.setTimeout(() => {
      setDataLoading(false);
    }, 6000);

    return () => {
      window.clearTimeout(fallbackTimer);
      unsubCustomers();
      unsubAgents();
      unsubPolicies();
      unsubPayments();
      unsubNotifications();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, uid, isAdmin]);

  const loadMoreCollection = useCallback(
    async (colName: 'customers' | 'policies' | 'payments' | 'notifications') => {
      if (!uid) return;
      const cursor = cursorsRef.current[colName];
      if (!cursor) return;

      setLoadingMore((prev) => ({ ...prev, [colName]: true }));
      try {
        const field =
          colName === 'customers'
            ? 'joinedDate'
            : colName === 'policies'
              ? 'startDate'
              : colName === 'payments'
                ? 'dueDate'
                : 'createdAt';
        const q = isAdmin
          ? query(
              collection(db, colName),
              orderBy(field, 'desc'),
              orderBy(documentId(), 'desc'),
              startAfter(cursor),
              limit(PAGE_SIZE),
            )
          : query(
              collection(db, colName),
              where('createdBy', '==', uid),
              orderBy(field, 'desc'),
              orderBy(documentId(), 'desc'),
              startAfter(cursor),
              limit(PAGE_SIZE),
            );
        const snap = await getDocs(q);
        extraLoadedRef.current[colName] = true;
        cursorsRef.current[colName] = snap.docs[snap.docs.length - 1] || cursor;
        setHasMore((prev) => ({ ...prev, [colName]: snap.docs.length === PAGE_SIZE }));

        if (colName === 'customers') {
          const rows = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Customer, 'id'>) }));
          setCustomersExtra((prev) => mergeById(rows, prev));
        } else if (colName === 'policies') {
          const rows = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Policy, 'id'>) }));
          setPoliciesExtra((prev) => mergeById(rows, prev));
        } else if (colName === 'payments') {
          const rows = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Payment, 'id'>) }));
          setPaymentsExtra((prev) => mergeById(rows, prev));
        } else {
          const rows = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<NotificationItem, 'id'>) }));
          setNotificationsExtra((prev) => mergeById(rows, prev));
        }
      } catch (err) {
        logFirestoreError(err, OperationType.LIST, colName);
        pushToast('error', `Could not load more ${colName}. Please try again.`);
      } finally {
        setLoadingMore((prev) => ({ ...prev, [colName]: false }));
      }
    },
    [uid, isAdmin, mergeById, pushToast],
  );

  const handleRetryConnection = async () => {
    setRetrying(true);
    try {
      await refreshProfile();
      setConnectionError(null);
    } finally {
      setRetrying(false);
    }
  };

  const handleSeedSample = async () => {
    if (!uid) return;
    setSeeding(true);
    try {
      await seedSamplePortfolio(uid);
      pushToast('success', 'Loaded Prince Life sample portfolio across all 8 insurance lines.');
    } catch (err) {
      pushToast('error', 'Unable to load sample data. Please check connection and permissions.');
      console.error(err);
    } finally {
      setSeeding(false);
    }
  };

  const handleNavigate = (section: NavSection, categoryFilter?: InsuranceCategory | 'All') => {
    if (section === 'policies' && categoryFilter) {
      setPolicyInitialCategory(categoryFilter);
    }
    setActiveSection(section);
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-center">
          <div className="w-8 h-8 border-2 border-navy-900 border-t-gold-500 rounded-full animate-spin mx-auto" />
          <p className="mt-3 text-xs text-slate-500">Connecting to Prince Life workspace…</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return <AuthScreen />;
  }

  const unreadCount = notifications.filter((n) => !n.isRead).length;
  const meta = SECTION_META[activeSection];
  const bannerMessage = connectionError || (offlineWarning ? 'Firestore connection is taking longer than usual. Some records may be delayed until reconnected.' : null);

  return (
    <div className="min-h-screen bg-slate-50 flex">
      <Sidebar
        activeSection={activeSection}
        onSelect={(s) => handleNavigate(s)}
        unreadNotifications={unreadCount}
        profile={profile}
        isAdmin={isAdmin}
        companyName={settings.companyName}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        onLogout={() => void logout()}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        {/* Clean Header */}
        <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-slate-200 px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open menu"
              className="lg:hidden p-2 -ml-2 rounded-lg text-slate-600 hover:text-navy-900 hover:bg-slate-100"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-semibold text-navy-900 truncate leading-tight">
                {meta.title}
              </h1>
              <p className="hidden sm:block text-xs text-slate-500 truncate">{meta.subtitle}</p>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setActiveSection('notifications')}
              aria-label="Open notifications"
              className="relative p-2 rounded-lg text-slate-600 hover:text-navy-900 hover:bg-slate-100 transition-colors"
            >
              <Bell className="w-5 h-5" />
              {unreadCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-gold-500 text-white text-[10px] font-mono font-semibold flex items-center justify-center">
                  {unreadCount}
                </span>
              )}
            </button>
          </div>
        </header>

        {/* Connection Recovery Banner */}
        {bannerMessage && (
          <div className="px-4 sm:px-6 lg:px-8 pt-4 no-print">
            <div className="max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
              <div className="flex items-center gap-2.5 min-w-0">
                <WifiOff className="w-4 h-4 text-amber-700 shrink-0" />
                <span>{bannerMessage}</span>
              </div>
              <button
                type="button"
                onClick={() => void handleRetryConnection()}
                disabled={retrying}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-amber-900 bg-white border border-amber-300 rounded-md hover:bg-amber-100 disabled:opacity-60 whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${retrying ? 'animate-spin' : ''}`} />
                {retrying ? 'Retrying...' : 'Retry'}
              </button>
            </div>
          </div>
        )}

        {/* WhatsApp Login Alert Banner */}
        {lastLoginAlert && (
          <div className="px-4 sm:px-6 lg:px-8 pt-4 no-print">
            <div className="max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-950">
              <div className="flex items-center gap-2.5 min-w-0">
                <MessageCircle className="w-4 h-4 text-emerald-700 shrink-0" />
                <span className="leading-snug">
                  Login logged for <strong className="font-semibold">{lastLoginAlert.displayName}</strong>{' '}
                  (<span className="font-mono">{lastLoginAlert.contact}</span>) via {lastLoginAlert.method}.{' '}
                  {lastLoginAlert.autoSent
                    ? 'WhatsApp alert sent automatically to Prince Kumar.'
                    : 'Send confirmation to Prince Kumar on WhatsApp.'}
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={buildWhatsAppUrl(settings.supportPhone, lastLoginAlert.message)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-emerald-700 rounded-md hover:bg-emerald-800 transition-colors whitespace-nowrap"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  {lastLoginAlert.autoSent ? 'Open WhatsApp' : 'Send Login Alert on WhatsApp'}
                </a>
                <button
                  type="button"
                  onClick={dismissLoginAlert}
                  aria-label="Dismiss login alert"
                  className="p-1.5 rounded-md text-emerald-800 hover:bg-emerald-100 transition-colors"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Main Viewport */}
        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 max-w-[1440px] w-full mx-auto">
          {activeSection === 'overview' && (
            <OverviewView
              customers={customers}
              policies={policies}
              payments={payments}
              uid={user.uid}
              currency={settings.currency}
              loading={dataLoading}
              isAdmin={isAdmin}
              onNavigate={handleNavigate}
              onSeedSample={() => void handleSeedSample()}
              seeding={seeding}
              whatsappNumber={settings.supportPhone}
              hasMoreCustomers={hasMore.customers}
              loadingMoreCustomers={loadingMore.customers}
              onLoadMoreCustomers={() => void loadMoreCollection('customers')}
              onNotify={pushToast}
            />
          )}
          {activeSection === 'advisor' && (
            <AdvisorProfileView
              onNotify={pushToast}
              onOpenQuotes={() => setActiveSection('quotes')}
            />
          )}
          {activeSection === 'quotes' && (
            <QuotesView
              uid={user.uid}
              currency={settings.currency}
              whatsappNumber={settings.supportPhone}
              onNotify={pushToast}
            />
          )}
          {activeSection === 'policies' && (
            <PoliciesView
              key={policyInitialCategory}
              policies={policies}
              customers={customers}
              agents={agents}
              uid={user.uid}
              currency={settings.currency}
              initialCategory={policyInitialCategory}
              hasMore={hasMore.policies}
              loadingMore={loadingMore.policies}
              onLoadMore={() => void loadMoreCollection('policies')}
              onNotify={pushToast}
            />
          )}
          {activeSection === 'customers' && (
            <CustomersView
              customers={customers}
              policies={policies}
              payments={payments}
              uid={user.uid}
              currency={settings.currency}
              whatsappNumber={settings.supportPhone}
              hasMore={hasMore.customers}
              loadingMore={loadingMore.customers}
              onLoadMore={() => void loadMoreCollection('customers')}
              onNotify={pushToast}
            />
          )}
          {activeSection === 'agents' && (
            <AgentsView
              agents={agents}
              policies={policies}
              payments={payments}
              uid={user.uid}
              isAdmin={isAdmin}
              currency={settings.currency}
              onNotify={pushToast}
            />
          )}
          {activeSection === 'payments' && (
            <PaymentsView
              payments={payments}
              policies={policies}
              settings={settings}
              uid={user.uid}
              currency={settings.currency}
              hasMore={hasMore.payments}
              loadingMore={loadingMore.payments}
              onLoadMore={() => void loadMoreCollection('payments')}
              onNotify={pushToast}
            />
          )}
          {activeSection === 'reports' && (
            <ReportsView
              customers={customers}
              policies={policies}
              agents={agents}
              payments={payments}
              currency={settings.currency}
              onNotify={pushToast}
            />
          )}
          {activeSection === 'notifications' && (
            <NotificationsView
              notifications={notifications}
              policies={policies}
              payments={payments}
              uid={user.uid}
              currency={settings.currency}
              whatsappNumber={settings.supportPhone}
              hasMore={hasMore.notifications}
              loadingMore={loadingMore.notifications}
              onLoadMore={() => void loadMoreCollection('notifications')}
              onNotify={pushToast}
            />
          )}
          {activeSection === 'settings' && (
            <SettingsView
              settings={settings}
              onSettingsUpdated={setSettings}
              onSeedSample={() => void handleSeedSample()}
              seeding={seeding}
              onNotify={pushToast}
            />
          )}
        </main>
      </div>

      <ToastContainer
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <DashboardShell />
      </AuthProvider>
    </ErrorBoundary>
  );
}
