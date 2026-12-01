import { createHash } from 'node:crypto';
import PDFDocument from 'pdfkit';
import {
  canAccessFeature,
  getEffectiveSubscriptionStatus,
  normalizeKenyanPhone,
} from '@somaa/shared';
import { getSupabaseAdmin } from '../lib/runtime';

export interface WhatsAppMessageJob {
  messageId: string;
  phoneNumberId: string;
  senderPhone: string;
  command: 'FEE' | 'BALANCE' | 'RESULTS' | 'REPORT' | 'ATTENDANCE' | 'HELP';
}

interface Learner {
  id: string;
  admission_number: string;
  first_name: string;
  last_name: string;
  gender: string | null;
  stream_id: string | null;
}

interface Assessment {
  learner_id: string;
  subject_name: string;
  raw_score: number | null;
  cbc_level: string | null;
  teacher_remarks: string | null;
}

interface ReportBrand {
  primary: string;
  accent: string;
}

function formatKes(amount: number): string {
  return new Intl.NumberFormat('en-KE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

function safeColor(value: unknown, fallback: string): string {
  return typeof value === 'string' && /^#[\da-f]{6}$/i.test(value) ? value : fallback;
}

function toPdfBuffer(input: {
  schoolName: string;
  schoolMotto: string | null;
  county: string | null;
  termLabel: string;
  grade: string;
  streamName: string;
  learner: Learner;
  assessments: Assessment[];
  average: number | null;
  position: number | null;
  streamSize: number;
  colors: ReportBrand;
}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const document = new PDFDocument({ size: 'A4', margin: 48, info: { Title: `${input.schoolName} Report Card` } });
    const chunks: Buffer[] = [];
    document.on('data', (chunk: Buffer) => chunks.push(chunk));
    document.on('end', () => resolve(Buffer.concat(chunks)));
    document.on('error', reject);

    const width = document.page.width - document.page.margins.left - document.page.margins.right;
    document.fillColor(input.colors.primary).fontSize(10).text('ACADEMIC REPORT CARD', { align: 'center', characterSpacing: 1.5 });
    document.moveDown(0.5).fontSize(24).font('Helvetica-Bold').text(input.schoolName, { align: 'center' });
    if (input.schoolMotto) document.moveDown(0.2).font('Helvetica-Oblique').fontSize(10).fillColor('#475569').text(input.schoolMotto, { align: 'center' });
    if (input.county) document.moveDown(0.2).font('Helvetica').fontSize(9).text(`${input.county} County, Kenya`, { align: 'center' });
    document.moveDown(0.8).strokeColor(input.colors.accent).lineWidth(2).moveTo(48, document.y).lineTo(48 + width, document.y).stroke();
    document.moveDown(1).fillColor(input.colors.primary).font('Helvetica-Bold').fontSize(14).text(input.termLabel, { align: 'center' });
    document.moveDown(1).fillColor('#0F172A').font('Helvetica').fontSize(10);
    document.text(`Learner: ${input.learner.first_name} ${input.learner.last_name}`);
    document.text(`Admission Number: ${input.learner.admission_number}`);
    document.text(`Grade / Stream: ${input.grade} · ${input.streamName}`);
    document.text(`Gender: ${input.learner.gender ?? '—'}`);
    document.text(`Stream Position: ${input.position ? `${input.position} of ${input.streamSize}` : '—'}`);
    document.text(`Average: ${input.average === null ? '—' : `${input.average}%`}`);
    document.moveDown(1);

    const columns = [width * 0.3, width * 0.16, width * 0.16, width * 0.38];
    const headers = ['Learning Area', 'Score', 'CBC', 'Teacher Remarks'];
    const drawRow = (values: string[], header = false) => {
      const rowHeight = header ? 26 : 34;
      const startY = document.y;
      let x = document.page.margins.left;
      if (header) document.rect(x, startY, width, rowHeight).fill(input.colors.primary);
      values.forEach((value, index) => {
        document
          .fillColor(header ? '#FFFFFF' : '#0F172A')
          .font(header ? 'Helvetica-Bold' : 'Helvetica')
          .fontSize(header ? 9 : 8)
          .text(value, x + 5, startY + 8, {
            width: columns[index] - 10,
            height: rowHeight - 8,
            ellipsis: true,
          });
        x += columns[index];
      });
      if (!header) {
        document.strokeColor('#CBD5E1').lineWidth(0.5).moveTo(document.page.margins.left, startY + rowHeight).lineTo(document.page.margins.left + width, startY + rowHeight).stroke();
      }
      document.y = startY + rowHeight;
    };

    drawRow(headers, true);
    if (input.assessments.length) {
      for (const mark of input.assessments) {
        if (document.y > document.page.height - 160) document.addPage();
        drawRow([
          mark.subject_name,
          mark.raw_score === null ? '—' : `${mark.raw_score}%`,
          mark.cbc_level ?? '—',
          mark.teacher_remarks ?? '—',
        ]);
      }
    } else {
      drawRow(['No marks recorded', '—', '—', '—']);
    }

    if (document.y > document.page.height - 120) document.addPage();
    document.moveDown(4);
    const signatureY = document.y;
    const signatureWidth = (width - 48) / 2;
    document.strokeColor('#64748B').lineWidth(0.7);
    document.moveTo(48, signatureY).lineTo(48 + signatureWidth, signatureY).stroke();
    document.moveTo(48 + signatureWidth + 48, signatureY).lineTo(48 + width, signatureY).stroke();
    document.moveDown(0.5).fillColor('#475569').fontSize(9).text('Class Teacher Signature', 48, signatureY + 6, { width: signatureWidth, align: 'center' });
    document.text('Principal Signature', 48 + signatureWidth + 48, signatureY + 6, { width: signatureWidth, align: 'center' });
    document.end();
  });
}

