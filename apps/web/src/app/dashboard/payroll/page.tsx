'use client';

import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { calculateKenyanPayroll } from '@somaa/shared';
import {
  Banknote,
  CheckCircle2,
  Download,
  LoaderCircle,
  Printer,
  Save,
  Send,
  Smartphone,
} from 'lucide-react';

interface StaffMember {
  id: string;
  full_name: string;
  email: string;
  phone: string;
  role: string;
  is_active: boolean;
}

interface StaffContract {
  staff_id: string;
  basic_salary: number;
  house_allowance: number;
  transport_allowance: number;
  mpesa_phone: string | null;
  payout_method: 'mpesa' | 'bank';
  kra_pin: string;
  nssf_number: string | null;
  shif_number: string | null;
  bank_name: string | null;
  bank_account: string | null;
  staff: StaffMember;
}

interface PayrollItem {
  id: string;
  run_id: string;
  staff_id: string;
  gross_pay: number;
  nssf: number;
  employer_nssf: number;
  shif: number;
  housing_levy: number;
  employer_housing_levy: number;
  paye: number;
  net_pay: number;
  mpesa_phone: string | null;
  payout_status: 'pending' | 'processing' | 'paid' | 'failed';
  mpesa_receipt: string | null;
  paid_at: string | null;
  staff: StaffMember | null;
}

interface PayrollRun {
  id: string;
  month: number;
  year: number;
  status: 'draft' | 'approved' | 'paid';
  payroll_mode: 'simple_mpesa' | 'statutory';
  created_at: string;
  approved_at: string | null;
  items: PayrollItem[];
}

interface PayrollData {
  schoolName?: string;
  b2cApiReady?: boolean;
  staff: StaffMember[];
  contracts: StaffContract[];
  runs: PayrollRun[];
}

interface ContractForm {
  staffId: string;
  basicSalary: string;
  houseAllowance: string;
  transportAllowance: string;
  mpesaPhone: string;
  payoutMethod: 'mpesa' | 'bank';
  kraPin: string;
  nssfNumber: string;
  shifNumber: string;
  bankName: string;
  bankAccount: string;
}

const emptyContract: ContractForm = {
  staffId: '',
  basicSalary: '',
  houseAllowance: '0',
  transportAllowance: '0',
  mpesaPhone: '',
  payoutMethod: 'mpesa',
  kraPin: '',
  nssfNumber: '',
  shifNumber: '',
  bankName: '',
  bankAccount: '',
};

const fieldClass =
  'mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-[#065F46] focus:ring-2 focus:ring-emerald-100';

