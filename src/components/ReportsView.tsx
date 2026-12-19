import { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  LineChart,
  Line,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
} from 'recharts';
import {
  CATEGORY_COLORS,
  CATEGORY_SHORT_LABELS,
  INSURANCE_CATEGORIES,
} from '../lib/constants';
import {
  downloadCSV,
  formatCompactCurrency,
  formatCurrency,
  todayISO,
} from '../lib/formatters';
import type { Agent, Customer, Payment, Policy } from '../types/insurance';

interface ReportsViewProps {
  customers: Customer[];
  policies: Policy[];
  agents: Agent[];
  payments: Payment[];
  currency: 'INR' | 'USD';
  onNotify: (type: 'success' | 'error' | 'info', msg: string) => void;
}

export function ReportsView({
  customers,
  policies,
  agents,
  payments,
  currency,
  onNotify,
}: ReportsViewProps) {
  const currentYear = new Date().getFullYear();
  const [selectedYear, setSelectedYear] = useState<number>(currentYear);

  const availableYears = useMemo(() => {
    const years = new Set<number>([currentYear, currentYear - 1]);
    for (const p of policies) {
      const y = Number(p.startDate.slice(0, 4));
      if (Number.isFinite(y) && y > 2000) years.add(y);
    }
    for (const pay of payments) {
      const y = Number((pay.paidDate || pay.dueDate).slice(0, 4));
      if (Number.isFinite(y) && y > 2000) years.add(y);
    }
    return Array.from(years).sort((a, b) => b - a);
  }, [policies, payments, currentYear]);

  const monthlyData = useMemo(() => {
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return months.map((label, idx) => {
      const prefix = `${selectedYear}-${String(idx + 1).padStart(2, '0')}`;
      const collected = payments
        .filter((p) => p.status === 'Paid' && (p.paidDate || p.dueDate).startsWith(prefix))
        .reduce((s, p) => s + p.amount, 0);
      const pending = payments
        .filter((p) => p.status !== 'Paid' && p.dueDate.startsWith(prefix))
        .reduce((s, p) => s + p.amount, 0);
      const newCustomers = customers.filter((c) => c.joinedDate.startsWith(prefix)).length;
      const newPolicies = policies.filter((p) => p.startDate.startsWith(prefix)).length;
      const salesPremium = policies
        .filter((p) => p.startDate.startsWith(prefix))
        .reduce((s, p) => s + p.premiumAmount, 0);

      return { label, collected, pending, newCustomers, newPolicies, salesPremium };
    });
  }, [payments, customers, policies, selectedYear]);

  const cumulativeGrowth = useMemo(() => {
    let custTotal = customers.filter((c) => c.joinedDate < `${selectedYear}-01-01`).length;
    let polTotal = policies.filter((p) => p.startDate < `${selectedYear}-01-01`).length;
    return monthlyData.map((m) => {
      custTotal += m.newCustomers;
      polTotal += m.newPolicies;
      return {
        label: m.label,
        customers: custTotal,
        policies: polTotal,
      };
    });
  }, [monthlyData, customers, policies, selectedYear]);

  const categoryReport = useMemo(() => {
    return INSURANCE_CATEGORIES.map((category) => {
      const catPolicies = policies.filter((p) => p.category === category);
      return {
        category,
        name: CATEGORY_SHORT_LABELS[category],
        count: catPolicies.length,
        premium: catPolicies.reduce((s, p) => s + p.premiumAmount, 0),
        sumAssured: catPolicies.reduce((s, p) => s + p.sumAssured, 0),
        color: CATEGORY_COLORS[category],
      };
    }).sort((a, b) => b.premium - a.premium);
  }, [policies]);

  const agentPerformance = useMemo(() => {
    return agents
      .map((a) => {
        const sold = policies.filter((p) => p.agentId === a.id);
        const premium = sold.reduce((s, p) => s + p.premiumAmount, 0);
        const collected = payments
          .filter((p) => p.agentId === a.id && p.status === 'Paid')
          .reduce((s, p) => s + p.amount, 0);
        return {
          name: a.fullName,
          policiesSold: sold.length,
          premium,
          commission: (collected * a.commissionRate) / 100,
        };
      })
      .sort((a, b) => b.premium - a.premium);
  }, [agents, policies, payments]);

  const yearlyTotals = useMemo(() => {
    return {
      collected: monthlyData.reduce((s, m) => s + m.collected, 0),
      pending: monthlyData.reduce((s, m) => s + m.pending, 0),
      sales: monthlyData.reduce((s, m) => s + m.salesPremium, 0),
      newCustomers: monthlyData.reduce((s, m) => s + m.newCustomers, 0),
    };
  }, [monthlyData]);

  const handleExportReport = () => {
    downloadCSV(
      `prince-life-annual-report-${selectedYear}-${todayISO()}.csv`,
      ['Month', 'Sales Premium', 'Collected Revenue', 'Pending Dues', 'New Customers', 'New Policies'],
      monthlyData.map((m) => [m.label, m.salesPremium, m.collected, m.pending, m.newCustomers, m.newPolicies]),
    );
    onNotify('success', `Exported ${selectedYear} annual report to CSV.`);
  };

  return (
    <div className="space-y-6 animate-panel-in">
      {/* Report Header & Year Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <label htmlFor="report-year" className="text-xs font-medium text-slate-600">
            Reporting Year
          </label>
          <select
            id="report-year"
            value={selectedYear}
            onChange={(e) => setSelectedYear(Number(e.target.value))}
            className="px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15"
          >
            {availableYears.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={handleExportReport}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-white bg-navy-900 rounded-lg hover:bg-navy-800 whitespace-nowrap"
        >
          <Download className="w-4 h-4" />
          Export {selectedYear} CSV
        </button>
      </div>

      {/* Yearly Revenue Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs text-slate-500">{selectedYear} Sales Premium</p>
          <p className="mt-1.5 text-xl font-bold font-mono tabular-nums text-navy-900">
            {formatCompactCurrency(yearlyTotals.sales, currency)}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs text-slate-500">Collected Revenue</p>
          <p className="mt-1.5 text-xl font-bold font-mono tabular-nums text-emerald-700">
            {formatCompactCurrency(yearlyTotals.collected, currency)}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs text-slate-500">Pending Dues</p>
          <p className="mt-1.5 text-xl font-bold font-mono tabular-nums text-amber-700">
            {formatCompactCurrency(yearlyTotals.pending, currency)}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs text-slate-500">New Customers</p>
          <p className="mt-1.5 text-xl font-bold font-mono tabular-nums text-gold-600">
            {yearlyTotals.newCustomers}
          </p>
        </div>
      </div>

      {/* Monthly Sales & Revenue Chart */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <section className="bg-white border border-slate-200 rounded-xl p-6">
          <h2 className="text-base font-semibold text-navy-900">Monthly Sales & Revenue Report</h2>
          <p className="text-xs text-slate-500 mt-0.5 mb-5">
            Policy sales volume versus collected payments in {selectedYear}
          </p>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={monthlyData} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                <YAxis
                  tick={{ fontSize: 11, fill: '#64748B' }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v) => formatCompactCurrency(Number(v), currency)}
                  width={68}
                />
                <Tooltip
                  formatter={(v) => formatCurrency(Number(v), currency)}
                  contentStyle={{ borderColor: '#E2E8F0', borderRadius: '8px', fontSize: '12px' }}
                />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar dataKey="salesPremium" name="Policy Sales" fill="#0B1F3A" radius={[4, 4, 0, 0]} />
                <Bar dataKey="collected" name="Collected" fill="#C89B2B" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* Customer & Policy Growth Chart */}
        <section className="bg-white border border-slate-200 rounded-xl p-6">
          <h2 className="text-base font-semibold text-navy-900">Customer & Policy Growth</h2>
          <p className="text-xs text-slate-500 mt-0.5 mb-5">
            Cumulative portfolio expansion across {selectedYear}
          </p>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={cumulativeGrowth} margin={{ top: 4, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} width={36} />
                <Tooltip contentStyle={{ borderColor: '#E2E8F0', borderRadius: '8px', fontSize: '12px' }} />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Line type="monotone" dataKey="customers" name="Customers" stroke="#0B1F3A" strokeWidth={2.5} dot={{ r: 3 }} />
                <Line type="monotone" dataKey="policies" name="Policies" stroke="#C89B2B" strokeWidth={2.5} dot={{ r: 3 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      {/* Category Distribution & Agent Performance */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <section className="bg-white border border-slate-200 rounded-xl p-6">
          <h2 className="text-base font-semibold text-navy-900">Insurance Category Report</h2>
          <p className="text-xs text-slate-500 mt-0.5 mb-5">
            Share of total premium volume across all 8 product lines
          </p>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={categoryReport.filter((c) => c.premium > 0)}
                  dataKey="premium"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={58}
                  outerRadius={92}
                  paddingAngle={2}
                >
                  {categoryReport
                    .filter((c) => c.premium > 0)
                    .map((entry) => (
                      <Cell key={entry.category} fill={entry.color} />
                    ))}
                </Pie>
                <Tooltip
                  formatter={(v) => formatCurrency(Number(v), currency)}
                  contentStyle={{ borderColor: '#E2E8F0', borderRadius: '8px', fontSize: '12px' }}
                />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-4 divide-y divide-slate-100 border-t border-slate-100 text-xs">
            {categoryReport.map((row) => (
              <div key={row.category} className="py-2 flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-slate-700 truncate">
                  <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: row.color }} />
                  {row.category}
                </span>
                <span className="font-mono tabular-nums text-slate-900 shrink-0">
                  {row.count} · {formatCompactCurrency(row.premium, currency)}
                </span>
              </div>
            ))}
          </div>
        </section>

        <section className="bg-white border border-slate-200 rounded-xl p-6">
          <h2 className="text-base font-semibold text-navy-900">Agent Performance Chart</h2>
          <p className="text-xs text-slate-500 mt-0.5 mb-5">
            Premium generated versus earned commission per advisor
          </p>
          {agentPerformance.length === 0 ? (
            <div className="h-64 flex items-center justify-center text-xs text-slate-500">
              No agent performance data available yet.
            </div>
          ) : (
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={agentPerformance} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#334155' }} axisLine={false} tickLine={false} />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#64748B' }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v) => formatCompactCurrency(Number(v), currency)}
                    width={68}
                  />
                  <Tooltip
                    formatter={(v) => formatCurrency(Number(v), currency)}
                    contentStyle={{ borderColor: '#E2E8F0', borderRadius: '8px', fontSize: '12px' }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Bar dataKey="premium" name="Premium Sold" fill="#0B1F3A" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="commission" name="Commission Earned" fill="#C89B2B" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
