import {
  LayoutDashboard,
  Shield,
  Users,
  UserCheck,
  CreditCard,
  BarChart3,
  Bell,
  Settings,
  LogOut,
  X,
  Award,
  Calculator,
} from 'lucide-react';
import { BrandMark } from './BrandMark';
import { getInitials } from '../lib/formatters';
import type { NavSection, UserProfile } from '../types/insurance';

interface SidebarProps {
  activeSection: NavSection;
  onSelect: (section: NavSection) => void;
  unreadNotifications: number;
  profile: UserProfile | null;
  isAdmin: boolean;
  companyName: string;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onLogout: () => void;
}

const NAV_ITEMS: { id: NavSection; label: string; icon: typeof LayoutDashboard }[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'advisor', label: 'Advisor Profiles', icon: Award },
  { id: 'quotes', label: 'Health & Life Quotes', icon: Calculator },
  { id: 'policies', label: 'Policies', icon: Shield },
  { id: 'customers', label: 'Customers', icon: Users },
  { id: 'agents', label: 'Agents', icon: UserCheck },
  { id: 'payments', label: 'Payments & Receipts', icon: CreditCard },
  { id: 'reports', label: 'Reports & Analytics', icon: BarChart3 },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'settings', label: 'Admin & Settings', icon: Settings },
];

export function Sidebar({
  activeSection,
  onSelect,
  unreadNotifications,
  profile,
  isAdmin,
  companyName,
  mobileOpen,
  onCloseMobile,
  onLogout,
}: SidebarProps) {
  const handleNav = (id: NavSection) => {
    onSelect(id);
    onCloseMobile();
  };

  const sidebarContent = (
    <div className="flex flex-col h-full bg-navy-900 text-slate-200 select-none">
      {/* Brand Lockup */}
      <div className="flex items-center justify-between px-5 py-5 border-b border-white/10">
        <div className="flex items-center gap-3 min-w-0">
          <BrandMark className="w-9 h-9 shrink-0" inverted />
          <div className="min-w-0">
            <span className="block font-serif text-base font-bold tracking-wide text-white truncate leading-none">
              {companyName}
            </span>
            <span className="block text-[11px] text-gold-300 mt-1 truncate">
              Insurance Suite
            </span>
          </div>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation menu"
          className="lg:hidden p-1.5 rounded-md text-slate-300 hover:text-white hover:bg-white/10"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Navigation Links */}
      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1" aria-label="Primary navigation">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNav(item.id)}
              className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'bg-navy-800 text-gold-300'
                  : 'text-slate-300 hover:bg-white/5 hover:text-white'
              }`}
            >
              <span className="flex items-center gap-3 min-w-0">
                <Icon
                  className={`w-[18px] h-[18px] shrink-0 ${
                    active ? 'text-gold-400' : 'text-slate-400'
                  }`}
                />
                <span className="truncate">{item.label}</span>
              </span>
              {item.id === 'notifications' && unreadNotifications > 0 && (
                <span className="text-xs font-mono tabular-nums text-gold-300 shrink-0">
                  {unreadNotifications}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Account Footer */}
      <div className="p-4 border-t border-white/10">
        <div className="flex items-center gap-3 mb-3">
          {profile?.photoURL ? (
            <img
              src={profile.photoURL}
              alt={profile.displayName}
              referrerPolicy="no-referrer"
              className="w-9 h-9 rounded-full object-cover border border-gold-400/50 shrink-0"
            />
          ) : (
            <div className="w-9 h-9 rounded-full bg-navy-800 border border-gold-400/50 text-gold-300 text-xs font-semibold flex items-center justify-center shrink-0">
              {getInitials(profile?.displayName || 'PL')}
            </div>
          )}
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-white truncate">
              {profile?.displayName || 'Staff Member'}
            </p>
            <p className="text-xs text-slate-400 truncate">
              {isAdmin ? 'Administrator' : 'Insurance Agent'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onLogout}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-slate-300 bg-white/5 hover:bg-white/10 hover:text-white transition-colors"
        >
          <LogOut className="w-3.5 h-3.5" />
          Sign Out
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop fixed rail */}
      <aside className="hidden lg:block lg:w-64 lg:shrink-0 lg:sticky lg:top-0 lg:h-screen no-print">
        {sidebarContent}
      </aside>

      {/* Mobile slide-over drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden no-print">
          <div
            className="absolute inset-0 bg-navy-950/60 backdrop-blur-[2px]"
            onClick={onCloseMobile}
          />
          <aside className="relative w-72 max-w-[85vw] h-full shadow-2xl">{sidebarContent}</aside>
        </div>
      )}
    </>
  );
}
