'use client';

import { Check, ExternalLink, LoaderCircle, Save } from 'lucide-react';
import { useEffect, useState } from 'react';

interface WebsiteSettings {
  name: string;
  slug: string;
  motto: string;
  principal_welcome: string;
  term_dates: string;
  county: string;
  website_sections: Record<string, boolean>;
  theme_colors: { primary: string; secondary: string; accent: string };
}

const sectionLabels: Record<string, string> = {
  hero: 'Hero',
  principal_welcome: "Principal's welcome",
  term_dates: 'Term dates',
  gallery: 'Gallery',
  fee_downloads: 'Fee downloads',
  admissions: 'Admissions',
};

const defaultSections = {
  hero: true,
  principal_welcome: true,
  term_dates: true,
  gallery: true,
  fee_downloads: true,
  admissions: true,
};
const defaultColors = { primary: '#065F46', secondary: '#0F172A', accent: '#D97706' };

export default function WebsiteBuilderPage() {
  const [settings, setSettings] = useState<WebsiteSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [previewSrc, setPreviewSrc] = useState('');

  useEffect(() => {
    let active = true;
    fetch('/api/dashboard/website')
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Could not load website settings.');
        if (active) {
          setSettings({
            name: result.name,
            slug: result.slug,
            motto: result.motto ?? '',
            principal_welcome: result.principal_welcome ?? '',
            term_dates: result.term_dates ?? '',
            county: result.county ?? '',
            website_sections: { ...defaultSections, ...result.website_sections },
            theme_colors: { ...defaultColors, ...result.theme_colors },
          });
        }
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

  useEffect(() => {
    if (!settings) return;
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams({
        preview: '1',
        draft: JSON.stringify({
          motto: settings.motto,
          principal_welcome: settings.principal_welcome,
          term_dates: settings.term_dates,
          county: settings.county,
          website_sections: settings.website_sections,
          theme_colors: settings.theme_colors,
        }),
      });
      setPreviewSrc(`/sites/${encodeURIComponent(settings.slug)}?${params.toString()}`);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [settings]);

  function toggleSection(section: string) {
    setSettings((current) =>
      current
        ? {
            ...current,
            website_sections: {
              ...current.website_sections,
              [section]: !current.website_sections[section],
            },
          }
        : current,
    );
    setMessage('');
  }

  function updateColor(color: keyof WebsiteSettings['theme_colors'], value: string) {
    setSettings((current) =>
      current ? { ...current, theme_colors: { ...current.theme_colors, [color]: value } } : current,
    );
    setMessage('');
  }

  function updateCopy(field: 'motto' | 'principal_welcome' | 'term_dates' | 'county', value: string) {
    setSettings((current) => (current ? { ...current, [field]: value } : current));
    setMessage('');
  }

  async function saveSettings() {
    if (!settings) return;
    setSaving(true);
    setError('');
    setMessage('');
    try {
      const response = await fetch('/api/dashboard/website', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          website_sections: settings.website_sections,
          theme_colors: settings.theme_colors,
          motto: settings.motto,
          principal_welcome: settings.principal_welcome,
          term_dates: settings.term_dates,
          county: settings.county,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not save your website.');
      setSettings({
        name: result.name,
        slug: result.slug,
        motto: result.motto ?? '',
        principal_welcome: result.principal_welcome ?? '',
        term_dates: result.term_dates ?? '',
        county: result.county ?? '',
        website_sections: { ...defaultSections, ...result.website_sections },
        theme_colors: { ...defaultColors, ...result.theme_colors },
      });
      setMessage('Your website settings are saved.');
    } catch (saveError: unknown) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save your website.');
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-64 items-center justify-center text-sm text-slate-500">
        <LoaderCircle className="mr-2 animate-spin" size={18} /> Loading website settings…
      </div>
    );
  }

  if (!settings) {
    return (
      <div className="mx-auto max-w-3xl">
        <h1 className="text-2xl font-bold text-[#0F172A]">Website Builder</h1>
        <p role="alert" className="mt-4 rounded-lg bg-red-50 p-4 text-sm text-red-700">
          {error || 'Could not load website settings.'}
        </p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-semibold text-[#D97706]">PUBLIC SCHOOL SITE</p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-[#0F172A]">Website Builder</h1>
          <p className="mt-2 text-sm text-slate-600">
            Customize the sections and colors families see on your school website.
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <a
            href={previewSrc || '#preview'}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            Preview live site <ExternalLink size={16} />
          </a>
          <button
            onClick={saveSettings}
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-lg bg-[#065F46] px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
          >
            {saving ? <LoaderCircle className="animate-spin" size={16} /> : <Save size={16} />}
            {saving ? 'Saving…' : 'Save changes'}
          </button>
        </div>
      </div>

      {error && (
        <p role="alert" className="mt-5 rounded-lg bg-red-50 p-3 text-sm text-red-700">
          {error}
        </p>
      )}
      {message && (
        <p role="status" className="mt-5 flex items-center gap-2 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">
          <Check size={16} /> {message}
        </p>
      )}

      <div className="mt-7 grid gap-6 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
        <div className="space-y-6">
          <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
            <h2 className="font-bold text-[#0F172A]">Homepage sections</h2>
            <p className="mt-1 text-sm text-slate-600">Choose what appears on {settings.name}&apos;s site.</p>
            <div className="mt-4 divide-y divide-slate-100">
              {Object.entries(sectionLabels).map(([key, label]) => (
                <label key={key} className="flex cursor-pointer items-center justify-between gap-4 py-3">
                  <span className="text-sm font-medium text-slate-700">{label}</span>
                  <input
                    type="checkbox"
                    checked={Boolean(settings.website_sections[key])}
                    onChange={() => toggleSection(key)}
                    className="h-4 w-4 rounded border-slate-300 accent-[#065F46] focus:ring-[#065F46]"
                  />
                </label>
              ))}
            </div>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
            <h2 className="font-bold text-[#0F172A]">School website content</h2>
            <p className="mt-1 text-sm text-slate-600">
              This copy appears in the corresponding public-site sections.
            </p>
            <div className="mt-4 space-y-4">
              <label className="block text-sm font-medium text-slate-700">
                County
                <input
                  maxLength={80}
                  value={settings.county}
                  onChange={(event) => updateCopy('county', event.target.value)}
                  className="mt-2 block w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-[#065F46] focus:ring-2 focus:ring-emerald-100"
                />
              </label>
              <label className="block text-sm font-medium text-slate-700">
                School motto
                <input
                  maxLength={300}
                  value={settings.motto}
                  onChange={(event) => updateCopy('motto', event.target.value)}
                  className="mt-2 block w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-[#065F46] focus:ring-2 focus:ring-emerald-100"
                />
              </label>
              <label className="block text-sm font-medium text-slate-700">
                Principal&apos;s welcome
                <textarea
                  maxLength={5000}
                  rows={5}
                  value={settings.principal_welcome}
                  onChange={(event) => updateCopy('principal_welcome', event.target.value)}
                  className="mt-2 block w-full resize-y rounded-lg border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-[#065F46] focus:ring-2 focus:ring-emerald-100"
                />
              </label>
              <label className="block text-sm font-medium text-slate-700">
                Term dates and academic calendar
                <textarea
                  maxLength={2000}
                  rows={4}
                  value={settings.term_dates}
                  onChange={(event) => updateCopy('term_dates', event.target.value)}
                  placeholder="Term 1: January – April&#10;Term 2: May – August&#10;Term 3: September – December"
                  className="mt-2 block w-full resize-y rounded-lg border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-[#065F46] focus:ring-2 focus:ring-emerald-100"
                />
              </label>
            </div>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
            <h2 className="font-bold text-[#0F172A]">School theme colors</h2>
            <p className="mt-1 text-sm text-slate-600">Set the colors used across your public site.</p>
            <div className="mt-4 grid gap-4 sm:grid-cols-3">
              {([
                ['primary', 'Primary'],
                ['secondary', 'Secondary'],
                ['accent', 'Accent'],
              ] as const).map(([key, label]) => (
                <label key={key} className="block text-sm font-medium text-slate-700">
                  {label}
                  <div className="mt-2 flex items-center gap-2 rounded-lg border border-slate-200 p-2">
                    <input
                      type="color"
                      aria-label={`${label} color`}
                      value={settings.theme_colors[key]}
                      onChange={(event) => updateColor(key, event.target.value)}
                      className="h-9 w-10 cursor-pointer rounded border-0 bg-transparent p-0"
                    />
                    <span className="font-mono text-xs uppercase text-slate-600">
                      {settings.theme_colors[key]}
                    </span>
                  </div>
                </label>
              ))}
            </div>
          </section>

          <p className="text-xs leading-5 text-slate-500">
            Your live site address is{' '}
            <a className="font-medium text-[#065F46] underline" href={previewSrc || '#preview'} target="_blank" rel="noreferrer">
              /sites/{settings.slug}
            </a>
            . The preview shows unsaved edits; save to publish them to the public site.
          </p>
        </div>

        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
            <h2 className="text-sm font-bold text-[#0F172A]">Live preview</h2>
            <span className="text-xs text-slate-500">Public website</span>
          </div>
          <iframe
            title={`${settings.name} public website preview`}
            id="preview"
            src={previewSrc || undefined}
            className="h-[620px] w-full bg-white"
          />
        </section>
      </div>
    </div>
  );
}