async function sendWhatsApp(phoneNumberId: string, recipient: string, payload: Record<string, unknown>) {
  const token = process.env.WHATSAPP_TOKEN;
  if (!token) throw new Error('WhatsApp Cloud API is not configured.');
  const response = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(phoneNumberId)}/messages`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ messaging_product: 'whatsapp', to: recipient.replace(/^\+/, ''), ...payload }),
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) {
    throw new Error(`Meta Graph API returned HTTP ${response.status}.`);
  }
}

async function sendText(phoneNumberId: string, recipient: string, body: string) {
  const chunks = body.match(/[\s\S]{1,3500}/g) ?? [body];
  for (const text of chunks) {
    await sendWhatsApp(phoneNumberId, recipient, {
      type: 'text',
      text: { body: text },
    });
  }
}

function schoolPublicUrl(school: { slug: string; custom_domain: string | null }, admissionNumber: string): string {
  const host = school.custom_domain?.trim()
    ? `https://${school.custom_domain.trim()}`
    : `https://${school.slug}.${process.env.SOMAA_ROOT_DOMAIN?.trim() || 'somaa.co.ke'}`;
  const url = new URL('/', host);
  url.searchParams.set('admission_number', admissionNumber);
  url.hash = 'pay-fees';
  return url.toString();
}

async function resolveGuardian(phone: string) {
  const supabase = getSupabaseAdmin();
  const { data: guardians, error } = await supabase
    .from('guardians')
    .select('id, school_id, full_name')
    .eq('phone_e164', phone);
  if (error) throw new Error(`Could not resolve WhatsApp guardian: ${error.message}`);
  if (!guardians.length) return { guardian: null, learners: [] as Learner[] };
  if (new Set(guardians.map((guardian) => guardian.school_id)).size !== 1) {
    throw new Error('This WhatsApp number is registered with multiple schools.');
  }
  const guardian = guardians[0];
  const { data: learners, error: learnersError } = await supabase
    .from('learners')
    .select('id, admission_number, first_name, last_name, gender, stream_id')
    .eq('school_id', guardian.school_id)
    .eq('guardian_id', guardian.id)
    .eq('status', 'active')
    .order('first_name')
    .limit(100);
  if (learnersError) throw new Error(`Could not load guardian learners: ${learnersError.message}`);
  return { guardian, learners };
}

