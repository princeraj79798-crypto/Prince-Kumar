import { useEffect, useRef, useState } from 'react';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import {
  Award,
  Building2,
  Calculator,
  Calendar,
  CheckCircle2,
  Download,
  ExternalLink,
  FileText,
  Globe,
  Mail,
  MapPin,
  Phone,
  Printer,
  RotateCw,
  ShieldCheck,
  Trash2,
  Upload,
  UserCheck,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  BRAND_DEFAULTS,
  GENERATED_ASSETS,
  ICICI_ADVISOR,
  PRINCIPAL_ADVISOR,
} from '../lib/constants';
import {
  deleteCertificate,
  loadCertificate,
  saveCertificate,
  type StoredCertificate,
} from '../lib/certificateStore';
import { formatDate, todayISO } from '../lib/formatters';
import { useAuth } from '../contexts/AuthContext';
import { BrandMark } from './BrandMark';

interface AdvisorProfileViewProps {
  onNotify: (type: 'success' | 'error' | 'info', msg: string) => void;
  onOpenQuotes?: () => void;
}

type ProfileKey = 'icici' | 'turtlemint';
type RotationAngle = -90 | 0 | 90 | 180;

const MAX_CERT_BYTES = 4 * 1024 * 1024; // 4 MB local browser storage limit

const ROTATION_STEPS: RotationAngle[] = [-90, 0, 90, 180];

const ROTATION_CLASS: Record<RotationAngle, string> = {
  [-90]: '-rotate-90',
  0: 'rotate-0',
  90: 'rotate-90',
  180: 'rotate-180',
};

