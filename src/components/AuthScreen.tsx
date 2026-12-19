import { useState, type FormEvent } from 'react';
import {
  Lock,
  ShieldCheck,
  FileText,
  Users,
  BarChart3,
  Smartphone,
  MessageCircle,
  ArrowLeft,
} from 'lucide-react';
import { BrandMark } from './BrandMark';
import { BRAND_DEFAULTS, GENERATED_ASSETS, PRINCIPAL_ADVISOR } from '../lib/constants';
import { buildCustomerSupportMessage, buildWhatsAppUrl } from '../lib/whatsapp';
import { useAuth } from '../contexts/AuthContext';

export function AuthScreen() {
  const {
    loginWithGoogle,
    sendPhoneOtp,
    verifyPhoneOtp,
    resetPhoneFlow,
    otpSent,
    pendingPhone,
    authLoading,
    authError,
  } = useAuth();

  const [mode, setMode] = useState<'phone' | 'google'>('phone');
  const [phoneInput, setPhoneInput] = useState('');
  const [fullName, setFullName] = useState('');
  const [otpInput, setOtpInput] = useState('');

  const handleSendOtp = async (e: FormEvent) => {
    e.preventDefault();
    await sendPhoneOtp(phoneInput, 'prince-recaptcha-container');
  };

  const handleVerifyOtp = async (e: FormEvent) => {
    e.preventDefault();
    await verifyPhoneOtp(otpInput, fullName);
  };

  const whatsappSupportUrl = buildWhatsAppUrl(
    BRAND_DEFAULTS.supportPhone,
    buildCustomerSupportMessage(),
  );

  return (
    <div className="min-h-screen bg-white flex flex-col lg:flex-row">
      {/* Left Architectural Showcase */}
      <div className="relative lg:w-1/2 min-h-[320px] lg:min-h-screen overflow-hidden bg-navy-950">
        <img
          src={GENERATED_ASSETS.loginHero}
          alt="Modern glass and brass financial headquarters tower representing Prince Life Insurance"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-navy-950 via-navy-950/75 to-navy-950/40" />

        <div className="relative z-10 h-full flex flex-col justify-between p-8 lg:p-14 text-white">
          <div className="flex items-center gap-3">
            <BrandMark className="w-10 h-10 shrink-0" inverted />
            <div>
              <span className="block font-serif text-xl font-bold tracking-wide text-white leading-none">
                {BRAND_DEFAULTS.companyName}
              </span>
              <span className="block text-xs text-gold-300 mt-1">
                Insurance Management System
              </span>
            </div>
          </div>

          <div className="max-w-lg my-8 lg:my-0">
            <h1 className="font-serif text-3xl sm:text-4xl lg:text-5xl font-bold leading-tight text-white [text-wrap:balance]">
              {BRAND_DEFAULTS.tagline}
            </h1>
            <p className="mt-4 text-sm sm:text-base text-slate-200 leading-relaxed">
              Manage all eight insurance product lines, policyholder records, advisor commissions,
              premium receipts, and WhatsApp alerts from one secure platform.
            </p>

            <div className="mt-8 grid grid-cols-2 gap-4 pt-6 border-t border-white/15 text-xs text-slate-200">
              <div className="flex items-center gap-2.5">
                <FileText className="w-4 h-4 text-gold-300 shrink-0" />
                <span>8 Policy Product Lines</span>
              </div>
              <div className="flex items-center gap-2.5">
                <Users className="w-4 h-4 text-gold-300 shrink-0" />
                <span>Customer & Agent Hub</span>
              </div>
              <div className="flex items-center gap-2.5">
                <ShieldCheck className="w-4 h-4 text-gold-300 shrink-0" />
                <span>Mobile OTP & Google Login</span>
              </div>
              <div className="flex items-center gap-2.5">
                <BarChart3 className="w-4 h-4 text-gold-300 shrink-0" />
                <span>Live Revenue Analytics</span>
              </div>
            </div>
          </div>

          <p className="text-xs text-slate-400">
            © {new Date().getFullYear()} {BRAND_DEFAULTS.companyName} · {PRINCIPAL_ADVISOR.fullName} ({PRINCIPAL_ADVISOR.advisorCode})
          </p>
        </div>
      </div>

      {/* Right Sign-In Form Panel */}
      <div className="flex-1 flex items-center justify-center p-6 sm:p-12 bg-white">
        <div className="w-full max-w-md animate-panel-in">
          <div className="mb-6">
            <div className="inline-flex items-center gap-2 text-xs font-medium text-gold-600 mb-3">
              <Lock className="w-3.5 h-3.5" />
              <span>Secure Sign-In Portal</span>
            </div>
            <h2 className="text-2xl sm:text-3xl font-bold text-navy-900 tracking-tight">
              Sign in to Prince Life
            </h2>
            <p className="text-sm text-slate-600 mt-2 leading-relaxed">
              Login with your mobile number (OTP) or verified Google account.
            </p>
          </div>

          {/* Auth Mode Switch */}
          <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg mb-6">
            <button
              type="button"
              onClick={() => {
                setMode('phone');
                resetPhoneFlow();
              }}
              className={`py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                mode === 'phone'
                  ? 'bg-white text-navy-900 shadow-sm'
                  : 'text-slate-600 hover:text-navy-900'
              }`}
            >
              Mobile Number OTP
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('google');
                resetPhoneFlow();
              }}
              className={`py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                mode === 'google'
                  ? 'bg-white text-navy-900 shadow-sm'
                  : 'text-slate-600 hover:text-navy-900'
              }`}
            >
              Google Account
            </button>
          </div>

          {authError && (
            <div className="mb-5 px-4 py-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-700 leading-relaxed">
              {authError}
            </div>
          )}

          {mode === 'phone' ? (
            otpSent ? (
              <form onSubmit={(e) => void handleVerifyOtp(e)} className="space-y-4">
                <div className="px-4 py-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700 flex items-center justify-between gap-2">
                  <span>
                    OTP sent to <strong className="font-mono text-navy-900">{pendingPhone}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      resetPhoneFlow();
                      setOtpInput('');
                    }}
                    className="inline-flex items-center gap-1 text-navy-900 font-medium hover:text-gold-600 whitespace-nowrap"
                  >
                    <ArrowLeft className="w-3 h-3" /> Change
                  </button>
                </div>

                <label className="block">
                  <span className="text-xs font-medium text-slate-700">6-Digit OTP *</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    required
                    value={otpInput}
                    onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="Enter OTP code"
                    className="mt-1 w-full px-4 py-3 text-base tracking-[0.3em] font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15 focus:border-navy-900"
                  />
                </label>

                <button
                  type="submit"
                  disabled={authLoading}
                  className="w-full flex items-center justify-center gap-2 px-5 py-3.5 rounded-lg bg-navy-900 text-white text-sm font-medium hover:bg-navy-800 disabled:opacity-60 transition-colors"
                >
                  {authLoading ? 'Verifying OTP...' : 'Verify OTP & Sign In'}
                </button>
              </form>
            ) : (
              <form onSubmit={(e) => void handleSendOtp(e)} className="space-y-4">
                <label className="block">
                  <span className="text-xs font-medium text-slate-700">Your Name</span>
                  <input
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Enter your full name"
                    className="mt-1 w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15 focus:border-navy-900"
                  />
                </label>

                <label className="block">
                  <span className="text-xs font-medium text-slate-700">Mobile Number *</span>
                  <div className="mt-1 flex items-center border border-slate-300 rounded-lg overflow-hidden focus-within:ring-2 focus-within:ring-navy-900/15 focus-within:border-navy-900">
                    <span className="px-3 py-2.5 bg-slate-50 border-r border-slate-200 text-sm font-mono text-slate-700 shrink-0">
                      +91
                    </span>
                    <input
                      type="tel"
                      inputMode="tel"
                      required
                      value={phoneInput}
                      onChange={(e) => setPhoneInput(e.target.value)}
                      placeholder="7979871606"
                      className="w-full px-3.5 py-2.5 text-sm font-mono focus:outline-none"
                    />
                  </div>
                </label>

                <button
                  type="submit"
                  disabled={authLoading}
                  className="w-full flex items-center justify-center gap-2.5 px-5 py-3.5 rounded-lg bg-navy-900 text-white text-sm font-medium hover:bg-navy-800 disabled:opacity-60 transition-colors"
                >
                  <Smartphone className="w-4 h-4 text-gold-300" />
                  <span>{authLoading ? 'Sending OTP...' : 'Send OTP on Mobile'}</span>
                </button>
              </form>
            )
          ) : (
            <button
              type="button"
              onClick={() => void loginWithGoogle()}
              disabled={authLoading}
              className="w-full flex items-center justify-center gap-3 px-5 py-3.5 rounded-lg bg-navy-900 text-white text-sm font-medium hover:bg-navy-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-500 focus-visible:ring-offset-2 disabled:opacity-60 transition-colors"
            >
              <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#FFFFFF"
                  d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27 3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10 5.35 0 9.25-3.67 9.25-9.09 0-1.15-.15-1.81-.15-1.81Z"
                />
              </svg>
              <span>{authLoading ? 'Signing in...' : 'Continue with Google'}</span>
            </button>
          )}

          {/* Invisible reCAPTCHA container for Firebase Phone Auth */}
          <div id="prince-recaptcha-container" />

          {/* Direct WhatsApp Link */}
          <div className="mt-6 pt-6 border-t border-slate-200 space-y-3">
            <a
              href={whatsappSupportUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border border-emerald-300 bg-emerald-50 text-emerald-800 text-xs font-medium hover:bg-emerald-100 transition-colors"
            >
              <MessageCircle className="w-4 h-4" />
              Message Prince Kumar on WhatsApp ({BRAND_DEFAULTS.supportPhone})
            </a>

            <div className="flex items-start gap-2.5 text-xs text-slate-500 pt-1">
              <ShieldCheck className="w-4 h-4 text-navy-900 shrink-0 mt-0.5" />
              <p>
                Admin login uses Google ({BRAND_DEFAULTS.supportEmail}). Customer mobile OTP uses
                Firebase Phone Auth once enabled in Firebase Console.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
