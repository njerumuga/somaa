'use client';

import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { calculateKenyanPayroll } from '@somaa/shared';
import { Banknote, LoaderCircle, Printer, Save } from 'lucide-react';

interface StaffMember {
  id: string;
  full_name: string;
  email: string;
  role: string;
  is_active: boolean;
}

interface StaffContract {
  staff_id: string;
  basic_salary: number;
  house_allowance: number;
  transport_allowance: number;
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
  staff: StaffMember | null;
}

interface PayrollRun {
  id: string;
  month: number;
  year: number;
  status: 'draft' | 'approved' | 'paid';
  created_at: string;
  approved_at: string | null;
  items: PayrollItem[];
}

interface PayrollData {
  staff: StaffMember[];
  contracts: StaffContract[];
  runs: PayrollRun[];
}

interface ContractForm {
  staffId: string;
  basicSalary: string;
  houseAllowance: string;
  transportAllowance: string;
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
    try {
      return calculateKenyanPayroll({ basicSalary, houseAllowance, transportAllowance });
    } catch {
      return null;
    }
  }, [contractForm.basicSalary, contractForm.houseAllowance, contractForm.staffId, contractForm.transportAllowance]);

  const selectedRun = data.runs.find((run) => run.id === selectedRunId) ?? null;

  function selectStaff(staffId: string) {
    const contract = data.contracts.find((item) => item.staff_id === staffId);
    if (!contract) {
      setContractForm({ ...emptyContract, staffId });
      return;
    }
    setContractForm({
      staffId,
      basicSalary: String(contract.basic_salary),
      houseAllowance: String(contract.house_allowance),
      transportAllowance: String(contract.transport_allowance),
      kraPin: contract.kra_pin,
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
    }, 'Draft payroll run generated from active staff contracts.');
  }

  function approveRun() {
    if (!selectedRun) return;
    if (!window.confirm(`Approve ${monthName(selectedRun.month)} ${selectedRun.year} payroll? Approved runs cannot be edited.`)) return;
    void submit({ action: 'approve', runId: selectedRun.id }, 'Payroll run approved.');
  }

  if (loading) {
    return <div className="flex items-center justify-center gap-2 p-16 text-sm text-slate-500"><LoaderCircle className="animate-spin" size={18} /> Loading payroll workspace…</div>;
  }

  return (
    <div className="mx-auto max-w-7xl">
      <p className="text-sm font-semibold text-[#D97706]">KENYAN STATUTORY PAYROLL</p>
      <h1 className="mt-2 text-3xl font-bold tracking-tight text-[#0F172A]">Payroll</h1>
      <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600">
        Configure staff contracts, generate monthly KES payroll runs, review statutory deductions, approve, and print itemized payslips.
      </p>
      <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-5 text-amber-900">
        Calculator uses the 2026 rates configured for this release. Confirm statutory changes with KRA, NSSF, and SHA before processing each payroll.
      </div>

      {error && <p role="alert" className="mt-5 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {notice && <p role="status" className="mt-5 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}

      <section className="mt-6 rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
        <h2 className="font-bold text-[#0F172A]">Staff salary contracts</h2>
        <p className="mt-1 text-sm text-slate-500">Bank and tax identifiers are visible only to authorized school finance staff.</p>
        <form onSubmit={saveContract} className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          <label className="text-sm font-medium text-slate-700">
            Staff member
            <select className={fieldClass} required value={contractForm.staffId} onChange={(event) => selectStaff(event.target.value)}>
              <option value="">Select active staff</option>
              {data.staff.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.full_name} · {person.role}{data.contracts.some((contract) => contract.staff_id === person.id) ? ' · Contract saved' : ''}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm font-medium text-slate-700">Basic salary (KES)<input className={fieldClass} type="number" min="0" step="0.01" required value={contractForm.basicSalary} onChange={(event) => setContractForm((current) => ({ ...current, basicSalary: event.target.value }))} /></label>
          <label className="text-sm font-medium text-slate-700">House allowance (KES)<input className={fieldClass} type="number" min="0" step="0.01" required value={contractForm.houseAllowance} onChange={(event) => setContractForm((current) => ({ ...current, houseAllowance: event.target.value }))} /></label>
          <label className="text-sm font-medium text-slate-700">Transport allowance (KES)<input className={fieldClass} type="number" min="0" step="0.01" required value={contractForm.transportAllowance} onChange={(event) => setContractForm((current) => ({ ...current, transportAllowance: event.target.value }))} /></label>
          <label className="text-sm font-medium text-slate-700">KRA PIN<input className={fieldClass} required maxLength={11} value={contractForm.kraPin} onChange={(event) => setContractForm((current) => ({ ...current, kraPin: event.target.value.toUpperCase() }))} placeholder="A123456789B" /></label>
          <label className="text-sm font-medium text-slate-700">NSSF number<input className={fieldClass} maxLength={40} value={contractForm.nssfNumber} onChange={(event) => setContractForm((current) => ({ ...current, nssfNumber: event.target.value }))} /></label>
          <label className="text-sm font-medium text-slate-700">SHIF number<input className={fieldClass} maxLength={40} value={contractForm.shifNumber} onChange={(event) => setContractForm((current) => ({ ...current, shifNumber: event.target.value }))} /></label>
          <label className="text-sm font-medium text-slate-700">Bank name<input className={fieldClass} maxLength={120} value={contractForm.bankName} onChange={(event) => setContractForm((current) => ({ ...current, bankName: event.target.value }))} /></label>
          <label className="text-sm font-medium text-slate-700">Bank account<input className={fieldClass} maxLength={60} value={contractForm.bankAccount} onChange={(event) => setContractForm((current) => ({ ...current, bankAccount: event.target.value }))} /></label>
          <div className="flex items-end">
            <button disabled={saving || !contractForm.staffId} className="inline-flex items-center gap-2 rounded-lg bg-[#065F46] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
              {saving ? <LoaderCircle size={16} className="animate-spin" /> : <Save size={16} />} Save contract
            </button>
          </div>
        </form>

        {preview && (
          <div className="mt-5 rounded-lg bg-slate-50 p-4 text-sm">
            <h3 className="font-semibold text-[#0F172A]">Monthly statutory preview{selectedContract?.staff ? ` · ${selectedContract.staff.full_name}` : ''}</h3>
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
          </div>
        )}
      </section>

      <form onSubmit={generateRun} className="mt-6 flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-end">
        <div className="flex-1">
          <h2 className="font-bold text-[#0F172A]">Generate monthly run</h2>
          <p className="mt-1 text-sm text-slate-500">Every active staff member must have a salary contract.</p>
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
          <Banknote size={16} /> Generate draft
        </button>
      </form>

      <section className="mt-7">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between print:hidden">
          <div>
            <h2 className="text-xl font-bold text-[#0F172A]">Payroll runs &amp; payslips</h2>
            <p className="mt-1 text-sm text-slate-500">Approved runs are immutable. Use your browser&apos;s print dialog to save a PDF copy.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <select className="rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm" value={selectedRunId} onChange={(event) => setSelectedRunId(event.target.value)}>
              <option value="">Select payroll run</option>
              {data.runs.map((run) => <option key={run.id} value={run.id}>{monthName(run.month)} {run.year} · {run.status}</option>)}
            </select>
            {selectedRun?.status === 'draft' && (
              <button disabled={saving} onClick={approveRun} className="rounded-lg bg-[#065F46] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">Approve run</button>
            )}
            {selectedRun && (
              <button onClick={() => window.print()} className="inline-flex items-center gap-2 rounded-lg border border-[#065F46] px-4 py-2.5 text-sm font-semibold text-[#065F46]">
                <Printer size={16} /> Print / Save PDFs
              </button>
            )}
          </div>
        </div>

        {!selectedRun ? (
          <p className="mt-4 rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">No payroll run selected.</p>
        ) : selectedRun.items.length ? (
          <div className="mt-4 grid gap-4 xl:grid-cols-2">
            {selectedRun.items.map((item) => (
              <article key={item.id} className="payroll-slip rounded-xl border border-slate-200 bg-white p-5 print:break-inside-avoid print:border-slate-400">
                <header className="flex items-start justify-between border-b border-slate-200 pb-4">
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wide text-[#065F46]">Somaa · Confidential payslip</p>
                    <h3 className="mt-1 text-lg font-bold text-[#0F172A]">{item.staff?.full_name ?? 'Former staff member'}</h3>
                    <p className="text-sm text-slate-600">{item.staff?.email ?? ''} · {monthName(selectedRun.month)} {selectedRun.year}</p>
                  </div>
                  <span className={`rounded-full px-2.5 py-1 text-xs font-bold capitalize ${selectedRun.status === 'approved' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>{selectedRun.status}</span>
                </header>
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
                <footer className="mt-5 grid grid-cols-2 gap-8 pt-5 text-center text-xs text-slate-500">
                  <div className="border-t border-slate-300 pt-2">Authorized by</div>
                  <div className="border-t border-slate-300 pt-2">Staff acknowledgment</div>
                </footer>
              </article>
            ))}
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
