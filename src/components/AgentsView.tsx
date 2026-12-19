import { useMemo, useState, type FormEvent } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import { Plus, Mail, Phone, Pencil, Trash2, X } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  AGENT_STATUSES,
  CATEGORY_SHORT_LABELS,
  sanitizeString,
  stripUndefined,
  VALIDATION_BOUNDS,
} from '../lib/constants';
import {
  formatCompactCurrency,
  formatCurrency,
  formatDate,
  generateCode,
  getInitials,
  policyStatusTextClass,
  todayISO,
} from '../lib/formatters';
import { Modal } from './Modal';
import { ConfirmDialog } from './ConfirmDialog';
import { EmptyState } from './EmptyState';
import type { Agent, AgentStatus, Payment, Policy } from '../types/insurance';

interface AgentsViewProps {
  agents: Agent[];
  policies: Policy[];
  payments: Payment[];
  uid: string;
  isAdmin: boolean;
  currency: 'INR' | 'USD';
  onNotify: (type: 'success' | 'error' | 'info', msg: string) => void;
}

interface AgentFormState {
  agentCode: string;
  fullName: string;
  email: string;
  phone: string;
  specialization: string;
  commissionRate: string;
  targetAmount: string;
  branch: string;
  status: AgentStatus;
  joinedDate: string;
  linkedUid: string;
}

function blankAgentForm(): AgentFormState {
  return {
    agentCode: generateCode('PL-AG'),
    fullName: '',
    email: '',
    phone: '',
    specialization: 'Life & Health Insurance',
    commissionRate: '10',
    targetAmount: '250000',
    branch: 'Mumbai HQ',
    status: 'Active',
    joinedDate: todayISO(),
    linkedUid: '',
  };
}

