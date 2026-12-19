import { useMemo, useState } from 'react';
import { collection, doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import {
  Check,
  Copy,
  HeartPulse,
  MessageCircle,
  Printer,
  Save,
  ShieldCheck,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { BRAND_DEFAULTS, ICICI_ADVISOR, PRINCIPAL_ADVISOR, sanitizeString } from '../lib/constants';
import { formatCurrency, todayISO } from '../lib/formatters';
import { buildWhatsAppUrl } from '../lib/whatsapp';
import { BrandMark } from './BrandMark';
import type { BillingCycle } from '../types/insurance';

interface QuotesViewProps {
  uid: string;
  currency: 'INR' | 'USD';
  whatsappNumber?: string;
  onNotify: (type: 'success' | 'error' | 'info', msg: string) => void;
}

type QuoteType = 'life' | 'health';

interface QuotePlan {
  id: 'essential' | 'recommended' | 'comprehensive';
  name: string;
  subtitle: string;
  annualPremium: number;
  cyclePremium: number;
  highlights: string[];
  recommended?: boolean;
}

interface SavedQuote {
  id: string;
  createdAt: string;
  quoteType: QuoteType;
  customerName: string;
  customerPhone: string;
  city: string;
  age: number;
  coverage: number;
  billingCycle: BillingCycle;
  selectedPlanName: string;
  annualPremium: number;
  cyclePremium: number;
  summaryText: string;
}

const STORAGE_KEY = 'prince_life_saved_quotes_v1';

const LIFE_COVER_OPTIONS = [2500000, 5000000, 10000000, 20000000];
const HEALTH_COVER_OPTIONS = [500000, 1000000, 1500000, 2500000, 5000000];
const BILLING_DIVISOR: Record<BillingCycle, { factor: number; label: string }> = {
  Annual: { factor: 1, label: 'per year' },
  'Half-Yearly': { factor: 0.515, label: 'per 6 months' },
  Quarterly: { factor: 0.265, label: 'per quarter' },
  Monthly: { factor: 0.089, label: 'per month' },
};

function loadSavedQuotes(): SavedQuote[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as SavedQuote[]).slice(0, 20) : [];
  } catch {
    return [];
  }
}

function saveQuotesToStorage(items: SavedQuote[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items.slice(0, 20)));
  } catch {
    // ignore quota errors
  }
}

function formatLakhsOrCrore(amount: number, currency: 'INR' | 'USD'): string {
  if (currency === 'USD') return formatCurrency(amount, 'USD');
  if (amount >= 10000000) return `₹${(amount / 10000000).toFixed(amount % 10000000 === 0 ? 0 : 1)} Cr`;
  return `₹${(amount / 100000).toFixed(0)} Lakh`;
}

