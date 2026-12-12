'use client';

import {
  ArrowDown,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  GraduationCap,
  LoaderCircle,
  MapPin,
  Menu,
  Phone,
  School,
  Users,
  X,
} from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { createBrowserSupabaseClient } from '../../../lib/supabase-browser';
import {
  galleryCategories,
  type GalleryCategory,
  type WebsiteConfig,
  type WebsiteGalleryItem,
} from '../../../lib/website-schema';
import { PublicFeePaymentWidget, type PublicCollectionDetails } from './public-fee-payment-widget';

const rootDomain = process.env.NEXT_PUBLIC_ROOT_DOMAIN || 'somaa.sokohubonline.co.ke';
const portalLoginHref = rootDomain === 'localhost' ? '/login' : `https://${rootDomain}/login`;

interface PublicSchool {
  id: string;
  name: string;
  slug: string;
  county: string;
  config: WebsiteConfig;
  sections: {
    hero?: boolean;
    principal_welcome?: boolean;
    term_dates?: boolean;
    gallery?: boolean;
    fee_downloads?: boolean;
    admissions?: boolean;
  };
  theme: { primary: string; secondary: string; accent: string };
  canUseAdmissions: boolean;
  canUseMpesa: boolean;
  canUseTransport: boolean;
  admissionNumber: string;
  availableGrades?: string[];
  collection?: PublicCollectionDetails;
}

function safeHttpsUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.toString() : '';
  } catch {
    return '';
  }
}

function safeMapsEmbedUrl(value: string) {
  const safeUrl = safeHttpsUrl(value);
  if (!safeUrl) return '';
  const url = new URL(safeUrl);
  return ['www.google.com', 'maps.google.com'].includes(url.hostname)
    && url.pathname.includes('/maps')
    && (url.pathname.includes('/embed') || url.searchParams.has('output'))
    ? safeUrl
    : '';
}

function displayPhone(phone: string) {
  return phone.trim();
}

