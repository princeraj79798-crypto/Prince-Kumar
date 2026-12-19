import { useEffect, useState, type FormEvent } from 'react';
import {
  collection,
  doc,
  documentId,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { ShieldCheck, Building2, UserCog, Database, MessageCircle, Send, RefreshCw } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { BOOTSTRAPPED_ADMIN_EMAIL, sanitizeString } from '../lib/constants';
import {
  buildWhatsAppUrl,
  getWhatsAppApiStatus,
  sendWhatsAppAutoAlert,
  type WhatsAppApiStatus,
} from '../lib/whatsapp';
import { useAuth } from '../contexts/AuthContext';
import type { BusinessSettings, UserProfile } from '../types/insurance';

interface SettingsViewProps {
  settings: BusinessSettings;
  onSettingsUpdated: (next: BusinessSettings) => void;
  onSeedSample: () => void;
  seeding: boolean;
  onNotify: (type: 'success' | 'error' | 'info', msg: string) => void;
}

export function SettingsView({
  settings,
  onSettingsUpdated,
  onSeedSample,
  seeding,
  onNotify,
}: SettingsViewProps) {
  const { user, profile, isAdmin, refreshProfile } = useAuth();

  const [displayName, setDisplayName] = useState(profile?.displayName || '');
  const [phone, setPhone] = useState(profile?.phone || '');
  const [designation, setDesignation] = useState(profile?.designation || '');
  const [branch, setBranch] = useState(profile?.branch || '');
  const [savingProfile, setSavingProfile] = useState(false);

  const [biz, setBiz] = useState<BusinessSettings>(settings);
  const [savingBiz, setSavingBiz] = useState(false);

  const [staff, setStaff] = useState<UserProfile[]>([]);
  const [loadingStaff, setLoadingStaff] = useState(false);
  const [waStatus, setWaStatus] = useState<WhatsAppApiStatus | null>(null);
  const [testingWa, setTestingWa] = useState(false);
  const [checkingWa, setCheckingWa] = useState(false);
  const [waTestNote, setWaTestNote] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    setDisplayName(profile?.displayName || '');
    setPhone(profile?.phone || '');
    setDesignation(profile?.designation || '');
    setBranch(profile?.branch || '');
  }, [profile]);

  useEffect(() => {
    setBiz(settings);
  }, [settings]);

  useEffect(() => {
    if (!isAdmin) return;
    let active = true;
    const loadStaff = async () => {
      setLoadingStaff(true);
      try {
        const snap = await getDocs(
          query(
            collection(db, 'users'),
            orderBy('createdAt', 'desc'),
            orderBy(documentId(), 'desc'),
            limit(50),
          ),
        );
        const rows = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<UserProfile, 'id'>) }));
        if (active) setStaff(rows);
      } catch (error) {
        console.error('Failed loading staff list:', error);
      } finally {
        if (active) setLoadingStaff(false);
      }
    };
    void loadStaff();
    void getWhatsAppApiStatus(user).then((status) => {
      if (active) setWaStatus(status);
    });
    return () => {
      active = false;
    };
  }, [isAdmin, user]);

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    const cleanName = sanitizeString(displayName, 120);
    if (!cleanName) {
      onNotify('error', 'Display name cannot be empty.');
      return;
    }
    setSavingProfile(true);
    try {
      await updateDoc(doc(db, 'users', user.uid), {
        displayName: cleanName,
        phone: sanitizeString(phone, 40),
        designation: sanitizeString(designation, 100),
        branch: sanitizeString(branch, 120),
        updatedAt: serverTimestamp(),
      });
      await refreshProfile();
      onNotify('success', 'Your profile settings have been saved.');
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${user.uid}`);
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSaveBusiness = async (e: FormEvent) => {
    e.preventDefault();
    if (!user || !isAdmin) return;
    const companyName = sanitizeString(biz.companyName, 100);
    if (!companyName) {
      onNotify('error', 'Company name is required.');
      return;
    }
    setSavingBiz(true);
    try {
      const nextPayload = {
        companyName,
        tagline: sanitizeString(biz.tagline, 200),
        dashboardTitle: sanitizeString(biz.dashboardTitle, 140),
        supportEmail: sanitizeString(biz.supportEmail || '', 200),
        supportPhone: sanitizeString(biz.supportPhone || '', 40),
        branchAddress: sanitizeString(biz.branchAddress || '', 300),
        licenseNumber: sanitizeString(biz.licenseNumber || '', 80),
        currency: biz.currency,
        sampleSeeded: Boolean(biz.sampleSeeded),
        updatedBy: user.uid,
        updatedAt: serverTimestamp(),
      };
      await setDoc(doc(db, 'settings', 'prince_life_config'), nextPayload, { merge: true });
      onSettingsUpdated({
        ...biz,
        companyName,
        tagline: nextPayload.tagline,
        dashboardTitle: nextPayload.dashboardTitle,
        supportEmail: nextPayload.supportEmail,
        supportPhone: nextPayload.supportPhone,
        branchAddress: nextPayload.branchAddress,
        licenseNumber: nextPayload.licenseNumber,
        updatedBy: user.uid,
      });
      onNotify('success', 'Business settings updated.');
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'settings/prince_life_config');
    } finally {
      setSavingBiz(false);
    }
  };

  const toggleStaffAdmin = async (member: UserProfile) => {
    if (!user || !isAdmin) return;
    if (member.uid === user.uid) {
      onNotify('info', 'You cannot remove your own administrator access.');
      return;
    }
    if (member.email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()) {
      onNotify('info', 'Primary owner admin access is locked for safety.');
      return;
    }
    const nextRole = member.role === 'admin' ? 'agent' : 'admin';
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'users', member.uid), {
        role: nextRole,
        updatedAt: serverTimestamp(),
      });
      if (nextRole === 'admin') {
        batch.set(doc(db, 'admins', member.uid), {
          uid: member.uid,
          email: member.email,
          grantedBy: user.uid,
          createdAt: serverTimestamp(),
        });
      } else {
        batch.delete(doc(db, 'admins', member.uid));
      }
      await batch.commit();
      setStaff((prev) => prev.map((s) => (s.uid === member.uid ? { ...s, role: nextRole } : s)));
      onNotify('success', `${member.displayName} is now ${nextRole === 'admin' ? 'Administrator' : 'Insurance Agent'}.`);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${member.uid}`);
    }
  };

  return (
    <div className="space-y-6 animate-panel-in max-w-4xl">
      {/* Personal Profile Settings */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex items-center gap-3 mb-5">
          <div className="p-2 rounded-lg bg-slate-100 text-navy-900">
            <UserCog className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-navy-900">Profile Settings</h2>
            <p className="text-xs text-slate-500">
              Signed in as {profile?.email} · {isAdmin ? 'Administrator' : 'Insurance Agent'}
            </p>
          </div>
        </div>

        <form onSubmit={(e) => void handleSaveProfile(e)} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="block">
            <span className="text-xs font-medium text-slate-700">Display Name</span>
            <input
              type="text"
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15"
            />
          </label>
          <label className="block">
            <span className="text-xs font-medium text-slate-700">Phone Number</span>
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="mt-1 w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15"
            />
          </label>
          <label className="block">
            <span className="text-xs font-medium text-slate-700">Designation</span>
            <input
              type="text"
              value={designation}
              onChange={(e) => setDesignation(e.target.value)}
              className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15"
            />
          </label>
          <label className="block">
            <span className="text-xs font-medium text-slate-700">Branch Office</span>
            <input
              type="text"
              value={branch}
              onChange={(e) => setBranch(e.target.value)}
              className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15"
            />
          </label>
          <div className="sm:col-span-2 flex justify-end pt-2">
            <button
              type="submit"
              disabled={savingProfile}
              className="px-5 py-2 text-sm font-medium text-white bg-navy-900 rounded-lg hover:bg-navy-800 disabled:opacity-60"
            >
              {savingProfile ? 'Saving...' : 'Save Profile'}
            </button>
          </div>
        </form>
      </section>

      {/* Admin Business Branding Settings */}
      {isAdmin && (
        <section className="bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-center gap-3 mb-5">
            <div className="p-2 rounded-lg bg-gold-50 text-gold-600">
              <Building2 className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-navy-900">Company & Branding Settings</h2>
              <p className="text-xs text-slate-500">
                Displayed across the sidebar, dashboard title, and printed receipts
              </p>
            </div>
          </div>

          <form onSubmit={(e) => void handleSaveBusiness(e)} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block">
              <span className="text-xs font-medium text-slate-700">Company Name</span>
              <input
                type="text"
                required
                value={biz.companyName}
                onChange={(e) => setBiz({ ...biz, companyName: e.target.value })}
                className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-700">Currency</span>
              <select
                value={biz.currency}
                onChange={(e) => setBiz({ ...biz, currency: e.target.value as 'INR' | 'USD' })}
                className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15"
              >
                <option value="INR">INR (₹)</option>
                <option value="USD">USD ($)</option>
              </select>
            </label>
            <label className="block sm:col-span-2">
              <span className="text-xs font-medium text-slate-700">Tagline</span>
              <input
                type="text"
                value={biz.tagline}
                onChange={(e) => setBiz({ ...biz, tagline: e.target.value })}
                className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-700">Support Email</span>
              <input
                type="email"
                value={biz.supportEmail || ''}
                onChange={(e) => setBiz({ ...biz, supportEmail: e.target.value })}
                className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-700">WhatsApp Alert Number</span>
              <input
                type="tel"
                value={biz.supportPhone || ''}
                onChange={(e) => setBiz({ ...biz, supportPhone: e.target.value })}
                placeholder="+91 7979871606"
                className="mt-1 w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15"
              />
              <span className="mt-1 block text-[11px] text-slate-500">
                Used for one-click WhatsApp alerts on new customers, logins, and payment dues. Silent background delivery requires Meta WhatsApp Business Cloud API.
              </span>
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-700">License Number</span>
              <input
                type="text"
                value={biz.licenseNumber || ''}
                onChange={(e) => setBiz({ ...biz, licenseNumber: e.target.value })}
                className="mt-1 w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15"
              />
            </label>
            <label className="block sm:col-span-2">
              <span className="text-xs font-medium text-slate-700">Corporate Office Address</span>
              <input
                type="text"
                value={biz.branchAddress || ''}
                onChange={(e) => setBiz({ ...biz, branchAddress: e.target.value })}
                className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15"
              />
            </label>
            <div className="sm:col-span-2 flex justify-end pt-2">
              <button
                type="submit"
                disabled={savingBiz}
                className="px-5 py-2 text-sm font-medium text-white bg-navy-900 rounded-lg hover:bg-navy-800 disabled:opacity-60"
              >
                {savingBiz ? 'Saving...' : 'Save Company Settings'}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Automatic WhatsApp Business Cloud API Status */}
      {isAdmin && (
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-lg bg-emerald-50 text-emerald-700 shrink-0">
                <MessageCircle className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-navy-900">
                  Automatic WhatsApp Alerts (Cloud API)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                  {waStatus?.configured
                    ? `Active — background alerts are sent automatically to ${waStatus.recipientMasked}.`
                    : `Waiting for server credentials — currently using one-click wa.me links to ${biz.supportPhone || '+91 7979871606'}.`}
                </p>
              </div>
            </div>
            <span
              className={`text-xs font-medium whitespace-nowrap ${
                waStatus?.configured ? 'text-emerald-700' : 'text-amber-700'
              }`}
            >
              {waStatus?.configured ? 'Cloud API Active' : 'Fallback Mode (wa.me)'}
            </span>
          </div>

          {!waStatus?.configured && (
            <div className="rounded-lg bg-slate-50 border border-slate-200 px-4 py-3 text-xs text-slate-700 leading-relaxed">
              <p className="font-medium text-navy-900 mb-1">
                To enable silent automatic delivery, add these three server secrets in Settings → Secrets:
              </p>
              <p className="font-mono text-[11px] text-slate-600">
                WHATSAPP_ACCESS_TOKEN · WHATSAPP_PHONE_NUMBER_ID · WHATSAPP_RECIPIENT_NUMBER
              </p>
              <p className="mt-1.5 text-[11px] text-slate-500">
                Values stay strictly on the server and are never exposed in the browser.
              </p>
            </div>
          )}

          {waTestNote && (
            <div
              className={`rounded-lg border px-4 py-2.5 text-xs ${
                waTestNote.ok
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-amber-50 border-amber-200 text-amber-900'
              }`}
            >
              {waTestNote.text}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              disabled={testingWa || !user}
              onClick={async () => {
                setTestingWa(true);
                setWaTestNote(null);
                try {
                  const testText = [
                    '*PRINCE LIFE — Test WhatsApp Alert*',
                    `Sent from Admin & Settings at ${new Date().toLocaleString('en-IN')}.`,
                    'If you received this message, automatic WhatsApp alerts are working properly.',
                  ].join('\n');
                  const res = await sendWhatsAppAutoAlert(user, {
                    eventType: 'alert',
                    text: testText,
                  });
                  if (res.sent) {
                    setWaTestNote({
                      ok: true,
                      text: `Test alert sent automatically via Cloud API${res.messageId ? ` (ID: ${res.messageId})` : ''}.`,
                    });
                    onNotify('success', 'Test WhatsApp alert sent automatically.');
                  } else {
                    setWaTestNote({
                      ok: false,
                      text: res.reason || 'Cloud API is not configured yet. Use "Open Test in WhatsApp" to test the wa.me link.',
                    });
                    onNotify('info', res.reason || 'Cloud API credentials not set yet.');
                  }
                } finally {
                  setTestingWa(false);
                }
              }}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              <Send className="w-3.5 h-3.5" />
              {testingWa ? 'Sending Test...' : 'Send Test WhatsApp Alert'}
            </button>

            <a
              href={buildWhatsAppUrl(
                biz.supportPhone,
                `*PRINCE LIFE — Test WhatsApp Alert*\nTesting wa.me link delivery at ${new Date().toLocaleString('en-IN')}.`,
              )}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 transition-colors whitespace-nowrap"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              Open Test in WhatsApp
            </a>

            <button
              type="button"
              disabled={checkingWa || !user}
              onClick={async () => {
                setCheckingWa(true);
                try {
                  const status = await getWhatsAppApiStatus(user);
                  if (status) {
                    setWaStatus(status);
                    onNotify(
                      'info',
                      status.configured
                        ? 'WhatsApp Cloud API is active.'
                        : 'Still in wa.me fallback mode — add server secrets to activate Cloud API.',
                    );
                  }
                } finally {
                  setCheckingWa(false);
                }
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-navy-900 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${checkingWa ? 'animate-spin' : ''}`} />
              Refresh Status
            </button>
          </div>
        </section>
      )}

      {/* Admin Role-Based Access Management */}
      {isAdmin && (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="flex items-center gap-3 px-6 py-4 border-b border-slate-200">
            <div className="p-2 rounded-lg bg-slate-100 text-navy-900">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-navy-900">Staff Role & Access Control</h2>
              <p className="text-xs text-slate-500">
                Grant or revoke Administrator access across signed-in Google accounts
              </p>
            </div>
          </div>
          {loadingStaff ? (
            <div className="px-6 py-8 text-xs text-slate-500">Loading staff accounts...</div>
          ) : (
            <div className="divide-y divide-slate-100">
              {staff.map((member) => (
                <div key={member.uid} className="px-6 py-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-navy-900 truncate">
                      {member.displayName}
                    </p>
                    <p className="text-xs text-slate-500 truncate">
                      {member.email} · UID: <span className="font-mono">{member.uid.slice(0, 10)}…</span>
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span
                      className={`text-xs font-medium ${
                        member.role === 'admin' ? 'text-gold-600' : 'text-slate-600'
                      }`}
                    >
                      {member.role === 'admin' ? 'Administrator' : 'Insurance Agent'}
                    </span>
                    {member.uid !== user?.uid && (
                      <button
                        type="button"
                        onClick={() => void toggleStaffAdmin(member)}
                        className="px-3 py-1.5 text-xs font-medium text-navy-900 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
                      >
                        {member.role === 'admin' ? 'Make Agent' : 'Make Admin'}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Sample Portfolio Utility */}
      {isAdmin && (
        <section className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-lg bg-slate-100 text-navy-900 shrink-0">
              <Database className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-navy-900">Starter Sample Portfolio</h2>
              <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                Populate realistic sample customers, agents with portraits, all 8 policy types, payments, and alerts in Firestore.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onSeedSample}
            disabled={seeding}
            className="px-4 py-2 text-sm font-medium text-navy-900 bg-gold-50 border border-gold-300 rounded-lg hover:bg-gold-100 disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            {seeding ? 'Loading...' : 'Load Sample Data'}
          </button>
        </section>
      )}
    </div>
  );
}