export function QuotesView({ uid, currency, whatsappNumber, onNotify }: QuotesViewProps) {
  const [quoteType, setQuoteType] = useState<QuoteType>('life');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [city, setCity] = useState('Patna, Bihar');
  const [age, setAge] = useState('30');
  const [billingCycle, setBillingCycle] = useState<BillingCycle>('Annual');

  // Life inputs
  const [lifeCover, setLifeCover] = useState(10000000);
  const [policyTerm, setPolicyTerm] = useState('25');
  const [smoker, setSmoker] = useState(false);
  const [lifeRiders, setLifeRiders] = useState({
    criticalIllness: true,
    accidentalDeath: true,
    waiverOfPremium: false,
  });

  // Health inputs
  const [healthCover, setHealthCover] = useState(1000000);
  const [adults, setAdults] = useState('2');
  const [children, setChildren] = useState('1');
  const [preExisting, setPreExisting] = useState(false);
  const [healthAddons, setHealthAddons] = useState({
    superTopUp: false,
    roomRentWaiver: true,
    maternity: false,
  });

  const [selectedTier, setSelectedTier] = useState<'essential' | 'recommended' | 'comprehensive'>(
    'recommended',
  );
  const [copied, setCopied] = useState(false);
  const [savingCustomer, setSavingCustomer] = useState(false);
  const [savedQuotes, setSavedQuotes] = useState<SavedQuote[]>(() => loadSavedQuotes());

  const parsedAge = Math.min(75, Math.max(18, Number(age) || 30));
  const parsedTerm = Math.min(40, Math.max(10, Number(policyTerm) || 25));
  const parsedAdults = Math.min(4, Math.max(1, Number(adults) || 1));
  const parsedChildren = Math.min(4, Math.max(0, Number(children) || 0));

  const plans = useMemo<QuotePlan[]>(() => {
    const cycle = BILLING_DIVISOR[billingCycle];
    const round10 = (v: number) => Math.max(500, Math.round(v / 10) * 10);

    if (quoteType === 'life') {
      // Transparent indicative term/life rate model (per ₹1 Lakh cover base)
      const ageFactor = Math.exp((parsedAge - 25) * 0.052);
      const termFactor = 0.86 + (parsedTerm / 40) * 0.32;
      const smokerFactor = smoker ? 1.55 : 1;
      const units = lifeCover / 100000;
      const baseAnnual = units * 92 * ageFactor * termFactor * smokerFactor;

      const riderCost =
        (lifeRiders.criticalIllness ? baseAnnual * 0.24 : 0) +
        (lifeRiders.accidentalDeath ? units * 11 : 0) +
        (lifeRiders.waiverOfPremium ? baseAnnual * 0.08 : 0);

      const essential = round10(baseAnnual * 0.92);
      const recommended = round10(baseAnnual + riderCost);
      const comprehensive = round10(baseAnnual * 1.48 + riderCost + units * 16);

      return [
        {
          id: 'essential',
          name: 'Pure Term Shield',
          subtitle: 'Core family income protection',
          annualPremium: essential,
          cyclePremium: round10(essential * cycle.factor),
          highlights: [
            `${formatLakhsOrCrore(lifeCover, currency)} life cover for ${parsedTerm} yrs`,
            'Level sum assured death benefit',
            'Section 80C / 10(10D) eligible (as applicable)',
          ],
        },
        {
          id: 'recommended',
          name: 'ICICI Pru Smart Protect',
          subtitle: 'Balanced term + selected riders',
          annualPremium: recommended,
          cyclePremium: round10(recommended * cycle.factor),
          recommended: true,
          highlights: [
            `${formatLakhsOrCrore(lifeCover, currency)} cover · ${parsedTerm} yr term`,
            lifeRiders.criticalIllness ? 'Includes Critical Illness cover rider' : 'Optional Critical Illness upgrade',
            lifeRiders.accidentalDeath ? 'Includes Accidental Death Benefit rider' : 'Flexible payout options (lump sum / monthly)',
          ],
        },
        {
          id: 'comprehensive',
          name: 'Whole Life Return Plus',
          subtitle: 'Extended cover + premium value benefits',
          annualPremium: comprehensive,
          cyclePremium: round10(comprehensive * cycle.factor),
          highlights: [
            `${formatLakhsOrCrore(lifeCover, currency)} protection up to age 85`,
            'All selected riders + enhanced payout flexibility',
            'Ideal for long-term family legacy & savings',
          ],
        },
      ];
    }

    // Health Insurance indicative model
    const baseCoverFactor = Math.pow(healthCover / 500000, 0.58);
    const adultRate =
      parsedAge >= 60 ? 18500 : parsedAge >= 45 ? 11200 : parsedAge >= 35 ? 7900 : 6200;
    const adultsCost = adultRate * (parsedAdults === 1 ? 1 : 1 + (parsedAdults - 1) * 0.68);
    const kidsCost = parsedChildren * 2800;
    const pedFactor = preExisting ? 1.25 : 1;
    const baseAnnual = (adultsCost + kidsCost) * baseCoverFactor * pedFactor;

    const addonCost =
      (healthAddons.superTopUp ? 2400 * baseCoverFactor : 0) +
      (healthAddons.roomRentWaiver ? baseAnnual * 0.12 : 0) +
      (healthAddons.maternity ? 5200 : 0);

    const essential = round10(baseAnnual * 0.88);
    const recommended = round10(baseAnnual + addonCost);
    const comprehensive = round10(baseAnnual * 1.32 + addonCost + 3200);

    return [
      {
        id: 'essential',
        name: 'Essential Health Guard',
        subtitle: 'Cashless hospitalization essentials',
        annualPremium: essential,
        cyclePremium: round10(essential * cycle.factor),
        highlights: [
          `${formatLakhsOrCrore(healthCover, currency)} cover (${parsedAdults}A${parsedChildren > 0 ? ` + ${parsedChildren}C` : ''})`,
          'Cashless network hospitalization + day-care',
          'Pre (30 days) & post (60 days) hospital bills',
        ],
      },
      {
        id: 'recommended',
        name: 'Family Floater Advantage',
        subtitle: 'Recommended coverage with add-ons',
        annualPremium: recommended,
        cyclePremium: round10(recommended * cycle.factor),
        recommended: true,
        highlights: [
          `${formatLakhsOrCrore(healthCover, currency)} floater + restoration benefit`,
          healthAddons.roomRentWaiver ? 'No room rent capping included' : 'Standard twin-sharing room limit',
          healthAddons.superTopUp ? 'Includes Super Top-Up protection' : 'Annual preventive health check-up',
        ],
      },
      {
        id: 'comprehensive',
        name: 'Premier Zero-Deduct Care',
        subtitle: 'Maximum protection & consumables cover',
        annualPremium: comprehensive,
        cyclePremium: round10(comprehensive * cycle.factor),
        highlights: [
          `${formatLakhsOrCrore(healthCover, currency)} + high No-Claim Bonus`,
          'Non-medical consumables & single private room',
          'Priority claim desk & zero co-pay option',
        ],
      },
    ];
  }, [
    quoteType,
    billingCycle,
    parsedAge,
    parsedTerm,
    smoker,
    lifeCover,
    lifeRiders,
    healthCover,
    parsedAdults,
    parsedChildren,
    preExisting,
    healthAddons,
    currency,
  ]);

  const activePlan = plans.find((p) => p.id === selectedTier) || plans[1];
  const activeCoverage = quoteType === 'life' ? lifeCover : healthCover;
  const cycleMeta = BILLING_DIVISOR[billingCycle];

  const quoteSummaryText = useMemo(() => {
    const lines = [
      `*PRINCE LIFE — ${quoteType === 'life' ? 'Life Insurance' : 'Health Insurance'} Quote*`,
      `Date: ${todayISO()}`,
      `Customer: ${customerName.trim() || 'Valued Client'}${customerPhone.trim() ? ` (${customerPhone.trim()})` : ''}`,
      `City: ${city.trim() || 'Patna, Bihar'} · Age: ${parsedAge} yrs`,
      `Recommended Plan: ${activePlan.name}`,
      `Coverage: ${formatLakhsOrCrore(activeCoverage, currency)}`,
      quoteType === 'life'
        ? `Term: ${parsedTerm} yrs · Smoker: ${smoker ? 'Yes' : 'No'}`
        : `Members: ${parsedAdults} Adult(s), ${parsedChildren} Child(ren)`,
      `Est. Premium (${billingCycle}): ${formatCurrency(activePlan.cyclePremium, currency)} ${cycleMeta.label}`,
      `Est. Annual Premium: ${formatCurrency(activePlan.annualPremium, currency)} / year`,
      '',
      `Advisor: ${ICICI_ADVISOR.fullName}`,
      quoteType === 'life'
        ? `ICICI Prudential Life Code: ${ICICI_ADVISOR.advisorCode}`
        : `General/Health Advisor Code: ${PRINCIPAL_ADVISOR.advisorCode}`,
      `Mobile / WhatsApp: ${ICICI_ADVISOR.mobile}`,
      `Email: ${quoteType === 'life' ? ICICI_ADVISOR.partnerEmail : PRINCIPAL_ADVISOR.email}`,
      `Branch: ${ICICI_ADVISOR.branchShort}`,
      '',
      '_Note: Indicative estimate for discussion only. Final premium depends on insurer underwriting & official brochure rates._',
    ];
    return lines.join('\n');
  }, [
    quoteType,
    customerName,
    customerPhone,
    city,
    parsedAge,
    activePlan,
    activeCoverage,
    currency,
    parsedTerm,
    smoker,
    parsedAdults,
    parsedChildren,
    billingCycle,
    cycleMeta.label,
  ]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(quoteSummaryText);
      setCopied(true);
      onNotify('success', 'Quote summary copied to clipboard.');
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      onNotify('error', 'Could not copy automatically. Please copy from print view.');
    }
  };

  const handleSaveQuote = () => {
    const entry: SavedQuote = {
      id: `q_${Date.now()}`,
      createdAt: todayISO(),
      quoteType,
      customerName: customerName.trim() || 'Unnamed Prospect',
      customerPhone: customerPhone.trim(),
      city: city.trim() || 'Patna, Bihar',
      age: parsedAge,
      coverage: activeCoverage,
      billingCycle,
      selectedPlanName: activePlan.name,
      annualPremium: activePlan.annualPremium,
      cyclePremium: activePlan.cyclePremium,
      summaryText: quoteSummaryText,
    };
    const next = [entry, ...savedQuotes].slice(0, 20);
    setSavedQuotes(next);
    saveQuotesToStorage(next);
    onNotify('success', `Saved ${quoteType === 'life' ? 'Life' : 'Health'} quote for ${entry.customerName}.`);
  };

  const handleDeleteSaved = (id: string) => {
    const next = savedQuotes.filter((q) => q.id !== id);
    setSavedQuotes(next);
    saveQuotesToStorage(next);
  };

  const handleConvertToCustomer = async () => {
    const name = sanitizeString(customerName, 120);
    const phone = sanitizeString(customerPhone, 30);
    if (!name) {
      onNotify('error', 'Enter customer name before saving to directory.');
      return;
    }
    if (phone.length < 5) {
      onNotify('error', 'Enter a valid mobile number before saving customer.');
      return;
    }
    const emailCandidate = sanitizeString(customerEmail, 200);
    const safeEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailCandidate)
      ? emailCandidate
      : `${phone.replace(/\D/g, '') || 'lead'}@leads.princelife.in`;

    setSavingCustomer(true);
    try {
      const batch = writeBatch(db);
      const custRef = doc(collection(db, 'customers'));
      const notifRef = doc(collection(db, 'notifications'));
      batch.set(custRef, {
        fullName: name,
        email: safeEmail,
        phone,
        city: sanitizeString(city, 80),
        kycStatus: 'Pending',
        joinedDate: todayISO(),
        notes: `${quoteType === 'life' ? 'Life' : 'Health'} quote generated: ${activePlan.name} (${formatLakhsOrCrore(activeCoverage, currency)}, Est. ${formatCurrency(activePlan.annualPremium, currency)}/yr).`,
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(notifRef, {
        title: `Quote Lead Added (${quoteType === 'life' ? 'Life' : 'Health'})`,
        message: `${name} (${phone}) saved from ${activePlan.name} quote (${formatCurrency(activePlan.annualPremium, currency)}/yr est.).`,
        type: 'customer',
        priority: 'medium',
        relatedEntityId: custRef.id,
        relatedEntityType: 'customer',
        isRead: false,
        createdBy: uid,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      onNotify('success', `Saved ${name} to Customers directory with quote details.`);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'customers');
    } finally {
      setSavingCustomer(false);
    }
  };

  const customerWaTarget = customerPhone.replace(/\D/g, '').length >= 10 ? customerPhone : undefined;
  const selfWaUrl = buildWhatsAppUrl(whatsappNumber || ICICI_ADVISOR.whatsappNumber, quoteSummaryText);
  const customerWaUrl = customerWaTarget ? buildWhatsAppUrl(customerWaTarget, quoteSummaryText) : null;

  return (
    <div className="space-y-6 animate-panel-in max-w-6xl">
      {/* Quote Type Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3 no-print">
        <div className="inline-flex items-center p-1 bg-slate-200/80 rounded-lg">
          <button
            type="button"
            onClick={() => setQuoteType('life')}
            className={`inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-md transition-colors ${
              quoteType === 'life'
                ? 'bg-navy-900 text-white shadow-sm'
                : 'text-slate-700 hover:text-navy-900'
            }`}
          >
            <ShieldCheck className="w-4 h-4" />
            Life Insurance Quote
          </button>
          <button
            type="button"
            onClick={() => setQuoteType('health')}
            className={`inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-md transition-colors ${
              quoteType === 'health'
                ? 'bg-navy-900 text-white shadow-sm'
                : 'text-slate-700 hover:text-navy-900'
            }`}
          >
            <HeartPulse className="w-4 h-4" />
            Health Insurance Quote
          </button>
        </div>

        <p className="text-xs text-slate-500">
          Linked Advisor:{' '}
          <span className="font-mono font-medium text-navy-900">
            {quoteType === 'life'
              ? `ICICI Pru · ${ICICI_ADVISOR.advisorCode}`
              : `Turtlemint · ${PRINCIPAL_ADVISOR.advisorCode}`}
          </span>
        </p>
      </div>

      {/* Inputs + Preview Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Form Controls */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-5 no-print">
          <div>
            <h2 className="text-base font-semibold text-navy-900">
              {quoteType === 'life' ? 'Life Cover Details' : 'Health Cover Details'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Enter customer info to generate instant illustrative quotes
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <label className="block sm:col-span-2">
              <span className="text-xs font-medium text-slate-700">Customer Name</span>
              <input
                type="text"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="e.g., Rahul Kumar"
                className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-700">WhatsApp / Mobile</span>
              <input
                type="tel"
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                placeholder="+91 98XXXXXXXX"
                className="mt-1 w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-700">Email (optional)</span>
              <input
                type="email"
                value={customerEmail}
                onChange={(e) => setCustomerEmail(e.target.value)}
                placeholder="client@example.com"
                className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-700">Age (Years)</span>
              <input
                type="number"
                min={18}
                max={75}
                value={age}
                onChange={(e) => setAge(e.target.value)}
                className="mt-1 w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-700">City</span>
              <input
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15"
              />
            </label>
          </div>

          <div className="pt-3 border-t border-slate-100 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <label className="block">
                <span className="text-xs font-medium text-slate-700">
                  {quoteType === 'life' ? 'Sum Assured' : 'Sum Insured'}
                </span>
                <select
                  value={quoteType === 'life' ? lifeCover : healthCover}
                  onChange={(e) =>
                    quoteType === 'life'
                      ? setLifeCover(Number(e.target.value))
                      : setHealthCover(Number(e.target.value))
                  }
                  className="mt-1 w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15"
                >
                  {(quoteType === 'life' ? LIFE_COVER_OPTIONS : HEALTH_COVER_OPTIONS).map((amt) => (
                    <option key={amt} value={amt}>
                      {formatLakhsOrCrore(amt, currency)}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="text-xs font-medium text-slate-700">Payment Mode</span>
                <select
                  value={billingCycle}
                  onChange={(e) => setBillingCycle(e.target.value as BillingCycle)}
                  className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15"
                >
                  {(['Annual', 'Half-Yearly', 'Quarterly', 'Monthly'] as BillingCycle[]).map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {quoteType === 'life' ? (
              <div className="space-y-3.5">
                <div className="grid grid-cols-2 gap-3.5">
                  <label className="block">
                    <span className="text-xs font-medium text-slate-700">Policy Term (Years)</span>
                    <input
                      type="number"
                      min={10}
                      max={40}
                      value={policyTerm}
                      onChange={(e) => setPolicyTerm(e.target.value)}
                      className="mt-1 w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15"
                    />
                  </label>
                  <label className="block">
                    <span className="text-xs font-medium text-slate-700">Tobacco / Smoker</span>
                    <select
                      value={smoker ? 'yes' : 'no'}
                      onChange={(e) => setSmoker(e.target.value === 'yes')}
                      className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15"
                    >
                      <option value="no">Non-Smoker</option>
                      <option value="yes">Smoker</option>
                    </select>
                  </label>
                </div>

                <div>
                  <span className="text-xs font-medium text-slate-700 block mb-2">
                    Optional Life Riders
                  </span>
                  <div className="space-y-2 text-xs text-slate-700">
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={lifeRiders.criticalIllness}
                        onChange={(e) =>
                          setLifeRiders({ ...lifeRiders, criticalIllness: e.target.checked })
                        }
                        className="rounded border-slate-300 text-navy-900"
                      />
                      Critical Illness Rider
                    </label>
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={lifeRiders.accidentalDeath}
                        onChange={(e) =>
                          setLifeRiders({ ...lifeRiders, accidentalDeath: e.target.checked })
                        }
                        className="rounded border-slate-300 text-navy-900"
                      />
                      Accidental Death Benefit Rider
                    </label>
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={lifeRiders.waiverOfPremium}
                        onChange={(e) =>
                          setLifeRiders({ ...lifeRiders, waiverOfPremium: e.target.checked })
                        }
                        className="rounded border-slate-300 text-navy-900"
                      />
                      Waiver of Premium Rider
                    </label>
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-3.5">
                <div className="grid grid-cols-3 gap-3">
                  <label className="block">
                    <span className="text-xs font-medium text-slate-700">Adults</span>
                    <input
                      type="number"
                      min={1}
                      max={4}
                      value={adults}
                      onChange={(e) => setAdults(e.target.value)}
                      className="mt-1 w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15"
                    />
                  </label>
                  <label className="block">
                    <span className="text-xs font-medium text-slate-700">Kids</span>
                    <input
                      type="number"
                      min={0}
                      max={4}
                      value={children}
                      onChange={(e) => setChildren(e.target.value)}
                      className="mt-1 w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15"
                    />
                  </label>
                  <label className="block">
                    <span className="text-xs font-medium text-slate-700">PED?</span>
                    <select
                      value={preExisting ? 'yes' : 'no'}
                      onChange={(e) => setPreExisting(e.target.value === 'yes')}
                      className="mt-1 w-full px-2 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15"
                    >
                      <option value="no">No</option>
                      <option value="yes">Yes</option>
                    </select>
                  </label>
                </div>

                <div>
                  <span className="text-xs font-medium text-slate-700 block mb-2">
                    Optional Health Add-Ons
                  </span>
                  <div className="space-y-2 text-xs text-slate-700">
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={healthAddons.roomRentWaiver}
                        onChange={(e) =>
                          setHealthAddons({ ...healthAddons, roomRentWaiver: e.target.checked })
                        }
                        className="rounded border-slate-300 text-navy-900"
                      />
                      Room Rent Waiver (Single Private / Any Room)
                    </label>
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={healthAddons.superTopUp}
                        onChange={(e) =>
                          setHealthAddons({ ...healthAddons, superTopUp: e.target.checked })
                        }
                        className="rounded border-slate-300 text-navy-900"
                      />
                      Super Top-Up Shield
                    </label>
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={healthAddons.maternity}
                        onChange={(e) =>
                          setHealthAddons({ ...healthAddons, maternity: e.target.checked })
                        }
                        className="rounded border-slate-300 text-navy-900"
                      />
                      Maternity & Newborn Cover
                    </label>
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Printable Quote Proposal Sheet */}
        <section className="lg:col-span-7 space-y-4">
          <div
            id="printable-quote"
            className="bg-white border border-slate-200 rounded-xl p-6 space-y-5"
          >
            {/* Header */}
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
              <div className="flex items-center gap-3">
                <BrandMark className="w-10 h-10 shrink-0" />
                <div>
                  <h3 className="font-serif text-lg font-bold text-navy-900 leading-none">
                    {BRAND_DEFAULTS.companyName}
                  </h3>
                  <p className="text-xs text-gold-600 mt-1">
                    {quoteType === 'life'
                      ? 'Indicative Life Insurance Proposal (ICICI Prudential)'
                      : 'Indicative Health Insurance Proposal'}
                  </p>
                </div>
              </div>
              <div className="text-right text-xs">
                <p className="text-slate-500">Prepared For</p>
                <p className="font-semibold text-navy-900">
                  {customerName.trim() || 'Valued Client'}
                </p>
                <p className="text-slate-500 font-mono">
                  {city.trim() || 'Patna, Bihar'} · Age {parsedAge} yrs
                </p>
              </div>
            </div>

            {/* 3 Tier Options */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {plans.map((plan) => {
                const selected = plan.id === selectedTier;
                return (
                  <button
                    key={plan.id}
                    type="button"
                    onClick={() => setSelectedTier(plan.id)}
                    className={`text-left rounded-xl p-4 border transition-colors flex flex-col justify-between ${
                      selected
                        ? 'border-navy-900 bg-navy-900 text-white'
                        : 'border-slate-200 bg-slate-50/70 hover:border-gold-400 text-slate-900'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <p className={`text-xs font-semibold ${selected ? 'text-gold-300' : 'text-gold-600'}`}>
                          {plan.recommended ? 'Recommended' : plan.id === 'essential' ? 'Essential' : 'Premier'}
                        </p>
                        {selected && <Check className="w-3.5 h-3.5 text-gold-300 shrink-0" />}
                      </div>
                      <h4 className="mt-1 text-sm font-bold leading-snug">{plan.name}</h4>
                      <p className={`mt-0.5 text-[11px] ${selected ? 'text-slate-300' : 'text-slate-500'}`}>
                        {plan.subtitle}
                      </p>

                      <div className="mt-3 pt-3 border-t border-current/15">
                        <p className="text-xl font-bold font-mono tabular-nums">
                          {formatCurrency(plan.cyclePremium, currency)}
                        </p>
                        <p className={`text-[11px] ${selected ? 'text-slate-300' : 'text-slate-500'}`}>
                          {cycleMeta.label} ({formatCurrency(plan.annualPremium, currency)}/yr)
                        </p>
                      </div>
                    </div>

                    <ul className={`mt-3 space-y-1.5 text-[11px] leading-snug ${selected ? 'text-slate-200' : 'text-slate-600'}`}>
                      {plan.highlights.map((h) => (
                        <li key={h} className="flex items-start gap-1.5">
                          <span className={`mt-1 w-1 h-1 rounded-full shrink-0 ${selected ? 'bg-gold-300' : 'bg-navy-900'}`} />
                          <span>{h}</span>
                        </li>
                      ))}
                    </ul>
                  </button>
                );
              })}
            </div>

            {/* Advisor Footer on Quote */}
            <div className="rounded-lg bg-slate-50 border border-slate-200 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
              <div>
                <p className="font-semibold text-navy-900">
                  {ICICI_ADVISOR.fullName} ·{' '}
                  {quoteType === 'life'
                    ? `ICICI Pru Code: ${ICICI_ADVISOR.advisorCode}`
                    : `Advisor Code: ${PRINCIPAL_ADVISOR.advisorCode}`}
                </p>
                <p className="text-slate-600 text-[11px] mt-0.5">
                  {quoteType === 'life' ? ICICI_ADVISOR.branchShort : PRINCIPAL_ADVISOR.branch} ·{' '}
                  {quoteType === 'life' ? ICICI_ADVISOR.partnerEmail : PRINCIPAL_ADVISOR.email}
                </p>
              </div>
              <p className="font-mono font-semibold text-navy-900 shrink-0">
                {ICICI_ADVISOR.mobile}
              </p>
            </div>

            <p className="text-[11px] text-slate-500 leading-relaxed">
              Disclaimer: These are indicative estimates calculated for customer discussion only.
              Final premium depends on official insurer brochure tariffs, medical underwriting, age proof,
              applicable GST, and policy riders selected at proposal submission.
            </p>
          </div>

          {/* Action Toolbar */}
          <div className="flex flex-wrap items-center gap-2 no-print">
            {customerWaUrl && (
              <a
                href={customerWaUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 transition-colors"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                Send to Customer WhatsApp
              </a>
            )}
            <a
              href={selfWaUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 transition-colors"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              Send Copy to My WhatsApp
            </a>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-navy-900 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
            >
              <Printer className="w-3.5 h-3.5" />
              Print / PDF
            </button>
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-navy-900 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copied' : 'Copy Text'}
            </button>
            <button
              type="button"
              onClick={handleSaveQuote}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-navy-900 bg-gold-50 border border-gold-300 rounded-lg hover:bg-gold-100"
            >
              <Save className="w-3.5 h-3.5 text-gold-600" />
              Save Quote
            </button>
            <button
              type="button"
              disabled={savingCustomer}
              onClick={() => void handleConvertToCustomer()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-navy-900 rounded-lg hover:bg-navy-800 disabled:opacity-60"
            >
              <UserPlus className="w-3.5 h-3.5 text-gold-300" />
              {savingCustomer ? 'Saving...' : 'Save as Customer'}
            </button>
          </div>
        </section>
      </div>

      {/* Saved Quotes History (localStorage) */}
      {savedQuotes.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden no-print">
          <div className="px-6 py-4 border-b border-slate-200">
            <h2 className="text-base font-semibold text-navy-900">
              Saved Quotes ({savedQuotes.length})
            </h2>
            <p className="text-xs text-slate-500">
              Stored on this device for quick WhatsApp re-sharing
            </p>
          </div>
          <div className="divide-y divide-slate-100">
            {savedQuotes.map((q) => (
              <div
                key={q.id}
                className="px-6 py-3.5 flex flex-wrap items-center justify-between gap-3 hover:bg-slate-50"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-navy-900 truncate">
                    {q.customerName} · {q.selectedPlanName}
                  </p>
                  <p className="text-xs text-slate-500">
                    {q.quoteType === 'life' ? 'Life' : 'Health'} ·{' '}
                    {formatLakhsOrCrore(q.coverage, currency)} ·{' '}
                    <span className="font-mono">{formatCurrency(q.cyclePremium, currency)}</span>{' '}
                    ({q.billingCycle}) · {q.createdAt}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <a
                    href={buildWhatsAppUrl(q.customerPhone || whatsappNumber, q.summaryText)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium hover:bg-emerald-100"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    WhatsApp
                  </a>
                  <button
                    type="button"
                    onClick={() => handleDeleteSaved(q.id)}
                    aria-label="Delete saved quote"
                    className="p-1.5 rounded-md text-slate-400 hover:text-red-700 hover:bg-red-50"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
