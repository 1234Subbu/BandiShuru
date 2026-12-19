import React, { useState } from 'react';
import { motion } from 'motion/react';
import { CheckCircle2, Clock, IndianRupee, Info, Receipt } from 'lucide-react';
import {
  formatPaymentTypeLabel,
  type AppUser,
  type PaymentRecord,
  type PaymentStatus,
} from '../types/fleet';
import { updatePaymentStatus } from '../services/fleetService';

interface PaymentRecordsViewProps {
  payments: PaymentRecord[];
  currentUser: AppUser;
  onRefresh: () => Promise<void>;
}

const PAYMENT_STATUSES: PaymentStatus[] = [
  'Pending',
  'Partially Paid',
  'Paid',
  'Disputed',
];

export const PaymentRecordsView: React.FC<PaymentRecordsViewProps> = ({
  payments,
  currentUser,
  onRefresh,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [statusVal, setStatusVal] = useState<PaymentStatus>('Paid');
  const [settlementDate, setSettlementDate] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const openEditor = (p: PaymentRecord) => {
    setEditingId(p.id);
    setStatusVal(p.status);
    setSettlementDate(p.settlementDate || new Date().toISOString().slice(0, 10));
    setNotes(p.notes || '');
  };

  const handleSave = async (payment: PaymentRecord) => {
    setSaving(true);
    try {
      await updatePaymentStatus({
        payment,
        status: statusVal,
        settlementDate: statusVal === 'Paid' || statusVal === 'Partially Paid' ? settlementDate : undefined,
        notes,
        actor: currentUser,
      });
      setEditingId(null);
      await onRefresh();
    } finally {
      setSaving(false);
    }
  };

  const totalPending = payments
    .filter((p) => p.status === 'Pending' || p.status === 'Partially Paid')
    .reduce((acc, p) => acc + p.agreedAmount, 0);

  const totalSettled = payments
    .filter((p) => p.status === 'Paid')
    .reduce((acc, p) => acc + p.agreedAmount, 0);

  return (
    <div className="space-y-3">
      <div>
        <h1 className="text-xl font-bold text-[#0F172A]">Payment Records &amp; Settlements</h1>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-3">
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2 }}
          className="col-span-2 sm:col-span-1 surface-card rounded-xl px-3 py-2 sm:p-3.5 flex items-center sm:items-start justify-between gap-2"
        >
          <div className="flex items-baseline gap-2 sm:block min-w-0">
            <p className="text-[11px] sm:text-xs font-medium text-slate-500 leading-tight">
              Agreements
            </p>
            <p className="text-base sm:text-xl font-bold font-mono-num text-[#0A192F] sm:mt-0.5">
              {payments.length}
            </p>
          </div>
          <span className="w-7 h-7 rounded-lg bg-sky-50 text-[#0284C7] flex items-center justify-center shrink-0">
            <Receipt className="w-3.5 h-3.5" />
          </span>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, delay: 0.05 }}
          className="surface-card rounded-xl p-2.5 sm:p-3.5 flex items-start justify-between gap-1.5"
        >
          <div className="min-w-0">
            <p className="text-[11px] sm:text-xs font-medium text-amber-800 leading-tight">
              Pending
            </p>
            <p className="text-base sm:text-xl font-bold font-mono-num text-amber-700 mt-0.5 whitespace-nowrap">
              ₹{totalPending.toLocaleString()}
            </p>
          </div>
          <span className="w-7 h-7 rounded-lg bg-amber-50 text-amber-700 hidden sm:flex items-center justify-center shrink-0">
            <Clock className="w-3.5 h-3.5" />
          </span>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, delay: 0.1 }}
          className="surface-card rounded-xl p-2.5 sm:p-3.5 flex items-start justify-between gap-1.5"
        >
          <div className="min-w-0">
            <p className="text-[11px] sm:text-xs font-medium text-emerald-800 leading-tight">
              Settled
            </p>
            <p className="text-base sm:text-xl font-bold font-mono-num text-emerald-700 mt-0.5 whitespace-nowrap">
              ₹{totalSettled.toLocaleString()}
            </p>
          </div>
          <span className="w-7 h-7 rounded-lg bg-emerald-50 text-emerald-700 hidden sm:flex items-center justify-center shrink-0">
            <IndianRupee className="w-3.5 h-3.5" />
          </span>
        </motion.div>
      </div>

      {payments.length === 0 ? (
        <div className="surface-card rounded-xl p-8 text-center">
          <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center mx-auto mb-2">
            <Receipt className="w-5 h-5" />
          </div>
          <h3 className="text-sm font-bold text-[#0F172A] mb-0.5">No payment records yet</h3>
          <p className="text-xs text-slate-500">
            Created automatically when a ride is accepted.
          </p>
        </div>
      ) : (
        <div className="surface-card rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="bg-slate-50/90 border-b border-slate-200 text-[11px] sm:text-xs text-slate-600">
                  <th className="py-2.5 px-3 font-semibold">Requesting Agency</th>
                  <th className="py-2.5 px-3 font-semibold">Vehicle Provider</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Agreed Amount</th>
                  <th className="py-2.5 px-3 font-semibold">Method &amp; Due</th>
                  <th className="py-2.5 px-3 font-semibold">Status</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {payments.map((p) => (
                  <React.Fragment key={p.id}>
                    <tr className="hover:bg-sky-50/35 transition-colors">
                      <td className="py-2 px-3 font-medium text-[#0F172A]">
                        {p.requestingAgency}
                      </td>
                      <td className="py-2 px-3 text-[#0F172A]">{p.providingEntity}</td>
                      <td className="py-2 px-3 font-mono-num font-bold text-right text-[#0A192F]">
                        ₹{p.agreedAmount.toLocaleString()}
                      </td>
                      <td className="py-2 px-3 text-xs text-slate-600">
                        {formatPaymentTypeLabel(p.paymentType, p.notes)} · Due {p.dueDate || '—'}
                      </td>
                      <td className="py-2 px-3">
                        <span
                          className={`text-xs font-semibold ${
                            p.status === 'Paid'
                              ? 'text-emerald-700'
                              : p.status === 'Disputed'
                              ? 'text-red-700'
                              : 'text-amber-700'
                          }`}
                        >
                          {p.status}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-right">
                        {currentUser.role === 'admin' ? (
                          <span className="text-xs text-slate-400">
                            {p.status === 'Paid' ? 'Settled' : 'Awaiting driver confirmation'}
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              editingId === p.id ? setEditingId(null) : openEditor(p)
                            }
                            className="text-xs font-semibold text-[#0284C7] hover:underline"
                          >
                            {editingId === p.id ? 'Close' : 'Update Status'}
                          </button>
                        )}
                      </td>
                    </tr>
                    {editingId === p.id && (
                      <tr className="bg-slate-50/80">
                        <td colSpan={6} className="p-4 border-t border-slate-200">
                          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
                            <div>
                              <label className="block text-xs font-semibold text-slate-700 mb-1">
                                Payment Status
                              </label>
                              <select
                                value={statusVal}
                                onChange={(e) => setStatusVal(e.target.value as PaymentStatus)}
                                className="w-full px-3 py-2 text-sm input-field"
                              >
                                {PAYMENT_STATUSES.map((s) => (
                                  <option key={s} value={s}>
                                    {s}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div>
                              <label className="block text-xs font-semibold text-slate-700 mb-1">
                                Settlement Date
                              </label>
                              <input
                                type="date"
                                value={settlementDate}
                                onChange={(e) => setSettlementDate(e.target.value)}
                                className="w-full px-3 py-2 text-sm input-field"
                              />
                            </div>
                            <div>
                              <label className="block text-xs font-semibold text-slate-700 mb-1">
                                Settlement Reference / Notes
                              </label>
                              <input
                                type="text"
                                value={notes}
                                onChange={(e) => setNotes(e.target.value)}
                                placeholder="UPI ref / receipt note"
                                className="w-full px-3 py-2 text-sm input-field"
                              />
                            </div>
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => handleSave(p)}
                              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-gradient-to-r from-[#0A192F] to-[#0284C7] rounded-xl hover:opacity-95 shadow-sm"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              {saving ? 'Saving...' : 'Save Record'}
                            </button>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
