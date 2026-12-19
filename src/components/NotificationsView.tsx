import { useMemo, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  AlertTriangle,
  CalendarClock,
  CheckCheck,
  CreditCard,
  MessageCircle,
  RefreshCw,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { daysUntil, formatCurrency, formatDate } from '../lib/formatters';
import { buildWhatsAppUrl } from '../lib/whatsapp';
import { EmptyState } from './EmptyState';
import type {
  NotificationItem,
  NotificationType,
  Payment,
  Policy,
} from '../types/insurance';

interface NotificationsViewProps {
  notifications: NotificationItem[];
  policies: Policy[];
  payments: Payment[];
  uid: string;
  currency: 'INR' | 'USD';
  whatsappNumber?: string;
  hasMore?: boolean;
  loadingMore?: boolean;
  onLoadMore?: () => void;
  onNotify: (type: 'success' | 'error' | 'info', msg: string) => void;
}

const FILTER_TABS: { id: NotificationType | 'all'; label: string }[] = [
  { id: 'all', label: 'All Alerts' },
  { id: 'expiry', label: 'Policy Expiry' },
  { id: 'premium', label: 'Upcoming Premium' },
  { id: 'customer', label: 'New Customers' },
  { id: 'payment', label: 'Payment Due' },
];

export function NotificationsView({
  notifications,
  policies,
  payments,
  uid,
  currency,
  whatsappNumber,
  hasMore = false,
  loadingMore = false,
  onLoadMore,
  onNotify,
}: NotificationsViewProps) {
  const [filter, setFilter] = useState<NotificationType | 'all'>('all');
  const [scanning, setScanning] = useState(false);

  const filtered = useMemo(() => {
    return notifications
      .filter((n) => (filter === 'all' ? true : n.type === filter))
      .sort((a, b) => {
        if (a.isRead !== b.isRead) return a.isRead ? 1 : -1;
        const ta = a.createdAt?.toMillis?.() || 0;
        const tb = b.createdAt?.toMillis?.() || 0;
        return tb - ta;
      });
  }, [notifications, filter]);

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  const markRead = async (n: NotificationItem) => {
    if (n.isRead) return;
    try {
      await updateDoc(doc(db, 'notifications', n.id), { isRead: true });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `notifications/${n.id}`);
    }
  };

  const markAllRead = async () => {
    const unread = notifications.filter((n) => !n.isRead);
    if (unread.length === 0) return;
    try {
      const batch = writeBatch(db);
      for (const n of unread) {
        batch.update(doc(db, 'notifications', n.id), { isRead: true });
      }
      await batch.commit();
      onNotify('success', `Marked ${unread.length} notifications as read.`);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, 'notifications');
    }
  };

  const removeNotification = async (n: NotificationItem) => {
    try {
      await deleteDoc(doc(db, 'notifications', n.id));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `notifications/${n.id}`);
    }
  };

  const scanAndGenerateAlerts = async () => {
    setScanning(true);
    try {
      const existingKeys = new Set(
        notifications.map((n) => `${n.type}:${n.relatedEntityId || ''}`),
      );
      const batch = writeBatch(db);
      let created = 0;

      const MAX_BATCH_OPS = 450;

      for (const p of policies) {
        if (created >= MAX_BATCH_OPS) break;
        if (p.status === 'Cancelled') continue;
        const d = daysUntil(p.expiryDate);
        if (d <= 45) {
          const key = `expiry:${p.id}`;
          if (!existingKeys.has(key)) {
            const ref = doc(collection(db, 'notifications'));
            batch.set(ref, {
              title: d < 0 ? 'Policy Expired' : 'Policy Expiry Reminder',
              message: `${p.policyNumber} (${p.customerName}) ${
                d < 0 ? `expired ${Math.abs(d)} days ago` : `expires in ${d} days`
              } on ${formatDate(p.expiryDate)}.`,
              type: 'expiry',
              priority: d <= 15 ? 'high' : 'medium',
              relatedEntityId: p.id,
              relatedEntityType: 'policy',
              isRead: false,
              createdBy: uid,
              createdAt: serverTimestamp(),
            });
            created++;
          }
        }
      }

      for (const pay of payments) {
        if (created >= MAX_BATCH_OPS) break;
        if (pay.status === 'Paid') continue;
        const key = `payment:${pay.id}`;
        if (!existingKeys.has(key)) {
          const ref = doc(collection(db, 'notifications'));
          batch.set(ref, {
            title: pay.status === 'Overdue' ? 'Overdue Payment Alert' : 'Upcoming Premium Due',
            message: `${pay.receiptNumber} for ${pay.customerName} (${formatCurrency(pay.amount, currency)}) is due ${formatDate(pay.dueDate)}.`,
            type: 'payment',
            priority: pay.status === 'Overdue' ? 'high' : 'medium',
            relatedEntityId: pay.id,
            relatedEntityType: 'payment',
            isRead: false,
            createdBy: uid,
            createdAt: serverTimestamp(),
          });
          created++;
        }
      }

      if (created === 0) {
        onNotify('info', 'All expiry and payment reminders are already up to date.');
      } else {
        await batch.commit();
        onNotify('success', `Generated ${created} new reminder${created === 1 ? '' : 's'}.`);
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'notifications');
    } finally {
      setScanning(false);
    }
  };

  const renderIcon = (type: NotificationType) => {
    switch (type) {
      case 'expiry':
        return <AlertTriangle className="w-4 h-4 text-red-700" />;
      case 'premium':
        return <CalendarClock className="w-4 h-4 text-amber-700" />;
      case 'payment':
        return <CreditCard className="w-4 h-4 text-gold-600" />;
      case 'customer':
      default:
        return <UserPlus className="w-4 h-4 text-navy-900" />;
    }
  };

  return (
    <div className="space-y-5 animate-panel-in">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg overflow-x-auto max-w-full">
          {FILTER_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                filter === tab.id
                  ? 'bg-white text-navy-900 shadow-sm'
                  : 'text-slate-600 hover:text-navy-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void scanAndGenerateAlerts()}
            disabled={scanning}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-navy-900 bg-gold-50 border border-gold-300 rounded-lg hover:bg-gold-100 disabled:opacity-60 whitespace-nowrap"
          >
            <RefreshCw className={`w-4 h-4 ${scanning ? 'animate-spin' : ''}`} />
            Scan Live Alerts
          </button>
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={() => void markAllRead()}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-white bg-navy-900 rounded-lg hover:bg-navy-800 whitespace-nowrap"
            >
              <CheckCheck className="w-4 h-4" />
              Mark All Read
            </button>
          )}
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title="No alerts in this view"
          description="Click Scan Live Alerts to check policies expiring within 45 days and any pending or overdue payments."
          actionLabel="Scan Live Alerts"
          onAction={() => void scanAndGenerateAlerts()}
        />
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden">
          {filtered.map((n) => (
            <div
              key={n.id}
              onClick={() => void markRead(n)}
              className={`px-6 py-4 flex items-start gap-4 cursor-pointer transition-colors ${
                n.isRead ? 'bg-white hover:bg-slate-50' : 'bg-gold-50/40 hover:bg-gold-50/70'
              }`}
            >
              <div className="p-2 rounded-lg bg-white border border-slate-200 shrink-0 mt-0.5">
                {renderIcon(n.type)}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <p className={`text-sm ${n.isRead ? 'font-medium text-slate-800' : 'font-semibold text-navy-900'}`}>
                    {n.title}
                  </p>
                  <span className="text-[11px] text-slate-400">·</span>
                  <span
                    className={`text-[11px] font-medium capitalize ${
                      n.priority === 'high'
                        ? 'text-red-700'
                        : n.priority === 'medium'
                          ? 'text-amber-700'
                          : 'text-slate-500'
                    }`}
                  >
                    {n.priority} priority
                  </span>
                </div>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">{n.message}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {(n.type === 'customer' || n.type === 'payment') && (
                  <a
                    href={buildWhatsAppUrl(
                      whatsappNumber,
                      `*PRINCE LIFE — ${n.title}*\n${n.message}`,
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => e.stopPropagation()}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium hover:bg-emerald-100 transition-colors whitespace-nowrap"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    WhatsApp
                  </a>
                )}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    void removeNotification(n);
                  }}
                  aria-label="Delete alert"
                  className="p-1.5 rounded-md text-slate-400 hover:text-red-700 hover:bg-red-50 shrink-0"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
          {hasMore && onLoadMore && (
            <div className="px-5 py-3 bg-slate-50/50 text-center">
              <button
                type="button"
                onClick={onLoadMore}
                disabled={loadingMore}
                className="px-4 py-1.5 text-xs font-medium text-navy-900 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-60"
              >
                {loadingMore ? 'Loading more alerts...' : 'Load more alerts'}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
