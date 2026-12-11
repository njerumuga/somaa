'use client';

import { FormEvent, useEffect, useState } from 'react';
import { Building2, CheckCircle2, KeyRound, LoaderCircle, Save, Sparkles } from 'lucide-react';

type CollectionMode = 'managed' | 'bank_instructions' | 'custom_daraja';

interface GatewaySettings {
  mpesa_collection_mode: CollectionMode;
  mpesa_env: 'sandbox' | 'production';
  mpesa_business_type: 'paybill' | 'till';
  mpesa_shortcode: string;
  mpesa_store_number: string;
  mpesa_passkey: string;
  mpesa_consumer_key: string;
  mpesa_consumer_secret: string;
  bank_name: string;
  bank_branch: string;
  bank_paybill: string;
  bank_account_number: string;
  bank_account_name: string;
  at_username: string;
  at_api_key: string;
  at_sender_id: string;
}

const fieldClass =
  'mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-[#065F46] focus:ring-2 focus:ring-emerald-100';

const emptySettings: GatewaySettings = {
  mpesa_collection_mode: 'managed',
  mpesa_env: 'sandbox',
  mpesa_business_type: 'paybill',
  mpesa_shortcode: '',
  mpesa_store_number: '',
  mpesa_passkey: '',
  mpesa_consumer_key: '',
  mpesa_consumer_secret: '',
  bank_name: '',
  bank_branch: '',
  bank_paybill: '',
  bank_account_number: '',
  bank_account_name: '',
  at_username: '',
  at_api_key: '',
  at_sender_id: '',
};

const MODES: Array<{
  id: CollectionMode;
  badge: string;
  title: string;
  description: string;
  icon: typeof Sparkles;
}> = [
  {
    id: 'managed',
    badge: 'Recommended · No API Keys',
    title: 'Instant M-Pesa via Somaa',
    description: 'Enter only your school bank account below. Parents get instant M-Pesa PIN prompts immediately and funds settle to your bank.',
    icon: Sparkles,
  },
  {
    id: 'bank_instructions',
    badge: 'Zero Setup',
    title: 'School Bank Paybill / Till',
    description: 'Display your existing Equity, KCB, Co-op Paybill or Till instructions on statements and parent portals without API keys.',
    icon: Building2,
  },
  {
    id: 'custom_daraja',
    badge: 'Direct Daraja API',
    title: 'Own Safaricom Daraja App',
    description: 'Connect your school’s own Safaricom Developer Portal Consumer Key, Secret, and Passkey directly.',
    icon: KeyRound,
  },
];

