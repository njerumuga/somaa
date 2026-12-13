'use client';

import { Check, Copy, ExternalLink, Globe, ImagePlus, LoaderCircle, Save, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type ChangeEvent } from 'react';
import {
  defaultWebsiteConfig,
  galleryCategories,
  type GalleryCategory,
  type WebsiteConfig,
  type WebsiteGalleryItem,
} from '../../../lib/website-schema';
import { createBrowserSupabaseClient } from '../../../lib/supabase-browser';

type ThemeColors = { primary: string; secondary: string; accent: string };
type WebsiteSettings = {
  id: string;
  name: string;
  slug: string;
  county: string;
  website_sections: Record<string, boolean>;
  theme_colors: ThemeColors;
  website_config: WebsiteConfig;
};
type InquiryStatus = 'new' | 'contacted' | 'admitted' | 'archived';
interface Inquiry {
  id: string;
  parent_name: string;
  parent_phone: string;
  parent_email: string | null;
  student_name: string;
  grade_applying_for: string;
  message: string;
  status: InquiryStatus;
  created_at: string;
}

const tabs = [
  'Brand & Hero',
  'Principal & About',
  'Academics & Admissions',
  'Photo Gallery',
  'Contact & Map',
  'Inquiries',
] as const;
type Tab = (typeof tabs)[number];
const defaultSections = {
  hero: true,
  principal_welcome: true,
  term_dates: true,
  gallery: true,
  fee_downloads: true,
  admissions: true,
};
const defaultColors: ThemeColors = {
  primary: '#065F46',
  secondary: '#0F172A',
  accent: '#D97706',
};
const fieldClass =
  'mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-[#065F46] focus:ring-2 focus:ring-emerald-100';
const labelClass = 'block text-sm font-medium text-slate-700';
type TextConfigField =
  | 'motto'
  | 'tagline'
  | 'about_summary'
  | 'vision'
  | 'mission'
  | 'principal_name'
  | 'principal_title'
  | 'principal_welcome'
  | 'kcpe_mean'
  | 'term_dates'
  | 'admissions_note'
  | 'phone'
  | 'whatsapp'
  | 'email'
  | 'physical_address'
  | 'po_box'
  | 'google_maps_embed_url'
  | 'facebook_url'
  | 'instagram_url'
  | 'youtube_url';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function readSettings(result: Record<string, unknown>): WebsiteSettings {
  return {
    id: String(result.id),
    name: String(result.name),
    slug: String(result.slug),
    county: typeof result.county === 'string' ? result.county : '',
    website_sections: {
      ...defaultSections,
      ...(isRecord(result.website_sections) ? result.website_sections as Record<string, boolean> : {}),
    },
    theme_colors: {
      ...defaultColors,
      ...(isRecord(result.theme_colors) ? result.theme_colors as Partial<ThemeColors> : {}),
    },
    website_config: isRecord(result.website_config)
      ? { ...defaultWebsiteConfig, ...result.website_config } as WebsiteConfig
      : { ...defaultWebsiteConfig },
  };
}