function kes(value: number) {
  return new Intl.NumberFormat('en-KE', {
    style: 'currency',
    currency: 'KES',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

function monthName(month: number) {
  return new Intl.DateTimeFormat('en-KE', { month: 'long', timeZone: 'Africa/Nairobi' })
    .format(new Date(Date.UTC(2026, month - 1, 1)));
}

export default function PayrollPage() {
  const [data, setData] = useState<PayrollData>({ staff: [], contracts: [], runs: [] });
  const [payrollMode, setPayrollMode] = useState<'simple_mpesa' | 'statutory'>('simple_mpesa');
  const [contractForm, setContractForm] = useState<ContractForm>(emptyContract);
  const [selectedRunId, setSelectedRunId] = useState('');
  const [payrollYear, setPayrollYear] = useState(String(new Date().getFullYear()));
  const [payrollMonth, setPayrollMonth] = useState(String(new Date().getMonth() + 1));
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadData = useCallback(async () => {
    const response = await fetch('/api/dashboard/payroll', { cache: 'no-store' });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Could not load payroll records.');
    setData(result);
    setSelectedRunId((current) => current || result.runs[0]?.id || '');
  }, []);

  useEffect(() => {
    let active = true;
    void loadData()
      .catch((loadError: unknown) => {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Could not load payroll records.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadData]);

  const selectedContract = data.contracts.find((contract) => contract.staff_id === contractForm.staffId);
  const preview = useMemo(() => {
    if (!contractForm.staffId) return null;
    const basicSalary = Number(contractForm.basicSalary);
    const houseAllowance = Number(contractForm.houseAllowance);
    const transportAllowance = Number(contractForm.transportAllowance);
    if (![basicSalary, houseAllowance, transportAllowance].every(Number.isFinite)) return null;
    if (payrollMode === 'simple_mpesa') {
      const grossPay = Math.round((basicSalary + houseAllowance + transportAllowance) * 100) / 100;
      return {
        grossPay,
        nssf: 0,
        employerNssf: 0,
        shif: 0,
        housingLevy: 0,
        employerHousingLevy: 0,
        paye: 0,
        netPay: grossPay,
      };
    }
    try {
      return calculateKenyanPayroll({ basicSalary, houseAllowance, transportAllowance });
    } catch {
      return null;
    }
  }, [contractForm.basicSalary, contractForm.houseAllowance, contractForm.staffId, contractForm.transportAllowance, payrollMode]);

  const selectedRun = data.runs.find((run) => run.id === selectedRunId) ?? null;
  const runTotalNet = useMemo(
    () => (selectedRun ? selectedRun.items.reduce((sum, item) => sum + Number(item.net_pay), 0) : 0),
    [selectedRun],
  );

  function selectStaff(staffId: string) {
    const member = data.staff.find((item) => item.id === staffId);
    const contract = data.contracts.find((item) => item.staff_id === staffId);
    if (!contract) {
      setContractForm({
        ...emptyContract,
        staffId,
        mpesaPhone: member?.phone ?? '',
      });
      return;
    }
    setContractForm({
      staffId,
      basicSalary: String(contract.basic_salary),
      houseAllowance: String(contract.house_allowance),
      transportAllowance: String(contract.transport_allowance),
      mpesaPhone: contract.mpesa_phone ?? member?.phone ?? '',
      payoutMethod: contract.payout_method ?? 'mpesa',
      kraPin: contract.kra_pin ?? '',
      nssfNumber: contract.nssf_number ?? '',
      shifNumber: contract.shif_number ?? '',
      bankName: contract.bank_name ?? '',
      bankAccount: contract.bank_account ?? '',
    });
  }

  async function submit(action: Record<string, unknown>, successMessage: string) {
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch('/api/dashboard/payroll', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(action),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not complete payroll action.');
      setNotice(successMessage);
      await loadData();
    } catch (submitError: unknown) {
      setError(submitError instanceof Error ? submitError.message : 'Could not complete payroll action.');
    } finally {
      setSaving(false);
    }
  }

  function saveContract(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submit({
      action: 'contract',
      staffId: contractForm.staffId,
      basicSalary: contractForm.basicSalary,
      houseAllowance: contractForm.houseAllowance,
      transportAllowance: contractForm.transportAllowance,
      mpesaPhone: contractForm.mpesaPhone,
      payoutMethod: contractForm.payoutMethod,
      kraPin: contractForm.kraPin,
      nssfNumber: contractForm.nssfNumber,
      shifNumber: contractForm.shifNumber,
      bankName: contractForm.bankName,
      bankAccount: contractForm.bankAccount,
    }, 'Staff salary contract saved.');
  }

  function generateRun(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submit({
      action: 'generate',
      year: Number(payrollYear),
      month: Number(payrollMonth),
      payrollMode,
    }, payrollMode === 'simple_mpesa'
      ? 'Simple M-Pesa payroll draft generated (0% tax deductions).'
      : 'Statutory draft payroll run generated from active staff contracts.');
  }

  function approveRun() {
    if (!selectedRun) return;
    if (!window.confirm(`Approve ${monthName(selectedRun.month)} ${selectedRun.year} payroll? Approved runs cannot be edited.`)) return;
    void submit({ action: 'approve', runId: selectedRun.id }, 'Payroll run approved and ready for M-Pesa payout.');
  }

  function disburseMpesaRun() {
    if (!selectedRun) return;
    const msg = data.b2cApiReady
      ? `Send M-Pesa B2C salary payouts totaling ${kes(runTotalNet)} to ${selectedRun.items.length} staff members now?`
      : `Mark ${monthName(selectedRun.month)} ${selectedRun.year} payroll (${kes(runTotalNet)}) as paid via M-Pesa?`;
    if (!window.confirm(msg)) return;
    void submit(
      { action: 'disburse_mpesa', runId: selectedRun.id, mode: 'auto' },
      data.b2cApiReady
        ? 'M-Pesa B2C salary disbursements sent and run marked paid.'
        : 'M-Pesa payout batch recorded and payroll run marked paid.',
    );
  }

  function downloadMpesaBulkCsv() {
    if (!selectedRun) return;
    const header = ['PhoneNumber', 'Amount', 'StaffName', 'Reference', 'Reason'];
    const rows = selectedRun.items.map((item) => {
      const phone = (item.mpesa_phone || item.staff?.phone || '').replace(/^\+/, '');
      const amount = Math.round(Number(item.net_pay));
      const name = `"${(item.staff?.full_name || 'Staff').replace(/"/g, '""')}"`;
      const ref = `${monthName(selectedRun.month).slice(0, 3).toUpperCase()}${selectedRun.year}`;
      const reason = `"Salary ${monthName(selectedRun.month)} ${selectedRun.year}"`;
      return [phone, amount, name, ref, reason].join(',');
    });
    const csv = [header.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `mpesa-payroll-${selectedRun.year}-${String(selectedRun.month).padStart(2, '0')}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  if (loading) {
    return <div className="flex items-center justify-center gap-2 p-16 text-sm text-slate-500"><LoaderCircle className="animate-spin" size={18} /> Loading payroll workspace…</div>;
  }

  return (
    <div className="mx-auto max-w-7xl">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between print:hidden">
        <div>
          <p className="text-sm font-semibold text-[#065F46]">
            {payrollMode === 'simple_mpesa' ? 'SIMPLE M-PESA PAYROLL (DIRECT NET PAYOUT)' : 'KENYAN STATUTORY PAYROLL'}
          </p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-[#0F172A]">Payroll</h1>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600">
            {payrollMode === 'simple_mpesa'
              ? 'Pay staff full gross salary directly to M-Pesa with zero tax deductions, automated monthly runs, and one-click bulk payout.'
              : 'Configure staff contracts, generate monthly KES payroll runs, review statutory deductions, approve, and print itemized payslips.'}
          </p>
        </div>

        <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 shadow-sm">
          <button
            type="button"
            onClick={() => setPayrollMode('simple_mpesa')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
              payrollMode === 'simple_mpesa'
                ? 'bg-[#065F46] text-white'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Smartphone size={14} /> Simple M-Pesa (No Tax)
          </button>
          <button
            type="button"
            onClick={() => setPayrollMode('statutory')}
            className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
              payrollMode === 'statutory'
                ? 'bg-[#0F172A] text-white'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Statutory (PAYE/NSSF)
          </button>
        </div>
      </div>

      {payrollMode === 'simple_mpesa' ? (
        <div className="print:hidden mt-4 rounded-lg border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs leading-5 text-emerald-950">
          <strong>Simple M-Pesa Mode:</strong> Basic salary + allowances are paid 100% net to each staff member&apos;s M-Pesa number with <strong>KES 0.00</strong> tax/statutory deductions. KRA PIN, NSSF, and SHIF numbers are optional.
        </div>
      ) : (
        <div className="print:hidden mt-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-5 text-amber-900">
          Calculator uses the 2026 rates configured for this release. Confirm statutory changes with KRA, NSSF, and SHA before processing each payroll.
        </div>
      )}

      {error && <p role="alert" className="mt-5 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {notice && <p role="status" className="mt-5 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}

      <section className="print:hidden mt-6 rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
        <h2 className="font-bold text-[#0F172A]">Staff salary contracts</h2>
        <p className="mt-1 text-sm text-slate-500">Set each staff member&apos;s monthly pay and M-Pesa payout number.</p>
        <form onSubmit={saveContract} className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          <label className="text-sm font-medium text-slate-700">
            Staff member
            <select className={fieldClass} required value={contractForm.staffId} onChange={(event) => selectStaff(event.target.value)}>
              <option value="">Select active staff</option>
              {data.staff.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.full_name} · {person.role}{data.contracts.some((contract) => contract.staff_id === person.id) ? ' · Saved' : ''}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm font-medium text-slate-700">Basic salary (KES)<input className={fieldClass} type="number" min="0" step="0.01" required value={contractForm.basicSalary} onChange={(event) => setContractForm((current) => ({ ...current, basicSalary: event.target.value }))} /></label>
          <label className="text-sm font-medium text-slate-700">M-Pesa phone number<input className={fieldClass} type="tel" required={contractForm.payoutMethod === 'mpesa'} placeholder="+254 7XX XXX XXX" value={contractForm.mpesaPhone} onChange={(event) => setContractForm((current) => ({ ...current, mpesaPhone: event.target.value }))} /></label>
          <label className="text-sm font-medium text-slate-700">House allowance (KES)<input className={fieldClass} type="number" min="0" step="0.01" required value={contractForm.houseAllowance} onChange={(event) => setContractForm((current) => ({ ...current, houseAllowance: event.target.value }))} /></label>
          <label className="text-sm font-medium text-slate-700">Transport allowance (KES)<input className={fieldClass} type="number" min="0" step="0.01" required value={contractForm.transportAllowance} onChange={(event) => setContractForm((current) => ({ ...current, transportAllowance: event.target.value }))} /></label>
          <label className="text-sm font-medium text-slate-700">
            Payout method
            <select className={fieldClass} value={contractForm.payoutMethod} onChange={(event) => setContractForm((current) => ({ ...current, payoutMethod: event.target.value as 'mpesa' | 'bank' }))}>
              <option value="mpesa">M-Pesa Direct</option>
              <option value="bank">Bank Transfer</option>
            </select>
          </label>

          {payrollMode === 'statutory' && (
            <>
              <label className="text-sm font-medium text-slate-700">KRA PIN<input className={fieldClass} required maxLength={11} value={contractForm.kraPin} onChange={(event) => setContractForm((current) => ({ ...current, kraPin: event.target.value.toUpperCase() }))} placeholder="A123456789B" /></label>
              <label className="text-sm font-medium text-slate-700">NSSF number<input className={fieldClass} maxLength={40} value={contractForm.nssfNumber} onChange={(event) => setContractForm((current) => ({ ...current, nssfNumber: event.target.value }))} /></label>
              <label className="text-sm font-medium text-slate-700">SHIF number<input className={fieldClass} maxLength={40} value={contractForm.shifNumber} onChange={(event) => setContractForm((current) => ({ ...current, shifNumber: event.target.value }))} /></label>
            </>
          )}

          {contractForm.payoutMethod === 'bank' && (
            <>
              <label className="text-sm font-medium text-slate-700">Bank name<input className={fieldClass} maxLength={120} value={contractForm.bankName} onChange={(event) => setContractForm((current) => ({ ...current, bankName: event.target.value }))} /></label>
              <label className="text-sm font-medium text-slate-700">Bank account<input className={fieldClass} maxLength={60} value={contractForm.bankAccount} onChange={(event) => setContractForm((current) => ({ ...current, bankAccount: event.target.value }))} /></label>
            </>
          )}

          <div className="flex items-end">
            <button disabled={saving || !contractForm.staffId} className="inline-flex items-center gap-2 rounded-lg bg-[#065F46] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
              {saving ? <LoaderCircle size={16} className="animate-spin" /> : <Save size={16} />} Save contract
            </button>
          </div>
        </form>

        {preview && (
          <div className="mt-5 rounded-lg bg-slate-50 p-4 text-sm">
            <h3 className="font-semibold text-[#0F172A]">
              {payrollMode === 'simple_mpesa' ? 'Monthly M-Pesa payout preview' : 'Monthly statutory preview'}
              {selectedContract?.staff ? ` · ${selectedContract.staff.full_name}` : ''}
            </h3>
            {payrollMode === 'simple_mpesa' ? (
              <div className="mt-3 grid gap-2 sm:grid-cols-3">
                <Preview label="Gross salary" amount={preview.grossPay} />
                <Preview label="Tax / statutory deductions" amount={0} />
                <Preview label="Net M-Pesa payout" amount={preview.netPay} emphasized />
              </div>
            ) : (
              <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                <Preview label="Gross pay" amount={preview.grossPay} />
                <Preview label="Employee NSSF" amount={preview.nssf} />
                <Preview label="SHIF" amount={preview.shif} />
                <Preview label="Employee Housing Levy" amount={preview.housingLevy} />
                <Preview label="PAYE after relief" amount={preview.paye} />
                <Preview label="Net pay" amount={preview.netPay} emphasized />
                <Preview label="Employer NSSF (not deducted)" amount={preview.employerNssf} />
                <Preview label="Employer Housing Levy (not deducted)" amount={preview.employerHousingLevy} />
              </div>
            )}
          </div>
        )}
      </section>

      <form onSubmit={generateRun} className="print:hidden mt-6 flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-end">
        <div className="flex-1">
          <h2 className="font-bold text-[#0F172A]">Generate monthly run</h2>
          <p className="mt-1 text-sm text-slate-500">
            {payrollMode === 'simple_mpesa'
              ? 'Creates a 0%-tax M-Pesa payout batch for all active contracted staff.'
              : 'Every active staff member must have a salary contract.'}
          </p>
        </div>
        <label className="text-sm font-medium text-slate-700">Month
          <select className={fieldClass} value={payrollMonth} onChange={(event) => setPayrollMonth(event.target.value)}>
            {Array.from({ length: 12 }, (_, index) => index + 1).map((month) => <option key={month} value={month}>{monthName(month)}</option>)}
          </select>
        </label>
        <label className="text-sm font-medium text-slate-700">Year
          <input className={fieldClass} type="number" min="2020" max="2200" required value={payrollYear} onChange={(event) => setPayrollYear(event.target.value)} />
        </label>
        <button disabled={saving || !data.contracts.length} className="inline-flex items-center gap-2 rounded-lg bg-[#065F46] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
          <Banknote size={16} /> Generate {payrollMode === 'simple_mpesa' ? 'M-Pesa draft' : 'draft'}
        </button>
      </form>

      <section className="mt-7">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between print:hidden">
          <div>
            <h2 className="text-xl font-bold text-[#0F172A]">Payroll runs &amp; M-Pesa payouts</h2>
            <p className="mt-1 text-sm text-slate-500">
              {selectedRun
                ? `${selectedRun.items.length} staff · Total payout ${kes(runTotalNet)}`
                : 'Select a run to review, approve, and disburse via M-Pesa.'}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <select className="rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm" value={selectedRunId} onChange={(event) => setSelectedRunId(event.target.value)}>
              <option value="">Select payroll run</option>
              {data.runs.map((run) => (
                <option key={run.id} value={run.id}>
                  {monthName(run.month)} {run.year} · {run.payroll_mode === 'simple_mpesa' ? 'Simple M-Pesa' : 'Statutory'} · {run.status}
                </option>
              ))}
            </select>
            {selectedRun?.status === 'draft' && (
              <button disabled={saving} onClick={approveRun} className="rounded-lg bg-[#065F46] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
                Approve run
              </button>
            )}
            {selectedRun?.status === 'approved' && (
              <button
                disabled={saving}
                onClick={disburseMpesaRun}
                className="inline-flex items-center gap-2 rounded-lg bg-[#25D366] px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-[#1ebe5d] disabled:opacity-50"
              >
                <Send size={15} /> {data.b2cApiReady ? 'Send M-Pesa B2C Payouts' : 'Pay & Mark Paid via M-Pesa'}
              </button>
            )}
            {selectedRun && (
              <>
                <button
                  type="button"
                  onClick={downloadMpesaBulkCsv}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Download size={15} /> M-Pesa Bulk CSV
                </button>
                <button onClick={() => window.print()} className="inline-flex items-center gap-2 rounded-lg border border-[#065F46] px-4 py-2.5 text-sm font-semibold text-[#065F46]">
                  <Printer size={16} /> Print / PDFs
                </button>
              </>
            )}
          </div>
        </div>

        {!selectedRun ? (
          <p className="mt-4 rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">No payroll run selected.</p>
        ) : selectedRun.items.length ? (
          <div className="mt-4 grid gap-4 xl:grid-cols-2">
            {selectedRun.items.map((item) => {
              const isSimpleRun =
                selectedRun.payroll_mode === 'simple_mpesa' ||
                (Number(item.paye) === 0 && Number(item.nssf) === 0 && Number(item.shif) === 0);
              return (
                <article key={item.id} className="payroll-slip rounded-xl border border-slate-200 bg-white p-5 print:break-inside-avoid print:border-slate-400">
                  <header className="flex items-start justify-between border-b border-slate-200 pb-4">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wide text-[#065F46]">
                        {isSimpleRun ? 'Somaa · Simple M-Pesa Payment Voucher' : 'Somaa · Confidential payslip'}
                      </p>
                      <h3 className="mt-1 text-lg font-bold text-[#0F172A]">{item.staff?.full_name ?? 'Former staff member'}</h3>
                      <p className="text-sm text-slate-600">
                        {item.mpesa_phone || item.staff?.phone || item.staff?.email || ''} · {monthName(selectedRun.month)} {selectedRun.year}
                      </p>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold capitalize ${
                        selectedRun.status === 'paid' || item.payout_status === 'paid'
                          ? 'bg-emerald-100 text-emerald-800'
                          : selectedRun.status === 'approved'
                            ? 'bg-sky-100 text-sky-800'
                            : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {(selectedRun.status === 'paid' || item.payout_status === 'paid') && <CheckCircle2 size={13} />}
                      {selectedRun.status === 'paid' || item.payout_status === 'paid' ? 'Paid via M-Pesa' : selectedRun.status}
                    </span>
                  </header>

                  {isSimpleRun ? (
                    <div className="mt-4 space-y-2 text-sm">
                      <PayslipLine label="Gross salary & allowances" value={kes(item.gross_pay)} />
                      <PayslipLine label="Tax / statutory deductions" value={kes(0)} />
                      <PayslipLine label="M-Pesa recipient" value={item.mpesa_phone || item.staff?.phone || '—'} />
                      {item.mpesa_receipt && <PayslipLine label="M-Pesa reference" value={item.mpesa_receipt} />}
                      <PayslipLine label="Net M-Pesa payout" value={kes(item.net_pay)} strong />
                    </div>
                  ) : (
                    <>
                      <div className="mt-4 grid gap-2 text-sm sm:grid-cols-2">
                        <PayslipLine label="Gross pay" value={kes(item.gross_pay)} />
                        <PayslipLine label="Employee NSSF" value={`− ${kes(item.nssf)}`} />
                        <PayslipLine label="SHIF" value={`− ${kes(item.shif)}`} />
                        <PayslipLine label="Employee Housing Levy" value={`− ${kes(item.housing_levy)}`} />
                        <PayslipLine label="PAYE (personal relief applied)" value={`− ${kes(item.paye)}`} />
                        <PayslipLine label="Net pay" value={kes(item.net_pay)} strong />
                      </div>
                      <div className="mt-4 border-t border-slate-100 pt-3 text-xs text-slate-500">
                        Employer contributions: NSSF {kes(item.employer_nssf)} · Housing Levy {kes(item.employer_housing_levy)} (not deducted from employee net pay).
                      </div>
                    </>
                  )}

                  <footer className="mt-5 grid grid-cols-2 gap-8 pt-5 text-center text-xs text-slate-500">
                    <div className="border-t border-slate-300 pt-2">Authorized by</div>
                    <div className="border-t border-slate-300 pt-2">Staff acknowledgment</div>
                  </footer>
                </article>
              );
            })}
          </div>
        ) : (
          <p className="mt-4 rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">This run has no payroll items.</p>
        )}
      </section>
    </div>
  );
}

function Preview({ label, amount, emphasized = false }: { label: string; amount: number; emphasized?: boolean }) {
  return <p className={emphasized ? 'font-bold text-[#065F46]' : 'text-slate-700'}>{label}: {kes(amount)}</p>;
}

function PayslipLine({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return <p className={`flex justify-between gap-3 ${strong ? 'font-bold text-[#065F46]' : 'text-slate-700'}`}><span>{label}</span><span className="whitespace-nowrap">{value}</span></p>;
}