export default function SettingsPage() {
  const [settings, setSettings] = useState<GatewaySettings>(emptySettings);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [registering, setRegistering] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let active = true;
    fetch('/api/dashboard/settings', { cache: 'no-store' })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Could not load gateway settings.');
        if (active) setSettings({ ...emptySettings, ...result.settings });
      })
      .catch((loadError: unknown) => {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Could not load settings.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  function update<K extends keyof GatewaySettings>(key: K, value: GatewaySettings[K]) {
    setSettings((current) => ({ ...current, [key]: value }));
    setNotice('');
  }

  async function saveSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch('/api/dashboard/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mpesaCollectionMode: settings.mpesa_collection_mode,
          mpesaEnv: settings.mpesa_env,
          mpesaBusinessType: settings.mpesa_business_type,
          mpesaShortcode: settings.mpesa_shortcode,
          mpesaStoreNumber: settings.mpesa_store_number,
          mpesaPasskey: settings.mpesa_passkey,
          mpesaConsumerKey: settings.mpesa_consumer_key,
          mpesaConsumerSecret: settings.mpesa_consumer_secret,
          bankName: settings.bank_name,
          bankBranch: settings.bank_branch,
          bankPaybill: settings.bank_paybill,
          bankAccountNumber: settings.bank_account_number,
          bankAccountName: settings.bank_account_name,
          atUsername: settings.at_username,
          atApiKey: settings.at_api_key,
          atSenderId: settings.at_sender_id,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not save credentials.');
      setNotice('Fee collection and bank settlement settings saved securely for this school.');
    } catch (saveError: unknown) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save credentials.');
    } finally {
      setSaving(false);
    }
  }

  async function registerUrls() {
    setRegistering(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch('/api/dashboard/settings/register-c2b', { method: 'POST' });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not register C2B URLs.');
      setNotice('Safaricom C2B validation and confirmation URLs are registered.');
    } catch (registerError: unknown) {
      setError(registerError instanceof Error ? registerError.message : 'Could not register URLs.');
    } finally {
      setRegistering(false);
    }
  }

  return (
    <div className="mx-auto max-w-4xl">
      <p className="text-sm font-semibold text-[#D97706]">INTEGRATIONS</p>
      <h1 className="mt-2 text-3xl font-bold tracking-tight text-[#0F172A]">Fee Collection &amp; Bank Settings</h1>
      <p className="mt-2 text-sm text-slate-600">
        Choose how parents pay school fees. Non-technical schools can start collecting M-Pesa payments immediately using just their bank account.
      </p>

      {error && <p role="alert" className="mt-5 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {notice && <p role="status" className="mt-5 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}

      {loading ? (
        <div className="mt-10 flex items-center justify-center gap-2 text-sm text-slate-500">
          <LoaderCircle size={18} className="animate-spin" /> Loading gateway settings…
        </div>
      ) : (
        <form onSubmit={saveSettings} className="mt-7 space-y-6">
          <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
            <h2 className="text-lg font-bold text-[#0F172A]">1. How do you want to collect M-Pesa fees?</h2>
            <p className="mt-1 text-sm text-slate-500">Pick the setup that matches your school—no Safaricom developer portal needed unless you already have API keys.</p>
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              {MODES.map((mode) => {
                const Icon = mode.icon;
                const active = settings.mpesa_collection_mode === mode.id;
                return (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => update('mpesa_collection_mode', mode.id)}
                    className={`rounded-xl border p-4 text-left transition ${
                      active
                        ? 'border-[#065F46] bg-emerald-50/60 ring-2 ring-[#065F46]/20'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        active ? 'bg-[#065F46] text-white' : 'bg-slate-100 text-slate-700'
                      }`}>
                        <Icon size={12} /> {mode.badge}
                      </span>
                    </div>
                    <p className="mt-3 text-sm font-bold text-[#0F172A]">{mode.title}</p>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600">{mode.description}</p>
                  </button>
                );
              })}
            </div>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
            <h2 className="text-lg font-bold text-[#0F172A]">
              2. School Bank Account {settings.mpesa_collection_mode === 'managed' ? '(Settlement Destination)' : '(Parent Instructions)'}
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              {settings.mpesa_collection_mode === 'managed'
                ? 'Somaa sends instant M-Pesa prompts to parents and settles collected fees directly to this official school bank account.'
                : 'Official school bank details shown to parents on fee statements and the parent portal for bank Paybill, EFT, or direct deposit payments.'}
            </p>
            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <label className="text-sm font-medium text-slate-700">
                Bank name
                <input className={fieldClass} value={settings.bank_name} onChange={(event) => update('bank_name', event.target.value)} placeholder="e.g. KCB Bank Kenya, Equity Bank, Co-operative Bank" maxLength={120} />
              </label>
              <label className="text-sm font-medium text-slate-700">
                Branch <span className="font-normal text-slate-500">(optional)</span>
                <input className={fieldClass} value={settings.bank_branch} onChange={(event) => update('bank_branch', event.target.value)} placeholder="e.g. Moi Avenue" maxLength={120} />
              </label>
              <label className="text-sm font-medium text-slate-700">
                Account name
                <input className={fieldClass} value={settings.bank_account_name} onChange={(event) => update('bank_account_name', event.target.value)} placeholder="Official school bank account title" maxLength={160} />
              </label>
              <label className="text-sm font-medium text-slate-700">
                Account number
                <input className={fieldClass} value={settings.bank_account_number} onChange={(event) => update('bank_account_number', event.target.value)} placeholder="e.g. 1102345678" maxLength={64} />
              </label>
              <label className="text-sm font-medium text-slate-700 sm:col-span-2">
                Bank M-Pesa Paybill <span className="font-normal text-slate-500">(optional; e.g. 522522 for KCB, 247247 for Equity, 400200 for Co-op)</span>
                <input className={fieldClass} value={settings.bank_paybill} onChange={(event) => update('bank_paybill', event.target.value)} inputMode="numeric" pattern="[0-9]{5,8}" maxLength={8} placeholder="e.g. 522522" />
              </label>
            </div>
          </section>

          {settings.mpesa_collection_mode === 'custom_daraja' && (
            <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
              <h2 className="text-lg font-bold text-[#0F172A]">3. Safaricom Daraja API Credentials</h2>
              <p className="mt-1 text-sm text-slate-500">Credentials are scoped to this school and never sent to the browser’s public configuration.</p>
              <div className="mt-5 grid gap-4 sm:grid-cols-2">
                <label className="text-sm font-medium text-slate-700">
                  Environment
                  <select className={fieldClass} value={settings.mpesa_env} onChange={(event) => update('mpesa_env', event.target.value as GatewaySettings['mpesa_env'])}>
                    <option value="sandbox">Sandbox</option>
                    <option value="production">Production</option>
                  </select>
                </label>
                <label className="text-sm font-medium text-slate-700">
                  Business type
                  <select className={fieldClass} value={settings.mpesa_business_type} onChange={(event) => update('mpesa_business_type', event.target.value as GatewaySettings['mpesa_business_type'])}>
                    <option value="paybill">Paybill</option>
                    <option value="till">Till</option>
                  </select>
                </label>
                <label className="text-sm font-medium text-slate-700">
                  Paybill / Till number
                  <input className={fieldClass} value={settings.mpesa_shortcode} onChange={(event) => update('mpesa_shortcode', event.target.value)} inputMode="numeric" pattern="[0-9]{5,8}" maxLength={8} placeholder="e.g. 1843058" />
                </label>
                {settings.mpesa_business_type === 'till' && (
                  <label className="text-sm font-medium text-slate-700">
                    Store / Head Office number <span className="font-normal text-slate-500">(Daraja shortcode)</span>
                    <input className={fieldClass} value={settings.mpesa_store_number} onChange={(event) => update('mpesa_store_number', event.target.value)} inputMode="numeric" pattern="[0-9]{5,8}" maxLength={8} placeholder="e.g. 1374702" />
                  </label>
                )}
                <label className="text-sm font-medium text-slate-700">
                  Passkey
                  <input className={fieldClass} type="password" autoComplete="new-password" value={settings.mpesa_passkey} onChange={(event) => update('mpesa_passkey', event.target.value)} />
                </label>
                <label className="text-sm font-medium text-slate-700">
                  Consumer key
                  <input className={fieldClass} type="password" autoComplete="new-password" value={settings.mpesa_consumer_key} onChange={(event) => update('mpesa_consumer_key', event.target.value)} />
                </label>
                <label className="text-sm font-medium text-slate-700">
                  Consumer secret
                  <input className={fieldClass} type="password" autoComplete="new-password" value={settings.mpesa_consumer_secret} onChange={(event) => update('mpesa_consumer_secret', event.target.value)} />
                </label>
              </div>
              <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-5">
                <button
                  type="button"
                  disabled={registering || settings.mpesa_business_type !== 'paybill' || !settings.mpesa_shortcode}
                  onClick={registerUrls}
                  className="inline-flex items-center gap-2 rounded-lg border border-[#065F46] px-4 py-2.5 text-sm font-semibold text-[#065F46] hover:bg-emerald-50 disabled:opacity-50"
                >
                  {registering ? <LoaderCircle size={16} className="animate-spin" /> : <CheckCircle2 size={16} />}
                  Register C2B URLs
                </button>
                <p className="text-xs text-slate-500">Save credentials first. C2B URL registration requires a Paybill and the worker HTTPS callback environment.</p>
              </div>
            </section>
          )}

          <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
            <h2 className="text-lg font-bold text-[#0F172A]">Africa&apos;s Talking SMS <span className="text-sm font-normal text-slate-500">(optional)</span></h2>
            <p className="mt-1 text-sm text-slate-500">Configure custom SMS receipts and fee arrears reminders, or leave blank to use Somaa’s default SMS sender.</p>
            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <label className="text-sm font-medium text-slate-700">
                Username
                <input className={fieldClass} value={settings.at_username} onChange={(event) => update('at_username', event.target.value)} maxLength={120} />
              </label>
              <label className="text-sm font-medium text-slate-700">
                API key
                <input className={fieldClass} type="password" autoComplete="new-password" value={settings.at_api_key} onChange={(event) => update('at_api_key', event.target.value)} />
              </label>
              <label className="text-sm font-medium text-slate-700 sm:col-span-2">
                Sender ID <span className="font-normal text-slate-500">(optional; use an approved sender ID)</span>
                <input className={fieldClass} value={settings.at_sender_id} onChange={(event) => update('at_sender_id', event.target.value)} maxLength={20} />
              </label>
            </div>
          </section>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-lg bg-[#065F46] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#054d39] disabled:opacity-50"
            >
              {saving ? <LoaderCircle size={16} className="animate-spin" /> : <Save size={16} />}
              Save gateway settings
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