function TextField({
  label,
  value,
  onChange,
  maxLength,
  placeholder,
  multiline = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  maxLength?: number;
  placeholder?: string;
  multiline?: boolean;
}) {
  return (
    <label className={labelClass}>
      {label}
      {multiline ? (
        <textarea
          className={`${fieldClass} resize-y`}
          rows={4}
          maxLength={maxLength}
          value={value}
          placeholder={placeholder}
          onChange={(event) => onChange(event.target.value)}
        />
      ) : (
        <input
          className={fieldClass}
          maxLength={maxLength}
          value={value}
          placeholder={placeholder}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </label>
  );
}

export default function WebsiteBuilderPage() {
  const [settings, setSettings] = useState<WebsiteSettings | null>(null);
  const [activeTab, setActiveTab] = useState<Tab>('Brand & Hero');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [previewSrc, setPreviewSrc] = useState('');
  const [galleryCategory, setGalleryCategory] = useState<GalleryCategory>('Campus');
  const [inquiries, setInquiries] = useState<Inquiry[]>([]);
  const [inquiriesLoading, setInquiriesLoading] = useState(false);
  const [busyInquiry, setBusyInquiry] = useState('');

  const loadSettings = useCallback(async () => {
    const response = await fetch('/api/dashboard/website');
    const result: unknown = await response.json();
    if (!response.ok) {
      throw new Error(isRecord(result) && typeof result.error === 'string' ? result.error : 'Could not load website settings.');
    }
    if (!isRecord(result)) throw new Error('Website settings response was invalid.');
    return readSettings(result);
  }, []);

  useEffect(() => {
    let active = true;
    loadSettings()
      .then((loaded) => {
        if (active) setSettings(loaded);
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
  }, [loadSettings]);

  useEffect(() => {
    if (!settings) return;
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams({
        preview: '1',
        draft: JSON.stringify({
          website_config: settings.website_config,
          county: settings.county,
          website_sections: settings.website_sections,
          theme_colors: settings.theme_colors,
        }),
      });
      setPreviewSrc(`/sites/${encodeURIComponent(settings.slug)}?${params.toString()}`);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [settings]);

  const updateConfig = useCallback(
    <K extends keyof WebsiteConfig>(field: K, value: WebsiteConfig[K]) => {
      setSettings((current) =>
        current
          ? {
              ...current,
              website_config: { ...current.website_config, [field]: value },
            }
          : current,
      );
      setMessage('');
    },
    [],
  );
  const updateTextConfig = useCallback((field: TextConfigField, value: string) => {
    setSettings((current) =>
      current
        ? {
            ...current,
            website_config: { ...current.website_config, [field]: value } as WebsiteConfig,
          }
        : current,
    );
    setMessage('');
  }, []);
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

  async function uploadMedia(file: File, folder: string) {
    if (!settings) throw new Error('School settings are not loaded.');
    if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type)) {
      throw new Error('Choose a JPEG, PNG, WebP, or GIF image.');
    }
    if (file.size > 5 * 1024 * 1024) throw new Error('Each image must be 5 MB or smaller.');
    const extension = file.name.split('.').pop()?.toLowerCase() || 'jpg';
    const path = `${settings.id}/${folder}/${Date.now()}-${crypto.randomUUID()}.${extension}`;
    const supabase = createBrowserSupabaseClient();
    const { error: uploadError } = await supabase.storage
      .from('school-media')
      .upload(path, file, { contentType: file.type, upsert: false });
    if (uploadError) throw new Error(uploadError.message);
    return supabase.storage.from('school-media').getPublicUrl(path).data.publicUrl;
  }

  async function handleSingleImage(
    event: ChangeEvent<HTMLInputElement>,
    field: 'logo_url' | 'hero_image_url' | 'principal_photo_url',
  ) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setUploading(true);
    setError('');
    setMessage('');
    try {
      const url = await uploadMedia(file, field.replace('_url', ''));
      updateConfig(field, url);
    } catch (uploadError: unknown) {
      setError(uploadError instanceof Error ? uploadError.message : 'Could not upload this image.');
    } finally {
      setUploading(false);
    }
  }

  async function handleGalleryFiles(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (!files.length) return;
    setUploading(true);
    setError('');
    setMessage('');
    try {
      const newItems: WebsiteGalleryItem[] = [];
      for (const file of files) {
        const url = await uploadMedia(file, 'gallery');
        newItems.push({
          id: crypto.randomUUID(),
          url,
          caption: file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' '),
          category: galleryCategory,
        });
      }
      updateConfig('gallery', [...(settings?.website_config.gallery ?? []), ...newItems]);
    } catch (uploadError: unknown) {
      setError(uploadError instanceof Error ? uploadError.message : 'Could not upload gallery images.');
    } finally {
      setUploading(false);
    }
  }

  function updateGalleryItem(id: string, updates: Partial<WebsiteGalleryItem>) {
    updateConfig(
      'gallery',
      (settings?.website_config.gallery ?? []).map((item) =>
        item.id === id ? { ...item, ...updates } : item,
      ),
    );
  }

  async function loadInquiries() {
    setInquiriesLoading(true);
    setError('');
    try {
      const response = await fetch('/api/dashboard/website/inquiries');
      const result: unknown = await response.json();
      if (!response.ok) {
        throw new Error(isRecord(result) && typeof result.error === 'string' ? result.error : 'Could not load inquiries.');
      }
      if (!isRecord(result) || !Array.isArray(result.inquiries)) throw new Error('Inquiry response was invalid.');
      setInquiries(result.inquiries as Inquiry[]);
    } catch (loadError: unknown) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load inquiries.');
    } finally {
      setInquiriesLoading(false);
    }
  }

  async function setInquiryStatus(id: string, status: InquiryStatus) {
    setBusyInquiry(id);
    setError('');
    try {
      const response = await fetch(`/api/dashboard/website/inquiries/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      const result: unknown = await response.json();
      if (!response.ok) {
        throw new Error(isRecord(result) && typeof result.error === 'string' ? result.error : 'Could not update inquiry.');
      }
      setInquiries((current) => current.map((inquiry) => inquiry.id === id ? { ...inquiry, status } : inquiry));
    } catch (updateError: unknown) {
      setError(updateError instanceof Error ? updateError.message : 'Could not update inquiry.');
    } finally {
      setBusyInquiry('');
    }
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
          website_config: settings.website_config,
          county: settings.county,
        }),
      });
      const result: unknown = await response.json();
      if (!response.ok) {
        throw new Error(isRecord(result) && typeof result.error === 'string' ? result.error : 'Could not save your website.');
      }
      if (!isRecord(result)) throw new Error('Website settings response was invalid.');
      setSettings(readSettings(result));
      setMessage('Your website settings are saved.');
    } catch (saveError: unknown) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save your website.');
    } finally {
      setSaving(false);
    }
  }

  function changeTab(tab: Tab) {
    setActiveTab(tab);
    if (tab === 'Inquiries' && inquiries.length === 0) void loadInquiries();
  }

  const previewLink = useMemo(() => previewSrc || '#preview', [previewSrc]);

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

  const config = settings.website_config;
  const setText = (key: TextConfigField) => (value: string) => updateTextConfig(key, value);
  const rootDomain = (process.env.NEXT_PUBLIC_ROOT_DOMAIN || 'somaa.sokohubonline.co.ke')
    .toLowerCase()
    .replace(/\.$/, '');
  const cleanSubdomainUrl = `https://${settings.slug}.${rootDomain}`;
  const cleanDirectUrl = `https://${rootDomain}/sites/${encodeURIComponent(settings.slug)}`;

  function copySchoolUrl(url: string) {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(url);
      setMessage(`Copied live website link: ${url}`);
    }
  }

  return (
    <div className="mx-auto max-w-7xl">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-semibold text-[#D97706]">PUBLIC SCHOOL SITE</p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-[#0F172A]">Website Builder</h1>
          <p className="mt-2 text-sm text-slate-600">
            Build the official school profile, admissions and contact portal for {settings.name}.
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <a href={previewLink} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">
            Preview live site <ExternalLink size={16} />
          </a>
          <button onClick={saveSettings} disabled={saving} className="inline-flex items-center gap-2 rounded-lg bg-[#065F46] px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60">
            {saving ? <LoaderCircle className="animate-spin" size={16} /> : <Save size={16} />}
            {saving ? 'Saving…' : 'Save changes'}
          </button>
        </div>
      </div>
      {error && <p role="alert" className="mt-5 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {message && <p role="status" className="mt-5 flex items-center gap-2 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800"><Check size={16} /> {message}</p>}

      <div className="mt-5 grid gap-4 rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 lg:grid-cols-12 lg:items-center">
        <div className="lg:col-span-7">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-[#065F46]">
            <Globe size={14} /> Published School Website &amp; Parent Link
          </div>
          <p className="mt-1 text-xs text-slate-600">
            Share this official link with parents on WhatsApp, flyers, and fee structures. Google automatically indexes your school by name and county.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <code className="rounded-lg border border-emerald-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800">
              {cleanDirectUrl}
            </code>
            <button
              type="button"
              onClick={() => copySchoolUrl(cleanDirectUrl)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Copy size={13} /> Copy Link
            </button>
            <a
              href={cleanDirectUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#065F46] px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
            >
              Open Live Site <ExternalLink size={13} />
            </a>
          </div>
          <p className="mt-2 text-[11px] text-slate-500">
            Subdomain address: <span className="font-mono font-semibold text-slate-700">{cleanSubdomainUrl}</span>
          </p>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-3.5 shadow-xs lg:col-span-5">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Google Search Preview
          </p>
          <p className="mt-1 truncate text-[11px] text-slate-500">{cleanSubdomainUrl}</p>
          <p className="mt-0.5 truncate text-sm font-semibold text-blue-700">
            {settings.name} — Official School Website ({settings.county ? `${settings.county}, Kenya` : 'Kenya'})
          </p>
          <p className="mt-1 line-clamp-2 text-xs text-slate-600">
            {config.about_summary || config.tagline || config.motto || `Official website for ${settings.name}. View admissions, term dates, fee structures, and parent updates.`}
          </p>
        </div>
      </div>

      <div className="mt-7 border-b border-slate-200">
        <div className="-mb-px flex gap-2 overflow-x-auto" role="tablist" aria-label="Website settings">
          {tabs.map((tab) => (
            <button key={tab} role="tab" aria-selected={activeTab === tab} onClick={() => changeTab(tab)} className={`whitespace-nowrap border-b-2 px-3 py-3 text-sm font-semibold ${activeTab === tab ? 'border-[#065F46] text-[#065F46]' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>
              {tab}
            </button>
          ))}
        </div>
      </div>

      {activeTab === 'Brand & Hero' && (
        <section className="mt-6 grid gap-6 lg:grid-cols-2">
          <div className="space-y-5 rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
            <h2 className="font-bold text-[#0F172A]">School identity</h2>
            <p className="text-sm text-slate-600">Your crest and motto appear across the public portal.</p>
            <SectionToggle label="Show hero banner" checked={settings.website_sections.hero !== false} onChange={() => toggleSection('hero')} />
            <div className="grid gap-4 sm:grid-cols-2">
              <ImageUpload label="School logo / crest" value={config.logo_url} uploading={uploading} onChange={(event) => void handleSingleImage(event, 'logo_url')} />
              <ImageUpload label="Hero campus photo" value={config.hero_image_url} uploading={uploading} onChange={(event) => void handleSingleImage(event, 'hero_image_url')} />
            </div>
            <TextField label="School motto" value={config.motto} maxLength={300} onChange={setText('motto')} placeholder="Knowledge, character and service" />
            <TextField label="Homepage tagline" value={config.tagline} maxLength={300} onChange={setText('tagline')} multiline />
            <div>
              <h3 className="text-sm font-semibold text-slate-700">School theme colors</h3>
              <div className="mt-3 grid gap-3 sm:grid-cols-3">
                {(['primary', 'secondary', 'accent'] as const).map((key) => (
                  <label key={key} className={labelClass}>
                    {key[0].toUpperCase() + key.slice(1)}
                    <input type="color" value={settings.theme_colors[key]} onChange={(event) => setSettings({ ...settings, theme_colors: { ...settings.theme_colors, [key]: event.target.value } })} className="mt-2 h-10 w-full cursor-pointer rounded border border-slate-200 bg-white p-1" />
                  </label>
                ))}
              </div>
            </div>
          </div>
          <PreviewCard name={settings.name} src={previewSrc} />
        </section>
      )}

      {activeTab === 'Principal & About' && (
        <section className="mt-6 grid gap-6 lg:grid-cols-[1fr_0.8fr]">
          <div className="space-y-5 rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
            <h2 className="font-bold text-[#0F172A]">Principal&apos;s desk</h2>
            <SectionToggle label="Show leadership and about section" checked={settings.website_sections.principal_welcome !== false} onChange={() => toggleSection('principal_welcome')} />
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField label="Principal's name" value={config.principal_name} maxLength={120} onChange={setText('principal_name')} />
              <TextField label="Title" value={config.principal_title} maxLength={120} onChange={setText('principal_title')} placeholder="Principal" />
            </div>
            <ImageUpload label="Principal portrait" value={config.principal_photo_url} uploading={uploading} onChange={(event) => void handleSingleImage(event, 'principal_photo_url')} />
            <TextField label="Welcome message" value={config.principal_welcome} maxLength={5000} onChange={setText('principal_welcome')} multiline />
            <TextField label="Who we are" value={config.about_summary} maxLength={3000} onChange={setText('about_summary')} multiline />
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField label="Vision" value={config.vision} maxLength={1500} onChange={setText('vision')} multiline />
              <TextField label="Mission" value={config.mission} maxLength={1500} onChange={setText('mission')} multiline />
            </div>
          </div>
          <PreviewCard name={settings.name} src={previewSrc} />
        </section>
      )}

      {activeTab === 'Academics & Admissions' && (
        <section className="mt-6 space-y-6">
          <div className="grid gap-5 rounded-xl border border-slate-200 bg-white p-5 sm:grid-cols-2 lg:grid-cols-4">
            <NumberField label="Learners" value={config.students} onChange={(value) => updateConfig('students', value)} />
            <NumberField label="Teachers" value={config.teachers} onChange={(value) => updateConfig('teachers', value)} />
            <TextField label="KCPE mean / academic highlight" value={config.kcpe_mean} maxLength={40} onChange={setText('kcpe_mean')} placeholder="e.g. 365 points" />
            <NumberField label="Years of excellence" value={config.years_of_excellence} onChange={(value) => updateConfig('years_of_excellence', value)} />
          </div>
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-bold text-[#0F172A]">CBC learning programmes</h2>
                <button onClick={() => updateConfig('programs', [...config.programs, { title: '', grades: '', description: '' }])} className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700">Add programme</button>
              </div>
              {config.programs.map((program, index) => (
                <div key={`${index}-${program.title}`} className="space-y-3 rounded-lg bg-slate-50 p-4">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <TextField label="Programme" value={program.title} maxLength={100} onChange={(title) => updateConfig('programs', config.programs.map((item, i) => i === index ? { ...item, title } : item))} />
                    <TextField label="Grades" value={program.grades} maxLength={120} onChange={(grades) => updateConfig('programs', config.programs.map((item, i) => i === index ? { ...item, grades } : item))} />
                  </div>
                  <TextField label="Description" value={program.description} maxLength={1000} onChange={(description) => updateConfig('programs', config.programs.map((item, i) => i === index ? { ...item, description } : item))} multiline />
                  <button onClick={() => updateConfig('programs', config.programs.filter((_, i) => i !== index))} className="text-xs font-semibold text-red-700">Remove programme</button>
                </div>
              ))}
            </div>
            <div className="space-y-5 rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
              <h2 className="font-bold text-[#0F172A]">Co-curricular and admissions</h2>
              <SectionToggle label="Show term dates" checked={settings.website_sections.term_dates !== false} onChange={() => toggleSection('term_dates')} />
              <SectionToggle label="Show online admissions inquiry" checked={settings.website_sections.admissions !== false} onChange={() => toggleSection('admissions')} />
              <SectionToggle label="Show fee payment widget" checked={settings.website_sections.fee_downloads !== false} onChange={() => toggleSection('fee_downloads')} />
              <TextField label="Clubs and activities (one per line)" value={config.clubs.join('\n')} maxLength={3000} onChange={(value) => updateConfig('clubs', value.split('\n').map((club) => club.trim()).filter(Boolean).slice(0, 50))} multiline />
              <TextField label="Term dates and academic calendar" value={config.term_dates} maxLength={3000} onChange={setText('term_dates')} multiline placeholder="Term 1: January – April&#10;Term 2: May – August&#10;Term 3: September – December" />
              <label className="flex items-center gap-3 text-sm font-semibold text-slate-700">
                <input type="checkbox" checked={config.admissions_open} onChange={(event) => updateConfig('admissions_open', event.target.checked)} className="h-4 w-4 accent-[#065F46]" />
                Admissions currently open
              </label>
              <TextField label="Admissions note" value={config.admissions_note} maxLength={1000} onChange={setText('admissions_note')} multiline />
            </div>
          </div>
        </section>
      )}

      {activeTab === 'Photo Gallery' && (
        <section className="mt-6 rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
          <h2 className="font-bold text-[#0F172A]">School photo gallery</h2>
          <SectionToggle label="Show photo gallery on public site" checked={settings.website_sections.gallery !== false} onChange={() => toggleSection('gallery')} />
          <p className="mt-1 text-sm text-slate-600">Upload JPEG, PNG, WebP or GIF photos up to 5 MB each.</p>
          <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-end">
            <label className={labelClass}>
              Category
              <select value={galleryCategory} onChange={(event) => setGalleryCategory(event.target.value as GalleryCategory)} className={fieldClass}>
                {galleryCategories.map((category) => <option key={category}>{category}</option>)}
              </select>
            </label>
            <label className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#065F46] px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800">
              {uploading ? <LoaderCircle size={16} className="animate-spin" /> : <ImagePlus size={16} />}
              {uploading ? 'Uploading…' : 'Upload photos'}
              <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" multiple disabled={uploading} onChange={(event) => void handleGalleryFiles(event)} className="sr-only" />
            </label>
          </div>
          {config.gallery.length === 0 ? (
            <div className="mt-6 rounded-xl border border-dashed border-slate-300 p-10 text-center text-sm text-slate-500">No gallery photos uploaded yet.</div>
          ) : (
            <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {config.gallery.map((item) => (
                <article key={item.id} className="overflow-hidden rounded-xl border border-slate-200">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={item.url} alt={item.caption || ''} className="h-48 w-full object-cover" />
                  <div className="space-y-3 p-4">
                    <TextField label="Caption" value={item.caption} maxLength={240} onChange={(caption) => updateGalleryItem(item.id, { caption })} />
                    <label className={labelClass}>Category
                      <select value={item.category} onChange={(event) => updateGalleryItem(item.id, { category: event.target.value as GalleryCategory })} className={fieldClass}>
                        {galleryCategories.map((category) => <option key={category}>{category}</option>)}
                      </select>
                    </label>
                    <button onClick={() => updateConfig('gallery', config.gallery.filter((photo) => photo.id !== item.id))} className="inline-flex items-center gap-1 text-xs font-semibold text-red-700"><Trash2 size={14} /> Remove from gallery</button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {activeTab === 'Contact & Map' && (
        <section className="mt-6 grid gap-6 lg:grid-cols-2">
          <div className="space-y-5 rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
            <h2 className="font-bold text-[#0F172A]">Contact information</h2>
            <TextField label="County" value={settings.county} maxLength={80} onChange={(county) => setSettings({ ...settings, county })} placeholder="e.g. Kiambu" />
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField label="Phone" value={config.phone} maxLength={40} onChange={setText('phone')} placeholder="+254 7XX XXX XXX" />
              <TextField label="WhatsApp number" value={config.whatsapp} maxLength={40} onChange={setText('whatsapp')} placeholder="+254 7XX XXX XXX" />
              <TextField label="Email" value={config.email} maxLength={254} onChange={setText('email')} placeholder="office@school.ac.ke" />
              <TextField label="P.O. Box" value={config.po_box} maxLength={120} onChange={setText('po_box')} />
            </div>
            <TextField label="Physical address" value={config.physical_address} maxLength={300} onChange={setText('physical_address')} multiline />
            <TextField label="Google Maps embed URL" value={config.google_maps_embed_url} maxLength={2048} onChange={setText('google_maps_embed_url')} placeholder="https://www.google.com/maps/embed?pb=…" />
          </div>
          <div className="space-y-5 rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
            <h2 className="font-bold text-[#0F172A]">Social channels</h2>
            <TextField label="Facebook page URL" value={config.facebook_url} maxLength={2048} onChange={setText('facebook_url')} />
            <TextField label="Instagram profile URL" value={config.instagram_url} maxLength={2048} onChange={setText('instagram_url')} />
            <TextField label="YouTube channel URL" value={config.youtube_url} maxLength={2048} onChange={setText('youtube_url')} />
            <p className="text-xs leading-5 text-slate-500">Use full HTTPS links. Contact details also appear on your public admissions section.</p>
          </div>
        </section>
      )}

      {activeTab === 'Inquiries' && (
        <section className="mt-6">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-xl font-bold text-[#0F172A]">Website admission inquiries</h2>
              <p className="mt-1 text-sm text-slate-600">Messages sent by prospective parents through your public school portal.</p>
            </div>
            <button onClick={() => void loadInquiries()} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700">Refresh</button>
          </div>
          {inquiriesLoading ? (
            <div className="mt-10 flex justify-center gap-2 text-sm text-slate-500"><LoaderCircle size={18} className="animate-spin" /> Loading inquiries…</div>
          ) : inquiries.length === 0 ? (
            <div className="mt-5 rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">No website inquiries received yet.</div>
          ) : (
            <div className="mt-5 space-y-4">
              {inquiries.map((inquiry) => (
                <article key={inquiry.id} className="rounded-xl border border-slate-200 bg-white p-5">
                  <div className="flex flex-col gap-4 sm:flex-row sm:justify-between">
                    <div className="min-w-0">
                      <h3 className="font-bold text-[#0F172A]">{inquiry.student_name} · {inquiry.grade_applying_for}</h3>
                      <p className="mt-1 text-sm text-slate-600">Parent/guardian: {inquiry.parent_name} · <a className="font-medium text-[#065F46] hover:underline" href={`tel:${inquiry.parent_phone}`}>{inquiry.parent_phone}</a></p>
                      {inquiry.parent_email && <p className="mt-1 text-sm text-slate-600"><a className="hover:underline" href={`mailto:${inquiry.parent_email}`}>{inquiry.parent_email}</a></p>}
                      {inquiry.message && <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-slate-700">{inquiry.message}</p>}
                      <p className="mt-3 text-xs text-slate-500">Received {new Date(inquiry.created_at).toLocaleString('en-KE')}</p>
                    </div>
                    <label className={`${labelClass} shrink-0 sm:w-44`}>Status
                      <select disabled={busyInquiry === inquiry.id} value={inquiry.status} onChange={(event) => void setInquiryStatus(inquiry.id, event.target.value as InquiryStatus)} className={fieldClass}>
                        {(['new', 'contacted', 'admitted', 'archived'] as const).map((status) => <option key={status} value={status}>{status[0].toUpperCase() + status.slice(1)}</option>)}
                      </select>
                    </label>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      <p className="mt-7 text-xs leading-5 text-slate-500">
        Public school site: <a className="font-medium text-[#065F46] underline" href={previewLink} target="_blank" rel="noreferrer">/sites/{settings.slug}</a>. The preview shows unsaved edits; save to publish them.
      </p>
    </div>
  );
}

function ImageUpload({
  label,
  value,
  uploading,
  onChange,
}: {
  label: string;
  value: string;
  uploading: boolean;
  onChange: (event: ChangeEvent<HTMLInputElement>) => void;
}) {
  return (
    <div className="space-y-2">
      <p className={labelClass}>{label}</p>
      {value && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={value} alt="" className="h-32 w-full rounded-lg border border-slate-200 object-cover" />
      )}
      <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">
        {uploading ? <LoaderCircle size={14} className="animate-spin" /> : <ImagePlus size={14} />}
        {value ? 'Replace image' : 'Upload image'}
        <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" disabled={uploading} onChange={onChange} className="sr-only" />
      </label>
    </div>
  );
}

function NumberField({ label, value, onChange }: { label: string; value: number; onChange: (value: number) => void }) {
  return (
    <label className={labelClass}>
      {label}
      <input type="number" min={0} value={value} onChange={(event) => onChange(Number(event.target.value) || 0)} className={fieldClass} />
    </label>
  );
}

function SectionToggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: () => void }) {
  return (
    <label className="flex items-center gap-3 text-sm font-medium text-slate-700">
      <input type="checkbox" checked={checked} onChange={onChange} className="h-4 w-4 accent-[#065F46]" />
      {label}
    </label>
  );
}

function PreviewCard({ name, src }: { name: string; src: string }) {
  return (
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
      <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
        <h2 className="text-sm font-bold text-[#0F172A]">Live preview</h2>
        <span className="text-xs text-slate-500">{name}</span>
      </div>
      <iframe title={`${name} public website preview`} src={src || undefined} className="h-[680px] w-full bg-white" />
    </section>
  );
}