export function AgentsView({
  agents,
  policies,
  payments,
  uid,
  isAdmin,
  currency,
  onNotify,
}: AgentsViewProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Agent | null>(null);
  const [form, setForm] = useState<AgentFormState>(blankAgentForm());
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Agent | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [selectedAgent, setSelectedAgent] = useState<Agent | null>(null);

  const metricsByAgent = useMemo(() => {
    const map: Record<
      string,
      { policiesSold: number; premiumVolume: number; collectedVolume: number; commissionEarned: number }
    > = {};
    for (const a of agents) {
      const agentPolicies = policies.filter((p) => p.agentId === a.id);
      const agentPaid = payments.filter((p) => p.agentId === a.id && p.status === 'Paid');
      const premiumVolume = agentPolicies.reduce((s, p) => s + p.premiumAmount, 0);
      const collectedVolume = agentPaid.reduce((s, p) => s + p.amount, 0);
      map[a.id] = {
        policiesSold: agentPolicies.length,
        premiumVolume,
        collectedVolume,
        commissionEarned: (collectedVolume * a.commissionRate) / 100,
      };
    }
    return map;
  }, [agents, policies, payments]);

  const totalCommissions = useMemo(
    () => Object.values(metricsByAgent).reduce((s, m) => s + m.commissionEarned, 0),
    [metricsByAgent],
  );

  const totalPoliciesSold = useMemo(
    () => Object.values(metricsByAgent).reduce((s, m) => s + m.policiesSold, 0),
    [metricsByAgent],
  );

  const openCreate = () => {
    setEditing(null);
    setForm(blankAgentForm());
    setFormError('');
    setModalOpen(true);
  };

  const openEdit = (agent: Agent) => {
    setEditing(agent);
    setForm({
      agentCode: agent.agentCode,
      fullName: agent.fullName,
      email: agent.email,
      phone: agent.phone,
      specialization: agent.specialization || '',
      commissionRate: String(agent.commissionRate),
      targetAmount: String(agent.targetAmount),
      branch: agent.branch || '',
      status: agent.status,
      joinedDate: agent.joinedDate,
      linkedUid: agent.linkedUid || '',
    });
    setFormError('');
    setModalOpen(true);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError('');

    const code = sanitizeString(form.agentCode, VALIDATION_BOUNDS.codeMax);
    if (!VALIDATION_BOUNDS.idPattern.test(code) || code.length < VALIDATION_BOUNDS.codeMin) {
      setFormError('Agent code must be 2–40 alphanumeric characters, hyphens, or underscores.');
      return;
    }
    const fullName = sanitizeString(form.fullName, VALIDATION_BOUNDS.displayNameMax);
    const email = sanitizeString(form.email, VALIDATION_BOUNDS.emailMax);
    const phone = sanitizeString(form.phone, VALIDATION_BOUNDS.phoneMax);
    const commissionRate = Number(form.commissionRate);
    const targetAmount = Number(form.targetAmount);

    if (!fullName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || phone.length < 5) {
      setFormError('Please provide valid name, email, and phone details.');
      return;
    }
    if (!Number.isFinite(commissionRate) || commissionRate < 0 || commissionRate > 50) {
      setFormError('Commission rate must be between 0% and 50%.');
      return;
    }
    if (!Number.isFinite(targetAmount) || targetAmount < 0) {
      setFormError('Target amount must be a non-negative number.');
      return;
    }

    setSaving(true);
    try {
      const payload = stripUndefined({
        agentCode: code,
        fullName,
        email,
        phone,
        specialization: sanitizeString(form.specialization, 100),
        commissionRate,
        targetAmount,
        branch: sanitizeString(form.branch, 100),
        status: form.status,
        joinedDate: form.joinedDate || todayISO(),
        linkedUid: sanitizeString(form.linkedUid, 128),
        photoURL: editing?.photoURL,
        updatedAt: serverTimestamp(),
      });

      if (editing) {
        await updateDoc(doc(db, 'agents', editing.id), payload);
        onNotify('success', `Updated agent profile for ${fullName}.`);
      } else {
        await addDoc(collection(db, 'agents'), {
          ...payload,
          createdBy: uid,
          createdAt: serverTimestamp(),
        });
        onNotify('success', `Added insurance agent ${fullName}.`);
      }
      setModalOpen(false);
    } catch (error) {
      handleFirestoreError(error, editing ? OperationType.UPDATE : OperationType.CREATE, 'agents');
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteDoc(doc(db, 'agents', deleteTarget.id));
      if (selectedAgent?.id === deleteTarget.id) setSelectedAgent(null);
      onNotify('info', `Removed agent ${deleteTarget.fullName}.`);
      setDeleteTarget(null);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `agents/${deleteTarget.id}`);
    } finally {
      setDeleting(false);
    }
  };

  const agentPolicies = selectedAgent
    ? policies.filter((p) => p.agentId === selectedAgent.id)
    : [];

  return (
    <div className="space-y-5 animate-panel-in">
      {/* Top Summary Strip */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="grid grid-cols-3 gap-4 flex-1 max-w-2xl">
          <div className="bg-white border border-slate-200 rounded-xl px-4 py-3.5">
            <p className="text-xs text-slate-500">Total Agents</p>
            <p className="mt-1 text-xl font-bold font-mono tabular-nums text-navy-900">
              {agents.length}
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl px-4 py-3.5">
            <p className="text-xs text-slate-500">Policies Sold</p>
            <p className="mt-1 text-xl font-bold font-mono tabular-nums text-navy-900">
              {totalPoliciesSold}
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl px-4 py-3.5">
            <p className="text-xs text-slate-500">Total Commission</p>
            <p className="mt-1 text-xl font-bold font-mono tabular-nums text-gold-600">
              {formatCompactCurrency(totalCommissions, currency)}
            </p>
          </div>
        </div>

        {isAdmin && (
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-navy-900 rounded-lg hover:bg-navy-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            Add Agent
          </button>
        )}
      </div>

      {/* Agent Cards */}
      {agents.length === 0 ? (
        <EmptyState
          title="No insurance agents registered"
          description={
            isAdmin
              ? 'Add agents to track policies sold, branch targets, and real-time commission payouts.'
              : 'Your administrator has not linked any agent profiles to your account yet.'
          }
          actionLabel={isAdmin ? 'Add First Agent' : undefined}
          onAction={isAdmin ? openCreate : undefined}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {agents.map((agent) => {
            const m = metricsByAgent[agent.id] || {
              policiesSold: 0,
              premiumVolume: 0,
              collectedVolume: 0,
              commissionEarned: 0,
            };
            const progress =
              agent.targetAmount > 0 ? Math.min(100, Math.round((m.premiumVolume / agent.targetAmount) * 100)) : 0;

            return (
              <article
                key={agent.id}
                onClick={() => setSelectedAgent(agent)}
                className="bg-white border border-slate-200 rounded-xl p-5 hover:border-gold-400 transition-colors cursor-pointer flex flex-col"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3.5 min-w-0">
                    {agent.photoURL ? (
                      <img
                        src={agent.photoURL}
                        alt={agent.fullName}
                        referrerPolicy="no-referrer"
                        className="w-12 h-12 rounded-full object-cover border border-slate-200 shrink-0"
                      />
                    ) : (
                      <div className="w-12 h-12 rounded-full bg-navy-900 text-gold-300 text-sm font-semibold flex items-center justify-center shrink-0">
                        {getInitials(agent.fullName)}
                      </div>
                    )}
                    <div className="min-w-0">
                      <h3 className="text-base font-semibold text-navy-900 truncate">
                        {agent.fullName}
                      </h3>
                      <p className="text-xs text-slate-500 font-mono">
                        {agent.agentCode} · {agent.status}
                      </p>
                    </div>
                  </div>
                  {isAdmin && (
                    <div
                      className="flex items-center gap-1 shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => openEdit(agent)}
                        title="Edit agent"
                        className="p-1.5 rounded-md text-slate-400 hover:text-navy-900 hover:bg-slate-100"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(agent)}
                        title="Delete agent"
                        className="p-1.5 rounded-md text-slate-400 hover:text-red-700 hover:bg-red-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                <p className="mt-3 text-xs text-slate-600 truncate">
                  {agent.specialization || 'General Insurance'}
                  {agent.branch ? ` · ${agent.branch}` : ''}
                </p>

                <div className="mt-4 pt-4 border-t border-slate-100 grid grid-cols-3 gap-2 text-left">
                  <div>
                    <p className="text-[11px] text-slate-500">Sold</p>
                    <p className="text-sm font-bold font-mono tabular-nums text-navy-900">
                      {m.policiesSold}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-slate-500">Rate</p>
                    <p className="text-sm font-bold font-mono tabular-nums text-navy-900">
                      {agent.commissionRate}%
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-slate-500">Commission</p>
                    <p className="text-sm font-bold font-mono tabular-nums text-gold-600">
                      {formatCompactCurrency(m.commissionEarned, currency)}
                    </p>
                  </div>
                </div>

                <div className="mt-4">
                  <div className="flex items-center justify-between text-[11px] text-slate-500 mb-1.5">
                    <span>Target Achievement</span>
                    <span className="font-mono tabular-nums text-navy-900 font-medium">
                      {progress}% ({formatCompactCurrency(m.premiumVolume, currency)} /{' '}
                      {formatCompactCurrency(agent.targetAmount, currency)})
                    </span>
                  </div>
                  <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-gold-500 rounded-full transition-all"
                      style={{ width: `${progress}%` }}
                    />
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Agent Performance Drawer */}
      {selectedAgent && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-navy-950/50 backdrop-blur-[2px]"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedAgent(null);
          }}
        >
          <div className="w-full max-w-lg bg-white h-full overflow-y-auto shadow-2xl animate-panel-in">
            <div className="sticky top-0 z-10 flex items-center justify-between px-6 py-4 bg-white border-b border-slate-200">
              <div className="flex items-center gap-3 min-w-0">
                {selectedAgent.photoURL ? (
                  <img
                    src={selectedAgent.photoURL}
                    alt={selectedAgent.fullName}
                    referrerPolicy="no-referrer"
                    className="w-11 h-11 rounded-full object-cover border border-slate-200"
                  />
                ) : (
                  <div className="w-11 h-11 rounded-full bg-navy-900 text-gold-300 text-sm font-semibold flex items-center justify-center">
                    {getInitials(selectedAgent.fullName)}
                  </div>
                )}
                <div className="min-w-0">
                  <h3 className="text-base font-semibold text-navy-900 truncate">
                    {selectedAgent.fullName}
                  </h3>
                  <p className="text-xs text-slate-500 font-mono">{selectedAgent.agentCode}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedAgent(null)}
                aria-label="Close agent profile"
                className="p-2 rounded-lg text-slate-400 hover:text-navy-900 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-6">
              <div className="space-y-2 text-sm text-slate-700 border-b border-slate-100 pb-4">
                <div className="flex items-center gap-2.5">
                  <Mail className="w-4 h-4 text-slate-400" />
                  <span>{selectedAgent.email}</span>
                </div>
                <div className="flex items-center gap-2.5">
                  <Phone className="w-4 h-4 text-slate-400" />
                  <span className="font-mono text-xs">{selectedAgent.phone}</span>
                </div>
                <p className="text-xs text-slate-500 pt-1">
                  Joined {formatDate(selectedAgent.joinedDate)} · Branch:{' '}
                  {selectedAgent.branch || 'HQ'} · Commission: {selectedAgent.commissionRate}%
                </p>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="border border-slate-200 rounded-lg p-4">
                  <p className="text-xs text-slate-500">Collected Premium</p>
                  <p className="mt-1 text-lg font-bold font-mono tabular-nums text-navy-900">
                    {formatCurrency(metricsByAgent[selectedAgent.id]?.collectedVolume || 0, currency)}
                  </p>
                </div>
                <div className="border border-slate-200 rounded-lg p-4">
                  <p className="text-xs text-slate-500">Commission Earned</p>
                  <p className="mt-1 text-lg font-bold font-mono tabular-nums text-gold-600">
                    {formatCurrency(metricsByAgent[selectedAgent.id]?.commissionEarned || 0, currency)}
                  </p>
                </div>
              </div>

              <div>
                <h4 className="text-xs font-semibold text-slate-500 mb-3">
                  Assigned Policies ({agentPolicies.length})
                </h4>
                {agentPolicies.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4 border-t border-slate-100">
                    No policies assigned to this agent yet.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 border-t border-b border-slate-100">
                    {agentPolicies.map((p) => (
                      <div key={p.id} className="py-3 flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-navy-900 truncate">
                            {p.customerName}
                          </p>
                          <p className="text-xs text-slate-500">
                            {p.policyNumber} · {CATEGORY_SHORT_LABELS[p.category]}
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="text-xs font-mono tabular-nums font-medium text-slate-900">
                            {formatCurrency(p.premiumAmount, currency)}
                          </p>
                          <p className={`text-[11px] ${policyStatusTextClass(p.status)}`}>
                            {p.status}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit Agent Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit Agent — ${editing.fullName}` : 'Add Insurance Agent'}
        subtitle="Track agent codes, sales targets, and commission percentages."
        maxWidthClass="max-w-xl"
      >
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          {formError && (
            <div className="px-3.5 py-2.5 rounded-lg border border-red-200 bg-red-50 text-xs text-red-700">
              {formError}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block">
              <span className="text-xs font-medium text-slate-700">Agent Code *</span>
              <input
                type="text"
                required
                value={form.agentCode}
                onChange={(e) => setForm({ ...form, agentCode: e.target.value.toUpperCase() })}
                className="mt-1 w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15 focus:border-navy-900"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-700">Status *</span>
              <select
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value as AgentStatus })}
                className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15 focus:border-navy-900"
              >
                {AGENT_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </label>
            <label className="block sm:col-span-2">
              <span className="text-xs font-medium text-slate-700">Full Name *</span>
              <input
                type="text"
                required
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15 focus:border-navy-900"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-700">Email *</span>
              <input
                type="email"
                required
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15 focus:border-navy-900"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-700">Phone *</span>
              <input
                type="tel"
                required
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className="mt-1 w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15 focus:border-navy-900"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-700">Commission Rate (%) *</span>
              <input
                type="number"
                required
                min="0"
                max="50"
                step="0.5"
                value={form.commissionRate}
                onChange={(e) => setForm({ ...form, commissionRate: e.target.value })}
                className="mt-1 w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15 focus:border-navy-900"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-700">Target Volume ({currency}) *</span>
              <input
                type="number"
                required
                min="0"
                step="any"
                value={form.targetAmount}
                onChange={(e) => setForm({ ...form, targetAmount: e.target.value })}
                className="mt-1 w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15 focus:border-navy-900"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-700">Specialization</span>
              <input
                type="text"
                value={form.specialization}
                onChange={(e) => setForm({ ...form, specialization: e.target.value })}
                className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15 focus:border-navy-900"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-700">Branch</span>
              <input
                type="text"
                value={form.branch}
                onChange={(e) => setForm({ ...form, branch: e.target.value })}
                className="mt-1 w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15 focus:border-navy-900"
              />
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
              <span className="text-xs font-medium text-slate-700">Linked User UID (Optional)</span>
              <input
                type="text"
                value={form.linkedUid}
                onChange={(e) => setForm({ ...form, linkedUid: e.target.value })}
                placeholder="Firebase Auth UID"
                className="mt-1 w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-navy-900/15 focus:border-navy-900"
              />
            </label>
          </div>
          <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 text-sm font-medium text-white bg-navy-900 rounded-lg hover:bg-navy-800 disabled:opacity-60"
            >
              {saving ? 'Saving...' : editing ? 'Save Changes' : 'Add Agent'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={!!deleteTarget}
        title="Delete Agent"
        message={`Remove ${deleteTarget?.fullName} from the Prince Life agent roster?`}
        loading={deleting}
        onConfirm={() => void confirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