async function sendFeeSummary(
  job: WhatsAppMessageJob,
  school: { id: string; name: string; slug: string; custom_domain: string | null },
  learners: Learner[],
) {
  const supabase = getSupabaseAdmin();
  const { data: term, error: termError } = await supabase
    .from('academic_terms')
    .select('id, academic_year, term_number')
    .eq('school_id', school.id)
    .eq('is_current', true)
    .order('academic_year', { ascending: false })
    .order('term_number', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (termError) throw new Error(`Could not load current term: ${termError.message}`);
  if (!term) {
    await sendText(job.phoneNumberId, job.senderPhone, `${school.name}: No current academic term is set. Please contact the school office.`);
    return;
  }

  const { data: invoices, error: invoiceError } = learners.length
    ? await supabase
        .from('fee_invoices')
        .select('learner_id, billed_amount, paid_amount, balance')
        .eq('school_id', school.id)
        .eq('term_id', term.id)
        .in('learner_id', learners.map((learner) => learner.id))
    : { data: [], error: null };
  if (invoiceError) throw new Error(`Could not load fee balances: ${invoiceError.message}`);

  const invoiceByLearner = new Map(invoices.map((invoice) => [invoice.learner_id, invoice] as const));
  const lines = [
    `${school.name} · Term ${term.term_number}, ${term.academic_year} fee balances`,
  ];
  for (const learner of learners) {
    const invoice = invoiceByLearner.get(learner.id);
    const balance = invoice ? Number(invoice.balance) : 0;
    lines.push(
      `${learner.first_name} ${learner.last_name} (${learner.admission_number}): billed KES ${formatKes(Number(invoice?.billed_amount ?? 0))}, paid KES ${formatKes(Number(invoice?.paid_amount ?? 0))}, balance KES ${formatKes(balance)}.`,
    );
    if (balance > 0) lines.push(`Pay fees: ${schoolPublicUrl(school, learner.admission_number)}`);
  }
  if (!learners.length) lines.push('No active learners are linked to this guardian.');
  await sendText(job.phoneNumberId, job.senderPhone, lines.join('\n'));
}

async function generateLatestReport(
  school: {
    id: string;
    name: string;
    slug: string;
    custom_domain: string | null;
    motto: string | null;
    county: string | null;
    theme_colors: unknown;
  },
  term: { id: string; academic_year: number; term_number: number },
  learner: Learner,
): Promise<{ url: string; assessments: Assessment[] }> {
  const supabase = getSupabaseAdmin();
  const [streamResult, assessmentResult] = await Promise.all([
    learner.stream_id
      ? supabase
          .from('streams')
          .select('id, grade_level, stream_name')
          .eq('school_id', school.id)
          .eq('id', learner.stream_id)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    supabase
      .from('assessments')
      .select('learner_id, subject_name, raw_score, cbc_level, teacher_remarks')
      .eq('school_id', school.id)
      .eq('term_id', term.id)
      .eq('learner_id', learner.id)
      .eq('exam_type', 'end_term')
      .order('subject_name')
      .limit(100),
  ]);
  if (streamResult.error) throw new Error(`Could not load learner stream: ${streamResult.error.message}`);
  if (assessmentResult.error) throw new Error(`Could not load learner results: ${assessmentResult.error.message}`);

  const stream = streamResult.data;
  const reportMarks = (assessmentResult.data ?? []) as Assessment[];
  const numericScores = reportMarks.flatMap((mark) => mark.raw_score === null ? [] : [Number(mark.raw_score)]);
  const average = numericScores.length
    ? Math.round((numericScores.reduce((total, score) => total + score, 0) / numericScores.length) * 100) / 100
    : null;
  let position: number | null = null;
  let streamSize = 0;
  if (stream) {
    const { data: classmates, error: classmatesError } = await supabase
      .from('learners')
      .select('id')
      .eq('school_id', school.id)
      .eq('stream_id', stream.id)
      .eq('status', 'active')
      .range(0, 4999);
    if (classmatesError) throw new Error(`Could not load stream roster: ${classmatesError.message}`);
    streamSize = classmates.length;
    const { data: streamMarks, error: streamMarksError } = classmates.length
      ? await supabase
          .from('assessments')
          .select('learner_id, raw_score')
          .eq('school_id', school.id)
          .eq('term_id', term.id)
          .in('learner_id', classmates.map((classmate) => classmate.id))
          .eq('exam_type', 'end_term')
          .range(0, 9999)
      : { data: [], error: null };
    if (streamMarksError) throw new Error(`Could not calculate stream position: ${streamMarksError.message}`);
    const totals = new Map<string, { total: number; count: number }>();
    for (const mark of streamMarks) {
      if (mark.raw_score === null) continue;
      const current = totals.get(mark.learner_id) ?? { total: 0, count: 0 };
      current.total += Number(mark.raw_score);
      current.count += 1;
      totals.set(mark.learner_id, current);
    }
    const ranked = [...totals.entries()]
      .map(([id, scores]) => ({ id, average: scores.total / scores.count }))
      .sort((left, right) => right.average - left.average);
    let rank = 0;
    let previousAverage: number | null = null;
    for (let index = 0; index < ranked.length; index += 1) {
      if (ranked[index].average !== previousAverage) rank = index + 1;
      if (ranked[index].id === learner.id) position = rank;
      previousAverage = ranked[index].average;
    }
  }
  const theme = school.theme_colors as { primary?: unknown; accent?: unknown } | null;
  const pdf = await toPdfBuffer({
    schoolName: school.name,
    schoolMotto: school.motto,
    county: school.county,
    termLabel: `Term ${term.term_number}, ${term.academic_year}`,
    grade: stream?.grade_level ?? '—',
    streamName: stream?.stream_name ?? '—',
    learner,
    assessments: reportMarks,
    average,
    position,
    streamSize,
    colors: {
      primary: safeColor(theme?.primary, '#065F46'),
      accent: safeColor(theme?.accent, '#D97706'),
    },
  });

  const path = `${school.id}/${term.id}/${learner.id}.pdf`;
  const { error: uploadError } = await supabase.storage
    .from('report-cards')
    .upload(path, pdf, { contentType: 'application/pdf', upsert: true });
  if (uploadError) throw new Error(`Could not save report card PDF: ${uploadError.message}`);
  const { data: signed, error: signedError } = await supabase.storage
    .from('report-cards')
    .createSignedUrl(path, 60 * 60 * 24);
  if (signedError || !signed) throw new Error(`Could not create report card link: ${signedError?.message ?? 'missing signed URL'}`);
  return { url: signed.signedUrl, assessments: reportMarks };
}

async function sendResults(
  job: WhatsAppMessageJob,
  school: {
    id: string;
    name: string;
    slug: string;
    custom_domain: string | null;
    motto: string | null;
    county: string | null;
    theme_colors: unknown;
  },
  learners: Learner[],
) {
  const supabase = getSupabaseAdmin();
  const { data: term, error: termError } = await supabase
    .from('academic_terms')
    .select('id, academic_year, term_number')
    .eq('school_id', school.id)
    .order('academic_year', { ascending: false })
    .order('term_number', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (termError) throw new Error(`Could not load latest academic term: ${termError.message}`);
  if (!term) {
    await sendText(job.phoneNumberId, job.senderPhone, `${school.name}: No academic terms are available yet.`);
    return;
  }
  if (!learners.length) {
    await sendText(job.phoneNumberId, job.senderPhone, `${school.name}: No active learners are linked to this guardian.`);
    return;
  }

  const reports: Array<{ learner: Learner; url: string; assessments: Assessment[] }> = [];
  for (const learner of learners) {
    const report = await generateLatestReport(school, term, learner);
    reports.push({ learner, ...report });
  }
  const lines = [`${school.name} · Term ${term.term_number}, ${term.academic_year} results`];
  for (const report of reports) {
    lines.push(`${report.learner.first_name} ${report.learner.last_name} (${report.learner.admission_number})`);
    lines.push(...(report.assessments.length
      ? report.assessments.map((mark) => `${mark.subject_name}: ${mark.raw_score === null ? '—' : `${mark.raw_score}%`} · CBC ${mark.cbc_level ?? '—'}${mark.teacher_remarks ? ` · ${mark.teacher_remarks}` : ''}`)
      : ['No marks are published for this term yet.']));
    lines.push(`Report card PDF: ${report.url}`);
  }
  await sendText(job.phoneNumberId, job.senderPhone, lines.join('\n'));

  for (const report of reports) {
    await sendWhatsApp(job.phoneNumberId, job.senderPhone, {
      type: 'document',
      document: {
        link: report.url,
        filename: `${report.learner.admission_number}-term-${term.term_number}-${term.academic_year}.pdf`,
        caption: `${report.learner.first_name} ${report.learner.last_name} · Term ${term.term_number}, ${term.academic_year} report card`,
      },
    });
  }
}

async function sendAttendance(
  job: WhatsAppMessageJob,
  schoolName: string,
  schoolId: string,
  learners: Learner[],
) {
  const supabase = getSupabaseAdmin();
  const { data: records, error } = learners.length
    ? await supabase
        .from('attendance_logs')
        .select('learner_id, date, status')
        .eq('school_id', schoolId)
        .in('learner_id', learners.map((learner) => learner.id))
        .order('date', { ascending: false })
        .limit(100)
    : { data: [], error: null };
  if (error) throw new Error(`Could not load attendance history: ${error.message}`);
  const lines = [`${schoolName} · Recent attendance`];
  const byLearner = new Map<string, typeof records>();
  for (const record of records) {
    const rows = byLearner.get(record.learner_id) ?? [];
    if (rows.length < 5) rows.push(record);
    byLearner.set(record.learner_id, rows);
  }
  for (const learner of learners) {
    lines.push(`${learner.first_name} ${learner.last_name}:`);
    const rows = byLearner.get(learner.id) ?? [];
    lines.push(...(rows.length
      ? rows.map((row) => `${row.date}: ${row.status}`)
      : ['No attendance records yet.']));
  }
  await sendText(job.phoneNumberId, job.senderPhone, lines.join('\n'));
}

export async function processWhatsAppMessage(job: WhatsAppMessageJob): Promise<void> {
  const configuredPhoneId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  if (!process.env.WHATSAPP_TOKEN || !configuredPhoneId || job.phoneNumberId !== configuredPhoneId) {
    throw new Error('WhatsApp Cloud API credentials do not match the incoming business number.');
  }
  const senderPhone = normalizeKenyanPhone(job.senderPhone);
  if (!senderPhone) throw new Error('Incoming WhatsApp sender is not a valid Kenyan mobile number.');

  let guardianResult: Awaited<ReturnType<typeof resolveGuardian>>;
  try {
    guardianResult = await resolveGuardian(senderPhone);
  } catch (error: unknown) {
    if (error instanceof Error && error.message.includes('multiple schools')) {
      await sendText(job.phoneNumberId, senderPhone, 'This WhatsApp number is linked to more than one school. Please contact the school office to confirm your guardian record.');
      return;
    }
    throw error;
  }

  if (!guardianResult.guardian) {
    await sendText(job.phoneNumberId, senderPhone, 'We could not find a guardian profile for this number. Please contact your school office to register your WhatsApp number.');
    return;
  }

  const { guardian, learners } = guardianResult;
  const supabase = getSupabaseAdmin();
  const { data: school, error: schoolError } = await supabase
    .from('schools')
    .select('id, name, slug, custom_domain, motto, county, theme_colors, subscription_tier, subscription_status, trial_ends_at')
    .eq('id', guardian.school_id)
    .eq('is_active', true)
    .maybeSingle();
  if (schoolError) throw new Error(`Could not load guardian school: ${schoolError.message}`);
  if (!school) {
    await sendText(job.phoneNumberId, senderPhone, 'This school account is not currently active. Please contact the school office.');
    return;
  }
  if (!canAccessFeature(
    school.subscription_tier,
    getEffectiveSubscriptionStatus(school.subscription_status, school.trial_ends_at),
    'whatsapp_parent_bot',
  )) {
    await sendText(job.phoneNumberId, senderPhone, `${school.name}: Parent WhatsApp services are unavailable while the school's Somaa subscription is inactive.`);
    return;
  }

  const { error: sessionError } = await supabase
    .from('whatsapp_sessions')
    .upsert(
      {
        school_id: school.id,
        guardian_id: guardian.id,
        phone_e164: senderPhone,
        last_command: job.command,
        last_interaction_at: new Date().toISOString(),
      },
      { onConflict: 'school_id,guardian_id' },
    );
  if (sessionError) throw new Error(`Could not update WhatsApp session: ${sessionError.message}`);

  if (job.command === 'HELP') {
    await sendText(job.phoneNumberId, senderPhone, `${school.name} parent commands:\nFEE or BALANCE — current term fee balances and payment links\nRESULTS or REPORT — latest report card PDFs\nATTENDANCE — recent roll-call records\nHELP — show these commands`);
  } else if (job.command === 'FEE' || job.command === 'BALANCE') {
    await sendFeeSummary(job, school, learners);
  } else if (job.command === 'RESULTS' || job.command === 'REPORT') {
    await sendResults(job, school, learners);
  } else {
    await sendAttendance(job, school.name, school.id, learners);
  }

  const messageFingerprint = createHash('sha256').update(job.messageId).digest('hex').slice(0, 12);
  console.info('WhatsApp command processed:', { schoolId: school.id, command: job.command, message: messageFingerprint });
}