export function AdvisorProfileView({ onNotify, onOpenQuotes }: AdvisorProfileViewProps) {
  const { user, profile, isAdmin, refreshProfile } = useAuth();
  const [activeProfile, setActiveProfile] = useState<ProfileKey>('icici');
  const [cardRotation, setCardRotation] = useState<RotationAngle>(-90);
  const [uploadedCert, setUploadedCert] = useState<StoredCertificate | null>(null);
  const [uploading, setUploading] = useState(false);
  const [syncingProfile, setSyncingProfile] = useState(false);
  const [syncingAgent, setSyncingAgent] = useState(false);
  const [syncingIciciAgent, setSyncingIciciAgent] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let active = true;
    void loadCertificate().then((cert) => {
      if (active) setUploadedCert(cert);
    });
    return () => {
      active = false;
    };
  }, []);

  const handleFileChange = (file: File | undefined) => {
    if (!file) return;
    const allowed = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
    if (!allowed.includes(file.type)) {
      onNotify('error', 'Please upload a PDF, JPG, PNG, or WebP certificate file.');
      return;
    }
    if (file.size > MAX_CERT_BYTES) {
      onNotify('error', 'Certificate file must be 4 MB or smaller.');
      return;
    }

    setUploading(true);
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const record: StoredCertificate = {
          name: file.name,
          mimeType: file.type,
          size: file.size,
          uploadedAt: new Date().toISOString(),
          dataUrl: String(reader.result || ''),
        };
        await saveCertificate(record);
        setUploadedCert(record);
        onNotify('success', `Uploaded certificate "${file.name}".`);
      } catch (err) {
        console.error(err);
        onNotify('error', 'Could not save certificate in this browser.');
      } finally {
        setUploading(false);
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
    };
    reader.onerror = () => {
      setUploading(false);
      onNotify('error', 'Failed to read the selected file.');
    };
    reader.readAsDataURL(file);
  };

  const handleRemoveCert = async () => {
    try {
      await deleteCertificate();
      setUploadedCert(null);
      onNotify('info', 'Removed uploaded certificate.');
    } catch {
      onNotify('error', 'Unable to remove certificate right now.');
    }
  };

  const handleSyncUserProfile = async () => {
    if (!user) return;
    setSyncingProfile(true);
    try {
      await updateDoc(doc(db, 'users', user.uid), {
        displayName: PRINCIPAL_ADVISOR.fullName,
        designation: PRINCIPAL_ADVISOR.designation,
        branch: PRINCIPAL_ADVISOR.branch,
        updatedAt: serverTimestamp(),
      });
      await refreshProfile();
      onNotify('success', 'Synced Prince Kumar profile details to your account.');
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${user.uid}`);
    } finally {
      setSyncingProfile(false);
    }
  };

  const handleAddToAgentRoster = async () => {
    if (!user || !isAdmin) return;
    setSyncingAgent(true);
    try {
      const ref = doc(db, 'agents', 'agent_prince_kumar');
      const existingSnap = await getDoc(ref);
      const sharedFields = {
        agentCode: PRINCIPAL_ADVISOR.advisorCode,
        fullName: PRINCIPAL_ADVISOR.fullName,
        email: PRINCIPAL_ADVISOR.email,
        phone: profile?.phone || 'Not provided',
        photoURL: profile?.photoURL || GENERATED_ASSETS.adminAvatar,
        specialization: 'Car, Bike, Commercial Vehicle & Health',
        commissionRate: 12,
        targetAmount: 300000,
        status: 'Active',
        joinedDate: todayISO(),
        branch: PRINCIPAL_ADVISOR.branch,
        linkedUid: user.uid,
        updatedAt: serverTimestamp(),
      };
      if (existingSnap.exists()) {
        await updateDoc(ref, sharedFields);
      } else {
        await setDoc(ref, {
          ...sharedFields,
          createdBy: user.uid,
          createdAt: serverTimestamp(),
        });
      }
      onNotify(
        'success',
        `Synced ${PRINCIPAL_ADVISOR.fullName} (${PRINCIPAL_ADVISOR.advisorCode}) in Agents roster.`,
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'agents/agent_prince_kumar');
    } finally {
      setSyncingAgent(false);
    }
  };

  const handleAddIciciToAgentRoster = async () => {
    if (!user || !isAdmin) return;
    setSyncingIciciAgent(true);
    try {
      const ref = doc(db, 'agents', 'agent_prince_icici');
      const existingSnap = await getDoc(ref);
      const sharedFields = {
        agentCode: ICICI_ADVISOR.advisorCode,
        fullName: ICICI_ADVISOR.fullName,
        email: ICICI_ADVISOR.partnerEmail,
        phone: ICICI_ADVISOR.mobile,
        photoURL: profile?.photoURL || GENERATED_ASSETS.adminAvatar,
        specialization: 'Life, Term, Health & Savings',
        commissionRate: 12,
        targetAmount: 300000,
        status: 'Active',
        joinedDate: todayISO(),
        branch: ICICI_ADVISOR.branchShort,
        linkedUid: user.uid,
        updatedAt: serverTimestamp(),
      };
      if (existingSnap.exists()) {
        await updateDoc(ref, sharedFields);
      } else {
        await setDoc(ref, {
          ...sharedFields,
          createdBy: user.uid,
          createdAt: serverTimestamp(),
        });
      }
      onNotify(
        'success',
        `Synced ${ICICI_ADVISOR.shortCompany} (${ICICI_ADVISOR.advisorCode}) in Agents roster.`,
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'agents/agent_prince_icici');
    } finally {
      setSyncingIciciAgent(false);
    }
  };

  const handleRotateCard = () => {
    const idx = ROTATION_STEPS.indexOf(cardRotation);
    const next = ROTATION_STEPS[(idx + 1) % ROTATION_STEPS.length];
    setCardRotation(next);
  };

  const formatBytes = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  const isSideways = cardRotation === -90 || cardRotation === 90;

  return (
    <div className="space-y-6 animate-panel-in max-w-5xl">
      {/* Profile Switcher */}
      <div
        role="tablist"
        aria-label="Advisor Profiles"
        className="inline-flex flex-wrap gap-1 p-1 bg-white border border-slate-200 rounded-xl no-print"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeProfile === 'icici'}
          onClick={() => setActiveProfile('icici')}
          className={`px-4 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
            activeProfile === 'icici'
              ? 'bg-navy-900 text-white'
              : 'text-slate-600 hover:text-navy-900 hover:bg-slate-50'
          }`}
        >
          ICICI Prudential Life ({ICICI_ADVISOR.advisorCode})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeProfile === 'turtlemint'}
          onClick={() => setActiveProfile('turtlemint')}
          className={`px-4 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
            activeProfile === 'turtlemint'
              ? 'bg-navy-900 text-white'
              : 'text-slate-600 hover:text-navy-900 hover:bg-slate-50'
          }`}
        >
          Turtlemint General ({PRINCIPAL_ADVISOR.advisorCode})
        </button>
      </div>

      {activeProfile === 'icici' ? (
        <>
          {/* ICICI Prudential Life Advisor Profile */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden no-print">
            <div className="bg-navy-900 px-6 py-6 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-4 min-w-0">
                <img
                  src={profile?.photoURL || GENERATED_ASSETS.adminAvatar}
                  alt={ICICI_ADVISOR.fullName}
                  referrerPolicy="no-referrer"
                  className="w-16 h-16 rounded-full object-cover border-2 border-gold-400 shrink-0"
                />
                <div className="min-w-0">
                  <h2 className="text-xl font-bold text-white truncate">
                    {ICICI_ADVISOR.fullName}
                  </h2>
                  <p className="text-sm text-gold-300 mt-0.5">{ICICI_ADVISOR.designation}</p>
                  <p className="text-xs text-slate-300 mt-0.5 truncate">
                    {ICICI_ADVISOR.companyName}
                  </p>
                  <p className="text-xs text-slate-200 font-mono mt-1">
                    Advisor Code: {ICICI_ADVISOR.advisorCode}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {onOpenQuotes && (
                  <button
                    type="button"
                    onClick={onOpenQuotes}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-navy-900 bg-gold-300 hover:bg-gold-100 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <Calculator className="w-3.5 h-3.5" />
                    <span>Create Life / Health Quote</span>
                  </button>
                )}
                <a
                  href={ICICI_ADVISOR.website}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-white bg-white/10 hover:bg-white/20 border border-white/20 rounded-lg transition-colors whitespace-nowrap"
                >
                  <span>{ICICI_ADVISOR.websiteDisplay}</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            </div>

            <div className="p-6 space-y-6">
              {/* Complete Card Details Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="space-y-3.5 text-sm">
                  <h3 className="text-xs font-semibold text-slate-500">Official Advisor Details</h3>
                  <div className="flex items-start gap-2.5 text-slate-800">
                    <Building2 className="w-4 h-4 text-slate-400 mt-0.5 shrink-0" />
                    <div className="text-xs leading-relaxed">
                      <p className="font-semibold text-navy-900">Branch Office Address</p>
                      <p className="text-slate-600 mt-0.5">{ICICI_ADVISOR.branchAddress}</p>
                    </div>
                  </div>
                  <div className="flex items-start gap-2.5 text-slate-800">
                    <MapPin className="w-4 h-4 text-slate-400 mt-0.5 shrink-0" />
                    <div className="text-xs leading-relaxed">
                      <p className="font-semibold text-navy-900">Personal / Contact Address</p>
                      <p className="text-slate-600 mt-0.5">{ICICI_ADVISOR.personalAddress}</p>
                    </div>
                  </div>
                  <div className="flex items-start gap-2.5 text-slate-800">
                    <ShieldCheck className="w-4 h-4 text-emerald-700 mt-0.5 shrink-0" />
                    <div className="text-xs">
                      <span className="text-slate-500">Advisor Code: </span>
                      <span className="font-mono font-semibold text-navy-900">
                        {ICICI_ADVISOR.advisorCode}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="space-y-3.5 text-sm">
                  <h3 className="text-xs font-semibold text-slate-500">Contact & Focus Lines</h3>
                  <div className="flex items-start gap-2.5 text-slate-800">
                    <Phone className="w-4 h-4 text-slate-400 mt-0.5 shrink-0" />
                    <div className="text-xs">
                      <p className="font-semibold text-navy-900">Mobile / WhatsApp</p>
                      <a
                        href={`tel:${ICICI_ADVISOR.mobile.replace(/\s+/g, '')}`}
                        className="font-mono text-slate-700 hover:text-navy-900 underline-offset-2 hover:underline"
                      >
                        {ICICI_ADVISOR.mobile}
                      </a>
                    </div>
                  </div>
                  <div className="flex items-start gap-2.5 text-slate-800">
                    <Mail className="w-4 h-4 text-slate-400 mt-0.5 shrink-0" />
                    <div className="text-xs space-y-1 min-w-0">
                      <div>
                        <span className="text-slate-500 block">Partner Email</span>
                        <a
                          href={`mailto:${ICICI_ADVISOR.partnerEmail}`}
                          className="text-navy-900 font-medium break-all hover:underline"
                        >
                          {ICICI_ADVISOR.partnerEmail}
                        </a>
                      </div>
                      <div>
                        <span className="text-slate-500 block">Personal Email</span>
                        <a
                          href={`mailto:${ICICI_ADVISOR.personalEmail}`}
                          className="text-slate-700 break-all hover:underline"
                        >
                          {ICICI_ADVISOR.personalEmail}
                        </a>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-start gap-2.5 text-slate-800">
                    <Globe className="w-4 h-4 text-slate-400 mt-0.5 shrink-0" />
                    <div className="text-xs">
                      <span className="text-slate-500 block">Official Website</span>
                      <a
                        href={ICICI_ADVISOR.website}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-navy-900 font-medium hover:underline"
                      >
                        {ICICI_ADVISOR.websiteDisplay}
                      </a>
                    </div>
                  </div>
                  <div className="pt-2 border-t border-slate-100">
                    <h4 className="text-xs font-semibold text-slate-500 mb-1.5">Focus Products</h4>
                    <p className="text-xs font-medium text-navy-900 leading-relaxed">
                      {ICICI_ADVISOR.focusProducts.join(' · ')}
                    </p>
                  </div>
                </div>
              </div>

              {/* Actions */}
              <div className="flex flex-wrap items-center gap-3 pt-4 border-t border-slate-100">
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => void handleAddIciciToAgentRoster()}
                    disabled={syncingIciciAgent}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-navy-900 rounded-lg hover:bg-navy-800 disabled:opacity-60 transition-colors"
                  >
                    <UserCheck className="w-3.5 h-3.5 text-gold-300" />
                    {syncingIciciAgent
                      ? 'Syncing...'
                      : 'Add / Update in Agents Roster'}
                  </button>
                )}
                {onOpenQuotes && (
                  <button
                    type="button"
                    onClick={onOpenQuotes}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-navy-900 bg-gold-50 border border-gold-300 rounded-lg hover:bg-gold-100 transition-colors"
                  >
                    <Calculator className="w-3.5 h-3.5 text-gold-600" />
                    Create Health & Life Quote
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-navy-900 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print Credential
                </button>
              </div>
            </div>
          </section>

          {/* Uploaded ICICI Business Card Preview */}
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4 no-print">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-navy-900">
                  Uploaded Advisor Business Card
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  ICICI Prudential Life Insurance visiting card attached for reference.
                </p>
              </div>
              <button
                type="button"
                onClick={handleRotateCard}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-navy-900 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors"
              >
                <RotateCw className="w-3.5 h-3.5" />
                Rotate Card
              </button>
            </div>

            <div className="bg-slate-100 border border-slate-200 rounded-xl p-4 sm:p-6">
              {isSideways ? (
                <div className="relative aspect-[16/10] w-full max-w-2xl mx-auto overflow-hidden rounded-lg bg-white border border-slate-200">
                  <img
                    src={ICICI_ADVISOR.cardImage}
                    alt="ICICI Prudential Life Insurance advisor business card for Prince Kumar"
                    className={`absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[62.5%] h-[160%] object-contain transition-transform duration-200 ${ROTATION_CLASS[cardRotation]}`}
                  />
                </div>
              ) : (
                <div className="aspect-[10/16] w-full max-w-sm mx-auto overflow-hidden rounded-lg bg-white border border-slate-200">
                  <img
                    src={ICICI_ADVISOR.cardImage}
                    alt="ICICI Prudential Life Insurance advisor business card for Prince Kumar"
                    className={`w-full h-full object-contain transition-transform duration-200 ${ROTATION_CLASS[cardRotation]}`}
                  />
                </div>
              )}
            </div>
          </section>

          {/* Printable ICICI Prudential Credential Card */}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-3 no-print">
              <div className="flex items-center gap-2">
                <Award className="w-5 h-5 text-gold-600" />
                <h2 className="text-base font-semibold text-navy-900">
                  ICICI Prudential Advisor Credential Card
                </h2>
              </div>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-navy-900 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                <Printer className="w-3.5 h-3.5" />
                Print Credential
              </button>
            </div>

            <div
              id="printable-certificate"
              className="bg-white border-2 border-navy-900 rounded-xl p-8 sm:p-10 text-center space-y-6"
            >
              <div className="flex flex-col items-center gap-2">
                <BrandMark className="w-14 h-14" />
                <h3 className="font-serif text-2xl sm:text-3xl font-bold tracking-wide text-navy-900">
                  {BRAND_DEFAULTS.companyName}
                </h3>
                <p className="text-xs text-gold-600 font-medium">{BRAND_DEFAULTS.tagline}</p>
              </div>

              <div className="w-24 h-px bg-gold-400 mx-auto" />

              <div className="space-y-2 max-w-2xl mx-auto">
                <p className="text-xs font-medium text-slate-500">
                  {ICICI_ADVISOR.companyName}
                </p>
                <p className="font-serif text-3xl font-bold text-navy-900">
                  {ICICI_ADVISOR.fullName}
                </p>
                <p className="text-sm font-medium text-slate-700">
                  {ICICI_ADVISOR.designation} · Patna, Bihar, India
                </p>
                <p className="text-xs text-slate-600 leading-relaxed pt-2">
                  Branch: {ICICI_ADVISOR.branchAddress}
                </p>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Contact Address: {ICICI_ADVISOR.personalAddress}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 max-w-2xl mx-auto pt-4 border-t border-slate-200 text-xs">
                <div>
                  <span className="block text-slate-400">Advisor Code</span>
                  <span className="font-mono font-semibold text-navy-900">
                    {ICICI_ADVISOR.advisorCode}
                  </span>
                </div>
                <div>
                  <span className="block text-slate-400">Mobile</span>
                  <span className="font-mono font-semibold text-navy-900">
                    {ICICI_ADVISOR.mobile}
                  </span>
                </div>
                <div>
                  <span className="block text-slate-400">Official Website</span>
                  <span className="font-medium text-navy-900">
                    {ICICI_ADVISOR.websiteDisplay}
                  </span>
                </div>
              </div>

              <div className="text-[11px] text-slate-500 space-y-0.5">
                <p>
                  Partner Email: <span className="font-medium">{ICICI_ADVISOR.partnerEmail}</span>
                </p>
                <p>
                  Personal Email: <span className="font-medium">{ICICI_ADVISOR.personalEmail}</span>
                </p>
              </div>

              <p className="text-[11px] text-slate-400 max-w-xl mx-auto">
                Summary credential prepared from the advisor visiting card attached in Prince Life
                workspace. For official verification, use ICICI Prudential Life partner records.
              </p>
            </div>
          </section>
        </>
      ) : (
        <>
          {/* Verified Turtlemint Advisor Profile Summary */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden no-print">
            <div className="bg-navy-900 px-6 py-6 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-4 min-w-0">
                <img
                  src={profile?.photoURL || GENERATED_ASSETS.adminAvatar}
                  alt={PRINCIPAL_ADVISOR.fullName}
                  referrerPolicy="no-referrer"
                  className="w-16 h-16 rounded-full object-cover border-2 border-gold-400 shrink-0"
                />
                <div className="min-w-0">
                  <h2 className="text-xl font-bold text-white truncate">
                    {PRINCIPAL_ADVISOR.fullName}
                  </h2>
                  <p className="text-sm text-gold-300 mt-0.5">{PRINCIPAL_ADVISOR.designation}</p>
                  <p className="text-xs text-slate-300 font-mono mt-1">
                    Advisor Code: {PRINCIPAL_ADVISOR.advisorCode} · DP No.:{' '}
                    {PRINCIPAL_ADVISOR.dpNumber}
                  </p>
                </div>
              </div>

              <a
                href={PRINCIPAL_ADVISOR.profileUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-navy-900 bg-gold-300 hover:bg-gold-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <span>Open Turtlemint Profile</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>

            <div className="p-6 space-y-6">
              {/* Quick Public Milestones */}
              <div className="grid grid-cols-3 gap-4 border-b border-slate-100 pb-5">
                <div>
                  <p className="text-xs text-slate-500">Policies Sold</p>
                  <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-navy-900">
                    {PRINCIPAL_ADVISOR.policiesSold}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Courses Completed</p>
                  <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-gold-600">
                    {PRINCIPAL_ADVISOR.coursesCompleted}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Experience</p>
                  <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-navy-900">
                    {PRINCIPAL_ADVISOR.experienceYears} yr
                  </p>
                </div>
              </div>

              {/* Complete Imported Details */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="space-y-3 text-sm">
                  <h3 className="text-xs font-semibold text-slate-500">Verified Details</h3>
                  <div className="flex items-start gap-2.5 text-slate-800">
                    <Mail className="w-4 h-4 text-slate-400 mt-0.5 shrink-0" />
                    <span className="break-all">{PRINCIPAL_ADVISOR.email}</span>
                  </div>
                  <div className="flex items-start gap-2.5 text-slate-800">
                    <Calendar className="w-4 h-4 text-slate-400 mt-0.5 shrink-0" />
                    <span>
                      Date of Birth:{' '}
                      <span className="font-mono text-xs">
                        {formatDate(PRINCIPAL_ADVISOR.dateOfBirth)}
                      </span>
                    </span>
                  </div>
                  <div className="flex items-start gap-2.5 text-slate-800">
                    <MapPin className="w-4 h-4 text-slate-400 mt-0.5 shrink-0" />
                    <span className="text-xs leading-relaxed">{PRINCIPAL_ADVISOR.address}</span>
                  </div>
                  <div className="flex items-start gap-2.5 text-slate-800">
                    <ShieldCheck className="w-4 h-4 text-emerald-700 mt-0.5 shrink-0" />
                    <span className="text-xs">
                      Partner ID: <span className="font-mono">{PRINCIPAL_ADVISOR.partnerId}</span>
                    </span>
                  </div>
                </div>

                <div className="space-y-3">
                  <h3 className="text-xs font-semibold text-slate-500">About Advisor</h3>
                  <p className="text-sm text-slate-700 leading-relaxed">
                    {PRINCIPAL_ADVISOR.about}
                  </p>
                  <div className="pt-2">
                    <h4 className="text-xs font-semibold text-slate-500 mb-2">
                      Active Product Lines
                    </h4>
                    <p className="text-xs font-medium text-navy-900">
                      {PRINCIPAL_ADVISOR.enabledProducts.map((p) => p.name).join(' · ')}
                    </p>
                  </div>
                </div>
              </div>

              {/* Sync Actions */}
              <div className="flex flex-wrap items-center gap-3 pt-4 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => void handleSyncUserProfile()}
                  disabled={syncingProfile}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-navy-900 rounded-lg hover:bg-navy-800 disabled:opacity-60 transition-colors"
                >
                  <CheckCircle2 className="w-3.5 h-3.5 text-gold-300" />
                  {syncingProfile ? 'Syncing...' : 'Sync to My Account Profile'}
                </button>
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => void handleAddToAgentRoster()}
                    disabled={syncingAgent}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-navy-900 bg-gold-50 border border-gold-300 rounded-lg hover:bg-gold-100 disabled:opacity-60 transition-colors"
                  >
                    <UserCheck className="w-3.5 h-3.5 text-gold-600" />
                    {syncingAgent ? 'Adding...' : 'Add / Update in Agents Roster'}
                  </button>
                )}
              </div>
            </div>
          </section>

          {/* Official Certificate Upload & Preview */}
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5 no-print">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="p-2 rounded-lg bg-gold-50 text-gold-600 shrink-0">
                  <FileText className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-semibold text-navy-900">
                    Your Official Certificate (PDF / Image)
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                    Turtlemint keeps the signed POSP/IRDAI PDF private behind login. Upload your
                    downloaded certificate here to view, keep, and access it anytime on this device.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/pdf,image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => handleFileChange(e.target.files?.[0])}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploading}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-navy-900 rounded-lg hover:bg-navy-800 disabled:opacity-60 whitespace-nowrap"
                >
                  <Upload className="w-3.5 h-3.5" />
                  {uploading
                    ? 'Uploading...'
                    : uploadedCert
                      ? 'Replace Certificate'
                      : 'Upload Certificate'}
                </button>
              </div>
            </div>

            {uploadedCert ? (
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-slate-50 border-b border-slate-200 text-xs">
                  <div className="min-w-0">
                    <p className="font-medium text-navy-900 truncate">{uploadedCert.name}</p>
                    <p className="text-slate-500 font-mono">
                      {formatBytes(uploadedCert.size)} · Uploaded {formatDate(uploadedCert.uploadedAt)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <a
                      href={uploadedCert.dataUrl}
                      download={uploadedCert.name}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 font-medium text-navy-900 bg-white border border-slate-300 rounded-md hover:bg-slate-100"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download
                    </a>
                    <button
                      type="button"
                      onClick={() => void handleRemoveCert()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 font-medium text-red-700 bg-white border border-red-200 rounded-md hover:bg-red-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Remove
                    </button>
                  </div>
                </div>
                <div className="bg-slate-100 p-4 flex items-center justify-center">
                  {uploadedCert.mimeType === 'application/pdf' ? (
                    <iframe
                      src={uploadedCert.dataUrl}
                      title={uploadedCert.name}
                      className="w-full h-[520px] rounded-lg bg-white border border-slate-200"
                    />
                  ) : (
                    <img
                      src={uploadedCert.dataUrl}
                      alt="Uploaded advisor certificate"
                      className="max-h-[560px] w-auto rounded-lg border border-slate-200 bg-white object-contain"
                    />
                  )}
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full border border-dashed border-slate-300 hover:border-gold-400 rounded-xl px-6 py-10 text-center bg-slate-50/70 hover:bg-gold-50/30 transition-colors"
              >
                <Upload className="w-6 h-6 text-slate-400 mx-auto mb-2" />
                <p className="text-sm font-medium text-navy-900">
                  Click to attach your Turtlemint / IRDAI certificate
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  Supports PDF, JPG, PNG, or WebP (up to 4 MB)
                </p>
              </button>
            )}
          </section>

          {/* Printable Prince Life Advisor Credential */}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-3 no-print">
              <div className="flex items-center gap-2">
                <Award className="w-5 h-5 text-gold-600" />
                <h2 className="text-base font-semibold text-navy-900">
                  Prince Life Advisor Credential Card
                </h2>
              </div>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-navy-900 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                <Printer className="w-3.5 h-3.5" />
                Print Credential
              </button>
            </div>

            <div
              id="printable-certificate"
              className="bg-white border-2 border-navy-900 rounded-xl p-8 sm:p-10 text-center space-y-6"
            >
              <div className="flex flex-col items-center gap-2">
                <BrandMark className="w-14 h-14" />
                <h3 className="font-serif text-2xl sm:text-3xl font-bold tracking-wide text-navy-900">
                  {BRAND_DEFAULTS.companyName}
                </h3>
                <p className="text-xs text-gold-600 font-medium">{BRAND_DEFAULTS.tagline}</p>
              </div>

              <div className="w-24 h-px bg-gold-400 mx-auto" />

              <div className="space-y-2 max-w-xl mx-auto">
                <p className="text-xs font-medium text-slate-500">Advisor Credential Summary</p>
                <p className="font-serif text-3xl font-bold text-navy-900">
                  {PRINCIPAL_ADVISOR.fullName}
                </p>
                <p className="text-sm font-medium text-slate-700">
                  {PRINCIPAL_ADVISOR.designation} · Patna, Bihar, India
                </p>
                <p className="text-xs text-slate-600 leading-relaxed pt-2">
                  Authorized lines listed on public advisor profile:{' '}
                  <span className="font-medium text-navy-900">
                    {PRINCIPAL_ADVISOR.enabledProducts.map((p) => p.name).join(', ')}
                  </span>
                  . Completed {PRINCIPAL_ADVISOR.coursesCompleted} courses with{' '}
                  {PRINCIPAL_ADVISOR.policiesSold} policies sold.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 max-w-2xl mx-auto pt-4 border-t border-slate-200 text-xs">
                <div>
                  <span className="block text-slate-400">Advisor / Referral Code</span>
                  <span className="font-mono font-semibold text-navy-900">
                    {PRINCIPAL_ADVISOR.advisorCode}
                  </span>
                </div>
                <div>
                  <span className="block text-slate-400">DP Number</span>
                  <span className="font-mono font-semibold text-navy-900">
                    {PRINCIPAL_ADVISOR.dpNumber}
                  </span>
                </div>
                <div>
                  <span className="block text-slate-400">Date of Birth</span>
                  <span className="font-mono font-semibold text-navy-900">
                    {formatDate(PRINCIPAL_ADVISOR.dateOfBirth)}
                  </span>
                </div>
              </div>

              <p className="text-[11px] text-slate-400 max-w-xl mx-auto">
                Summary card generated from public advisor profile ({PRINCIPAL_ADVISOR.profileUrl}).
                Attach your signed Turtlemint / IRDAI PDF above for official verification copies.
              </p>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