export function PublicSchoolSite({ school }: { school: PublicSchool }) {
  const { config, theme } = school;
  const [activeCategory, setActiveCategory] = useState<'All' | GalleryCategory>('All');
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [formError, setFormError] = useState('');
  const filteredGallery = useMemo(
    () =>
      activeCategory === 'All'
        ? config.gallery
        : config.gallery.filter((photo) => photo.category === activeCategory),
    [activeCategory, config.gallery],
  );
  const mapsEmbed = safeMapsEmbedUrl(config.google_maps_embed_url);
  const whatsappDigits = config.whatsapp.replace(/\D/g, '');
  const whatsappUrl = whatsappDigits
    ? `https://wa.me/${whatsappDigits}?text=${encodeURIComponent(`Hello ${school.name}, I would like to enquire about admissions.`)}`
    : '';
  const heroImage = safeHttpsUrl(config.hero_image_url);
  const logo = safeHttpsUrl(config.logo_url);
  const principalPhoto = safeHttpsUrl(config.principal_photo_url);

  async function submitInquiry(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setFormError('');
    const form = event.currentTarget;
    const formData = new FormData(form);
    const parentEmail = String(formData.get('parent_email') ?? '').trim();
    try {
      const { error } = await createBrowserSupabaseClient()
        .from('admission_inquiries')
        .insert({
          school_id: school.id,
          parent_name: String(formData.get('parent_name') ?? '').trim(),
          parent_phone: String(formData.get('parent_phone') ?? '').trim(),
          parent_email: parentEmail || null,
          student_name: String(formData.get('student_name') ?? '').trim(),
          grade_applying_for: String(formData.get('grade_applying_for') ?? '').trim(),
          message: String(formData.get('message') ?? '').trim(),
        });
      if (error) throw new Error(error.message);
      setSubmitted(true);
      form.reset();
    } catch (submitError: unknown) {
      setFormError(
        submitError instanceof Error
          ? 'Your inquiry could not be sent. Please try again or contact the school directly.'
          : 'Your inquiry could not be sent. Please try again.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  function moveLightbox(direction: -1 | 1) {
    if (lightboxIndex === null || filteredGallery.length === 0) return;
    setLightboxIndex((lightboxIndex + direction + filteredGallery.length) % filteredGallery.length);
  }

  const sectionLinkClass =
    'whitespace-nowrap text-sm font-semibold text-slate-600 transition hover:text-[#065F46]';

  return (
    <main className="min-h-screen scroll-smooth bg-white text-slate-800" style={{ '--site-primary': theme.primary, '--site-dark': theme.secondary, '--site-accent': theme.accent } as React.CSSProperties}>
      <div className="bg-[#0F172A] text-white">
        <div className="mx-auto flex max-w-7xl flex-col gap-2 px-4 py-2.5 text-xs sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
            {school.county && <span className="inline-flex items-center gap-1.5"><MapPin size={13} /> {school.county} County, Kenya</span>}
            {config.phone && <a className="inline-flex items-center gap-1.5 hover:text-emerald-200" href={`tel:${config.phone}`}><Phone size={13} /> {config.phone}</a>}
            {config.email && <a className="hover:text-emerald-200" href={`mailto:${config.email}`}>{config.email}</a>}
          </div>
          <div className="flex items-center gap-4">
            <a href="#admissions" className="font-bold text-amber-300 hover:text-amber-200">
              {config.admissions_open ? 'Admissions Open · Apply Online' : 'Admissions information'}
            </a>
            <a href={portalLoginHref} className="border-l border-white/20 pl-4 font-semibold text-white/90 hover:text-white">Staff / Parent Portal</a>
          </div>
        </div>
      </div>

      <header id="home" className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/95 shadow-sm backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-5 px-4 py-3 sm:px-6">
          <a href="#home" className="flex min-w-0 items-center gap-3">
            {logo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={logo} alt={`${school.name} crest`} className="h-12 w-12 shrink-0 rounded-xl object-contain" />
            ) : (
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-white" style={{ backgroundColor: theme.primary }}>
                <School size={24} />
              </span>
            )}
            <span className="min-w-0">
              <span className="block truncate text-base font-extrabold leading-tight text-[#0F172A] sm:text-lg">{school.name}</span>
              <span className="mt-1 block truncate text-[11px] font-medium uppercase tracking-wide text-slate-500">{config.motto || 'Excellence in learning'}</span>
            </span>
          </a>
          <nav className="hidden items-center gap-5 lg:flex" aria-label="Main navigation">
            <a className={sectionLinkClass} href="#about">About</a>
            <a className={sectionLinkClass} href="#academics">Academics</a>
            <a className={sectionLinkClass} href="#gallery">Gallery</a>
            <a className={sectionLinkClass} href="#contact">Contact</a>
            {school.canUseTransport && <a className={sectionLinkClass} href={`/sites/${encodeURIComponent(school.slug)}/transport`}>Parent transport</a>}
          </nav>
          <div className="hidden items-center gap-3 sm:flex">
            <a href="#admissions" className="rounded-lg px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:opacity-90" style={{ backgroundColor: theme.primary }}>
              Apply Online <ArrowRight size={15} className="ml-1 inline" />
            </a>
          </div>
          <button type="button" aria-label="Toggle navigation" aria-expanded={mobileMenuOpen} onClick={() => setMobileMenuOpen(!mobileMenuOpen)} className="rounded-lg border border-slate-200 p-2 text-slate-700 lg:hidden">
            {mobileMenuOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>
        {mobileMenuOpen && (
          <nav className="grid gap-1 border-t border-slate-100 px-4 py-3 lg:hidden" aria-label="Mobile navigation">
            {[
              ['About', '#about'],
              ['Academics', '#academics'],
              ['Gallery', '#gallery'],
              ['Contact', '#contact'],
              ['Apply Online', '#admissions'],
            ].map(([label, href]) => <a key={href} href={href} onClick={() => setMobileMenuOpen(false)} className="rounded-lg px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">{label}</a>)}
            {school.canUseTransport && <a href={`/sites/${encodeURIComponent(school.slug)}/transport`} className="rounded-lg px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">Parent transport portal</a>}
          </nav>
        )}
      </header>

      {school.sections.hero !== false && <section id="hero" className="relative isolate flex min-h-[510px] items-center overflow-hidden bg-slate-900 sm:min-h-[590px]">
        {heroImage && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={heroImage} alt="" className="absolute inset-0 -z-20 h-full w-full object-cover" />
        )}
        <div className="absolute inset-0 -z-10 bg-gradient-to-r from-[#0F172A]/95 via-[#0F172A]/75 to-[#0F172A]/35" />
        <div className="mx-auto w-full max-w-7xl px-5 py-20 sm:px-8 sm:py-28">
          {school.county && <span className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/10 px-4 py-2 text-xs font-semibold tracking-wide text-white backdrop-blur"><MapPin size={14} /> {school.county} County, Kenya</span>}
          <h1 className="mt-7 max-w-4xl text-4xl font-black leading-[1.08] tracking-tight text-white sm:text-6xl lg:text-7xl">{school.name}</h1>
          <p className="mt-5 max-w-2xl text-lg font-medium leading-8 text-white/90 sm:text-xl">
            {config.tagline || config.about_summary}
          </p>
          {config.motto && <p className="mt-3 text-sm font-semibold italic text-amber-200">“{config.motto}”</p>}
          <div className="mt-8 flex flex-wrap gap-3">
            <a href="#admissions" className="rounded-lg px-6 py-3.5 text-sm font-bold text-white shadow-lg transition hover:brightness-110" style={{ backgroundColor: theme.primary }}>Apply Online <ArrowRight size={16} className="ml-1 inline" /></a>
            <a href="#about" className="rounded-lg border border-white/45 bg-white/10 px-6 py-3.5 text-sm font-bold text-white backdrop-blur transition hover:bg-white/20">Discover our school</a>
          </div>
          <a href="#statistics" className="mt-10 inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-white/70 hover:text-white">Explore <ArrowDown size={14} /></a>
        </div>
      </section>}

      <section id="statistics" className="bg-white shadow-sm">
        <div className="mx-auto grid max-w-7xl grid-cols-2 divide-x divide-y divide-slate-200 px-4 sm:grid-cols-4 sm:divide-y-0 sm:px-6">
          <Stat icon={<Users size={20} />} value={config.students ? config.students.toLocaleString('en-KE') : '—'} label="Learners" color={theme.primary} />
          <Stat icon={<GraduationCap size={21} />} value={config.teachers ? config.teachers.toLocaleString('en-KE') : '—'} label="Teachers" color={theme.primary} />
          <Stat icon={<BookOpen size={20} />} value={config.kcpe_mean || 'CBC'} label={config.kcpe_mean ? 'Academic highlight' : 'CBC curriculum'} color={theme.primary} />
          <Stat icon={<School size={20} />} value={config.years_of_excellence ? `${config.years_of_excellence}+` : '—'} label="Years of excellence" color={theme.primary} />
        </div>
      </section>

      {school.sections.principal_welcome !== false && <section id="about" className="scroll-mt-24 bg-[#F8FAFC] px-5 py-16 sm:px-8 sm:py-24">
        <div className="mx-auto max-w-7xl">
          <SectionHeading eyebrow="A message from our leadership" title="From the Principal's Desk" accent={theme.accent} />
          <div className="mt-10 grid items-stretch gap-8 lg:grid-cols-[0.72fr_1.28fr]">
            <div className="relative min-h-[300px] overflow-hidden rounded-2xl bg-slate-200 lg:min-h-[430px]">
              {principalPhoto ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={principalPhoto} alt={config.principal_name ? `${config.principal_name}, ${config.principal_title}` : 'School principal'} className="absolute inset-0 h-full w-full object-cover" />
              ) : (
                <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-emerald-100 to-slate-200 text-emerald-800"><GraduationCap size={92} strokeWidth={1} /></div>
              )}
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/85 to-transparent px-6 pb-6 pt-16 text-white">
                <p className="text-xl font-bold">{config.principal_name || 'School Principal'}</p>
                <p className="mt-1 text-sm text-white/80">{config.principal_title || 'Principal'}</p>
              </div>
            </div>
            <div className="flex flex-col justify-center">
              <p className="text-lg font-medium leading-8 text-slate-700">{config.principal_welcome}</p>
              <p className="mt-5 text-sm font-semibold text-slate-900">{school.name} · {school.county || 'Kenya'}</p>
              <div className="mt-10 grid gap-4 sm:grid-cols-3">
                <InfoCard title="Who We Are" body={config.about_summary} color={theme.primary} />
                <InfoCard title="Our Vision" body={config.vision} color={theme.primary} />
                <InfoCard title="Our Mission" body={config.mission} color={theme.primary} />
              </div>
            </div>
          </div>
        </div>
      </section>}

      <section id="academics" className="scroll-mt-24 px-5 py-16 sm:px-8 sm:py-24">
        <div className="mx-auto max-w-7xl">
          <SectionHeading eyebrow="Learning for every stage" title="Academics & Co-curricular" accent={theme.accent} />
          <p className="mx-auto mt-4 max-w-2xl text-center leading-7 text-slate-600">Our CBC learning pathways combine strong academic foundations with practical skills, creativity and character development.</p>
          <div className="mt-10 grid gap-5 md:grid-cols-3">
            {config.programs.map((program, index) => (
              <article key={`${program.title}-${index}`} className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm transition hover:-translate-y-1 hover:shadow-md">
                <span className="flex h-12 w-12 items-center justify-center rounded-xl text-white" style={{ backgroundColor: theme.primary }}><BookOpen size={22} /></span>
                <p className="mt-5 text-xs font-bold uppercase tracking-wider" style={{ color: theme.accent }}>{program.grades}</p>
                <h3 className="mt-2 text-xl font-bold text-[#0F172A]">{program.title}</h3>
                <p className="mt-3 text-sm leading-6 text-slate-600">{program.description}</p>
              </article>
            ))}
          </div>
          <div className="mt-8 grid gap-6 lg:grid-cols-2">
            <div className="rounded-2xl bg-[#F8FAFC] p-6 sm:p-8">
              <h3 className="text-lg font-bold text-[#0F172A]">Clubs, sports & talents</h3>
              <p className="mt-2 text-sm leading-6 text-slate-600">Learners explore their interests, teamwork and leadership through co-curricular activities.</p>
              <div className="mt-5 flex flex-wrap gap-2">
                {config.clubs.map((club) => <span key={club} className="rounded-full border border-emerald-100 bg-white px-3 py-1.5 text-sm font-medium text-slate-700">{club}</span>)}
              </div>
            </div>
            {school.sections.term_dates !== false && <div className="rounded-2xl border border-slate-200 p-6 sm:p-8">
              <h3 className="text-lg font-bold text-[#0F172A]">Kenyan academic calendar</h3>
              <p className="mt-4 whitespace-pre-line text-sm leading-7 text-slate-600">{config.term_dates}</p>
            </div>}
          </div>
        </div>
      </section>

      {school.sections.gallery !== false && <section id="gallery" className="scroll-mt-24 bg-[#F8FAFC] px-5 py-16 sm:px-8 sm:py-24">
        <div className="mx-auto max-w-7xl">
          <SectionHeading eyebrow="Life at our school" title="School Photo Gallery" accent={theme.accent} />
          <div className="mt-8 flex flex-wrap justify-center gap-2" role="tablist" aria-label="Gallery categories">
            {(['All', ...galleryCategories] as const).map((category) => (
              <button key={category} role="tab" aria-selected={activeCategory === category} onClick={() => { setActiveCategory(category); setLightboxIndex(null); }} className={`rounded-full px-4 py-2 text-sm font-semibold transition ${activeCategory === category ? 'text-white shadow-sm' : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:text-slate-900'}`} style={activeCategory === category ? { backgroundColor: theme.primary } : undefined}>{category}</button>
            ))}
          </div>
          {filteredGallery.length ? (
            <div className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {filteredGallery.map((photo, index) => (
                <button key={photo.id} onClick={() => setLightboxIndex(index)} className="group relative aspect-[4/3] overflow-hidden rounded-xl bg-slate-200 text-left">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={photo.url} alt={photo.caption || `${photo.category} at ${school.name}`} className="h-full w-full object-cover transition duration-300 group-hover:scale-105" />
                  <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 to-transparent px-3 pb-3 pt-10 text-left text-xs font-semibold text-white opacity-0 transition group-hover:opacity-100">{photo.caption || photo.category}</span>
                </button>
              ))}
            </div>
          ) : (
            <div className="mt-8 rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
              <p className="font-semibold text-slate-700">A glimpse of our school community</p>
              <p className="mt-2 text-sm text-slate-500">School photos will be shared here.</p>
            </div>
          )}
        </div>
      </section>}

      <section id="admissions" className="scroll-mt-24 px-5 py-16 sm:px-8 sm:py-24">
        <div className="mx-auto max-w-7xl">
          <SectionHeading eyebrow="Join our learning community" title="Admissions & Contact" accent={theme.accent} />
          <p className="mx-auto mt-4 max-w-2xl text-center leading-7 text-slate-600">{config.admissions_note}</p>
          <div className="mt-10 grid gap-8 lg:grid-cols-[1.15fr_0.85fr]">
            <div>
              {school.sections.admissions === false ? (
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-8 text-sm leading-6 text-slate-600">Please contact the school directly for admissions information.</div>
              ) : submitted ? (
                <div role="status" className="rounded-2xl border border-emerald-200 bg-emerald-50 p-8">
                  <CheckCircle2 size={34} className="text-emerald-700" />
                  <h3 className="mt-4 text-xl font-bold text-emerald-950">Thank you for your inquiry</h3>
                  <p className="mt-2 text-sm leading-6 text-emerald-900">The admissions team at {school.name} will contact you soon.</p>
                </div>
              ) : (
                <form onSubmit={submitInquiry} className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
                  <div className="mb-6">
                    <p className="text-xs font-bold uppercase tracking-[0.16em]" style={{ color: theme.accent }}>{config.admissions_open ? 'Admissions are open' : 'Admissions information'}</p>
                    <h3 className="mt-2 text-xl font-bold text-[#0F172A]">Online admissions inquiry</h3>
                    <p className="mt-2 text-sm leading-6 text-slate-600">Share a few details and our school team will get in touch with you.</p>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <InquiryField name="parent_name" label="Parent / guardian name" required maxLength={120} autoComplete="name" />
                    <InquiryField name="parent_phone" label="Phone number" required maxLength={32} type="tel" autoComplete="tel" placeholder="+254 7XX XXX XXX" />
                    <InquiryField name="parent_email" label="Email (optional)" maxLength={254} type="email" autoComplete="email" />
                    <InquiryField name="student_name" label="Student's name" required maxLength={120} autoComplete="off" />
                    {school.availableGrades && school.availableGrades.length > 0 ? (
                      <label className="text-sm font-semibold text-slate-700">
                        Grade / class applying for
                        <select
                          name="grade_applying_for"
                          required
                          defaultValue=""
                          className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm font-normal outline-none focus:border-[#065F46] focus:ring-2 focus:ring-emerald-100"
                        >
                          <option value="" disabled>Select available class</option>
                          {school.availableGrades.map((grade) => (
                            <option key={grade} value={grade}>{grade}</option>
                          ))}
                        </select>
                      </label>
                    ) : (
                      <InquiryField name="grade_applying_for" label="Grade applying for" required maxLength={80} placeholder="e.g. Grade 4" />
                    )}
                    <label className="text-sm font-semibold text-slate-700 sm:col-span-2">Message (optional)
                      <textarea name="message" maxLength={3000} rows={4} className="mt-1.5 block w-full resize-y rounded-lg border border-slate-300 px-3 py-2.5 text-sm font-normal outline-none focus:border-[#065F46] focus:ring-2 focus:ring-emerald-100" />
                    </label>
                  </div>
                  <p className="mt-4 text-xs leading-5 text-slate-500">By sending this inquiry, you agree that the school may use these details to respond to your admissions request.</p>
                  {formError && <p role="alert" className="mt-4 rounded-lg bg-red-50 px-3 py-2.5 text-sm text-red-700">{formError}</p>}
                  <button type="submit" disabled={submitting} className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-lg px-5 py-3 text-sm font-bold text-white disabled:opacity-60 sm:w-auto" style={{ backgroundColor: theme.primary }}>
                    {submitting && <LoaderCircle size={16} className="animate-spin" />}
                    {submitting ? 'Sending inquiry…' : 'Send admission inquiry'}
                  </button>
                </form>
              )}
              {school.sections.admissions !== false && school.canUseAdmissions && <a href={`/sites/${encodeURIComponent(school.slug)}/admissions`} className="mt-4 inline-flex items-center gap-2 text-sm font-semibold hover:underline" style={{ color: theme.primary }}>Complete full application <ArrowRight size={15} /></a>}
            </div>
            <aside id="contact" className="scroll-mt-28 space-y-5">
              <div className="rounded-2xl bg-[#0F172A] p-6 text-white sm:p-8">
                <h3 className="text-xl font-bold">Contact the school</h3>
                <p className="mt-2 text-sm leading-6 text-white/70">Our team is happy to help with visits, placement and school information.</p>
                <div className="mt-6 space-y-4 text-sm">
                  {config.phone && <ContactLine icon={<Phone size={17} />} label="Call us" value={config.phone} href={`tel:${config.phone}`} />}
                  {config.email && <ContactLine icon={<span className="text-lg">@</span>} label="Email" value={config.email} href={`mailto:${config.email}`} />}
                  {config.physical_address && <ContactLine icon={<MapPin size={17} />} label="Visit us" value={`${config.physical_address}${school.county ? `, ${school.county} County` : ''}`} />}
                  {config.po_box && <ContactLine icon={<School size={17} />} label="Postal address" value={config.po_box} />}
                </div>
                {whatsappUrl && <a href={whatsappUrl} target="_blank" rel="noreferrer" className="mt-7 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#25D366] px-4 py-3 text-sm font-bold text-white transition hover:bg-[#20bd5a]">Chat with us on WhatsApp <ArrowRight size={16} /></a>}
                {school.canUseTransport && <a href={`/sites/${encodeURIComponent(school.slug)}/transport`} className="mt-3 block text-center text-xs font-semibold text-white/80 hover:text-white">Parent transport portal →</a>}
              </div>
              {mapsEmbed && <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white"><iframe title={`${school.name} location map`} src={mapsEmbed} loading="lazy" referrerPolicy="no-referrer-when-downgrade" className="h-64 w-full border-0" /></div>}
            </aside>
          </div>
          {school.canUseMpesa && school.sections.fee_downloads !== false && <div id="fees" className="mx-auto mt-12 max-w-xl"><PublicFeePaymentWidget schoolSlug={school.slug} primaryColor={theme.primary} defaultAdmissionNumber={school.admissionNumber || undefined} collection={school.collection} /></div>}
        </div>
      </section>

      <footer className="bg-[#0F172A] px-5 py-10 text-white sm:px-8">
        <div className="mx-auto flex max-w-7xl flex-col gap-7 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-lg font-bold">{school.name}</p>
            <p className="mt-1 text-sm text-white/60">{school.county ? `${school.county} County, Kenya` : 'Kenya'}{config.motto ? ` · ${config.motto}` : ''}</p>
          </div>
          <div className="flex flex-wrap gap-4 text-sm font-medium text-white/75">
            {[
              ['Facebook', config.facebook_url],
              ['Instagram', config.instagram_url],
              ['YouTube', config.youtube_url],
            ].map(([label, value]) => {
              const href = safeHttpsUrl(value);
              return href ? <a key={label} href={href} target="_blank" rel="noreferrer" className="hover:text-white">{label}</a> : null;
            })}
            <a href={portalLoginHref} className="hover:text-white">Portal login</a>
          </div>
        </div>
        <div className="mx-auto mt-7 max-w-7xl border-t border-white/10 pt-5 text-xs text-white/45">
          <span>© {new Date().getFullYear()} {school.name}. All rights reserved.</span>
        </div>
      </footer>

      {lightboxIndex !== null && filteredGallery[lightboxIndex] && (
        <GalleryLightbox photo={filteredGallery[lightboxIndex]} onClose={() => setLightboxIndex(null)} onPrevious={() => moveLightbox(-1)} onNext={() => moveLightbox(1)} />
      )}
    </main>
  );
}

function Stat({ icon, value, label, color }: { icon: React.ReactNode; value: string; label: string; color: string }) {
  return (
    <div className="flex items-center gap-3 px-4 py-5 sm:justify-center sm:px-6 sm:py-7">
      <span className="hidden h-10 w-10 items-center justify-center rounded-full bg-emerald-50 sm:flex" style={{ color }}>{icon}</span>
      <div><p className="text-xl font-black text-[#0F172A] sm:text-2xl">{value}</p><p className="mt-0.5 text-xs font-medium text-slate-500">{label}</p></div>
    </div>
  );
}

function SectionHeading({ eyebrow, title, accent }: { eyebrow: string; title: string; accent: string }) {
  return (
    <div className="text-center">
      <p className="text-xs font-bold uppercase tracking-[0.2em]" style={{ color: accent }}>{eyebrow}</p>
      <h2 className="mt-3 text-3xl font-extrabold tracking-tight text-[#0F172A] sm:text-4xl">{title}</h2>
      <span className="mx-auto mt-5 block h-1 w-16 rounded-full" style={{ backgroundColor: accent }} />
    </div>
  );
}

function InfoCard({ title, body, color }: { title: string; body: string; color: string }) {
  return (
    <article className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <span className="mb-3 block h-1 w-8 rounded-full" style={{ backgroundColor: color }} />
      <h3 className="font-bold text-[#0F172A]">{title}</h3>
      <p className="mt-2 text-xs leading-5 text-slate-600">{body}</p>
    </article>
  );
}

function InquiryField({
  name,
  label,
  required = false,
  maxLength,
  type = 'text',
  autoComplete = 'off',
  placeholder,
}: {
  name: string;
  label: string;
  required?: boolean;
  maxLength: number;
  type?: string;
  autoComplete?: string;
  placeholder?: string;
}) {
  return (
    <label className="text-sm font-semibold text-slate-700">
      {label}
      <input name={name} type={type} required={required} maxLength={maxLength} autoComplete={autoComplete} placeholder={placeholder} className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm font-normal outline-none focus:border-[#065F46] focus:ring-2 focus:ring-emerald-100" />
    </label>
  );
}

function ContactLine({ icon, label, value, href }: { icon: React.ReactNode; label: string; value: string; href?: string }) {
  const content = <><span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/10 text-emerald-200">{icon}</span><span className="min-w-0"><span className="block text-xs text-white/55">{label}</span><span className="mt-0.5 block break-words font-semibold">{displayPhone(value)}</span></span></>;
  return href ? <a className="flex items-center gap-3 hover:text-emerald-100" href={href}>{content}</a> : <div className="flex items-center gap-3">{content}</div>;
}

function GalleryLightbox({
  photo,
  onClose,
  onPrevious,
  onNext,
}: {
  photo: WebsiteGalleryItem;
  onClose: () => void;
  onPrevious: () => void;
  onNext: () => void;
}) {
  return (
    <div role="dialog" aria-modal="true" aria-label="Photo viewer" className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-4" onClick={onClose}>
      <button type="button" aria-label="Close photo viewer" onClick={onClose} className="absolute right-4 top-4 rounded-full bg-white/10 p-2 text-white hover:bg-white/20"><X size={24} /></button>
      <button type="button" aria-label="Previous photo" onClick={(event) => { event.stopPropagation(); onPrevious(); }} className="absolute left-3 top-1/2 -translate-y-1/2 rounded-full bg-white/10 p-2 text-white hover:bg-white/20 sm:left-6"><ChevronLeft size={26} /></button>
      <figure className="max-h-full max-w-6xl" onClick={(event) => event.stopPropagation()}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={photo.url} alt={photo.caption || photo.category} className="max-h-[78vh] max-w-full rounded-lg object-contain" />
        <figcaption className="mt-3 text-center text-sm text-white/85">{photo.caption || photo.category}</figcaption>
      </figure>
      <button type="button" aria-label="Next photo" onClick={(event) => { event.stopPropagation(); onNext(); }} className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full bg-white/10 p-2 text-white hover:bg-white/20 sm:right-6"><ChevronRight size={26} /></button>
    </div>
  );
}
