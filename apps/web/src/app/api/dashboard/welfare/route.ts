import { NextResponse } from 'next/server';
import { normalizeKenyanPhone } from '@somaa/shared';
import { z } from 'zod';
import { createSupabaseAdminClient } from '../../../../lib/supabase-admin';
import { getStaffContext } from '../../../../lib/staff-auth';
import { requestWorker, workerError } from '../../../../lib/worker-client';

const createSickbaySchema = z.object({
  type: z.literal('sickbay'),
  learnerId: z.string().uuid(),
  symptoms: z.string().trim().min(1).max(2000),
  treatmentGiven: z.string().trim().min(1).max(4000),
  allergyAlertAcknowledged: z.boolean(),
  notifyParent: z.boolean(),
});

const notifySickbaySchema = z.object({
  type: z.literal('notify-sickbay'),
  logId: z.string().uuid(),
  markManualWhatsApp: z.boolean().optional(),
});

const notifyLoanSchema = z.object({
  type: z.literal('notify-loan'),
  loanId: z.string().uuid(),
  markManualWhatsApp: z.boolean().optional(),
});

const createBookSchema = z.object({
  type: z.literal('book'),
  isbn: z.string().trim().max(32).optional().default(''),
  title: z.string().trim().min(1).max(240),
  author: z.string().trim().min(1).max(160),
  totalCopies: z.number().int().min(1).max(10000),
});

const issueBookSchema = z.object({
  type: z.literal('issue'),
  bookId: z.string().uuid(),
  learnerId: z.string().uuid(),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

const returnBookSchema = z.object({
  type: z.literal('return'),
  loanId: z.string().uuid(),
});

const actionSchema = z.discriminatedUnion('type', [
  createSickbaySchema,
  notifySickbaySchema,
  notifyLoanSchema,
  createBookSchema,
  issueBookSchema,
  returnBookSchema,
]);

function buildWhatsAppUrl(phoneE164: string, message: string): string {
  const digits = phoneE164.replace(/^\+/, '');
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

async function deliverDirectGuardianAlert(input: {
  schoolId: string;
  recipientPhone: string;
  message: string;
  purpose: 'sickbay_parent_alert' | 'library_overdue_alert';
  dedupeKey: string;
}): Promise<{ delivered: boolean; channel: 'whatsapp_api' | 'sms_api' | 'worker_queue' | 'manual_whatsapp'; error?: string }> {
  const waToken = process.env.WHATSAPP_ACCESS_TOKEN?.trim();
  const waPhoneId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  const toDigits = input.recipientPhone.replace(/^\+/, '');

  // 1. Direct WhatsApp Cloud API (if configured)
  if (waToken && waPhoneId) {
    try {
      const templateName = process.env.WHATSAPP_ALERT_TEMPLATE_NAME?.trim();
      const languageCode = process.env.WHATSAPP_OTP_TEMPLATE_LANG?.trim() || 'en';
      const payload = templateName
        ? {
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            to: toDigits,
            type: 'template',
            template: {
              name: templateName,
              language: { code: languageCode },
              components: [
                {
                  type: 'body',
                  parameters: [{ type: 'text', text: input.message }],
                },
              ],
            },
          }
        : {
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            to: toDigits,
            type: 'text',
            text: { body: input.message },
          };

      const waRes = await fetch(
        `https://graph.facebook.com/v21.0/${encodeURIComponent(waPhoneId)}/messages`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${waToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(10000),
        },
      );
      const waData = await waRes.json().catch(() => null);
      if (waRes.ok && Array.isArray(waData?.messages) && waData.messages[0]?.id) {
        return { delivered: true, channel: 'whatsapp_api' };
      }
      console.warn('[Welfare WhatsApp API]', waData?.error?.message ?? `HTTP ${waRes.status}`);
    } catch (err: unknown) {
      console.warn('[Welfare WhatsApp API]', err instanceof Error ? err.message : 'Request failed');
    }
  }

  // 2. Direct Africa's Talking SMS (school gateway or platform env)
  const supabase = createSupabaseAdminClient();
  const { data: gateway } = await supabase
    .from('school_gateways')
    .select('at_username, at_api_key, at_sender_id')
    .eq('school_id', input.schoolId)
    .maybeSingle();

  const atUsername = gateway?.at_username?.trim() || process.env.AT_USERNAME?.trim();
  const atApiKey = gateway?.at_api_key?.trim() || process.env.AT_API_KEY?.trim();
  const atSenderId = gateway?.at_sender_id?.trim() || process.env.AT_SENDER_ID?.trim();

  if (atUsername && atApiKey) {
    try {
      const endpoint =
        atUsername === 'sandbox'
          ? 'https://api.sandbox.africastalking.com/version1/messaging'
          : 'https://api.africastalking.com/version1/messaging';
      const params = new URLSearchParams({
        username: atUsername,
        to: input.recipientPhone,
        message: input.message,
      });
      if (atSenderId) params.set('from', atSenderId);

      const smsRes = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/x-www-form-urlencoded',
          apiKey: atApiKey,
        },
        body: params.toString(),
        signal: AbortSignal.timeout(10000),
      });
      const smsData = await smsRes.json().catch(() => null);
      const status = smsData?.SMSMessageData?.Recipients?.[0]?.status;
      if (smsRes.ok && (!status || ['Success', 'Sent', 'Queued'].includes(status))) {
        return { delivered: true, channel: 'sms_api' };
      }
      console.warn('[Welfare AT SMS]', smsData?.SMSMessageData?.Message ?? status ?? `HTTP ${smsRes.status}`);
    } catch (err: unknown) {
      console.warn('[Welfare AT SMS]', err instanceof Error ? err.message : 'Request failed');
    }
  }

  // 3. Worker queue fallback (only if configured)
  const hasWorker = Boolean(
    process.env.WORKER_INTERNAL_URL?.trim() && process.env.WORKER_INTERNAL_TOKEN?.trim(),
  );
  if (hasWorker) {
    try {
      const workerResponse = await requestWorker('/internal/sms/bulk', {
        messages: [{
          schoolId: input.schoolId,
          recipientPhone: input.recipientPhone,
          purpose: input.purpose,
          dedupeKey: input.dedupeKey,
          message: input.message,
        }],
      });
      if (workerResponse.ok) {
        return { delivered: true, channel: 'worker_queue' };
      }
      return { delivered: false, channel: 'manual_whatsapp', error: workerError(workerResponse.body) };
    } catch (err: unknown) {
      return {
        delivered: false,
        channel: 'manual_whatsapp',
        error: err instanceof Error ? err.message : 'Notification service timed out',
      };
    }
  }

  return {
    delivered: false,
    channel: 'manual_whatsapp',
    error: 'Automated WhatsApp/SMS gateway is not configured yet—use Send via WhatsApp below.',
  };
}

async function queueSickbayNotification(
  schoolId: string,
  logId: string,
  markManualWhatsApp = false,
) {
  const supabase = createSupabaseAdminClient();
  const { data: log, error: logError } = await supabase
    .from('sickbay_logs')
    .select('id, learner_id, symptoms, treatment_given, parent_notified')
    .eq('school_id', schoolId)
    .eq('id', logId)
    .maybeSingle();
  if (logError) throw new Error(`Could not load sickbay notification: ${logError.message}`);
  if (!log) throw new Error('Sickbay record was not found for this school.');

  const { data: learner, error: learnerError } = await supabase
    .from('learners')
    .select('id, first_name, last_name, guardian_id')
    .eq('school_id', schoolId)
    .eq('id', log.learner_id)
    .maybeSingle();
  if (learnerError) throw new Error(`Could not load learner contact: ${learnerError.message}`);
  if (!learner?.guardian_id) throw new Error('No guardian is linked to this learner.');

  const [guardianResult, schoolResult] = await Promise.all([
    supabase
      .from('guardians')
      .select('full_name, phone_e164')
      .eq('school_id', schoolId)
      .eq('id', learner.guardian_id)
      .maybeSingle(),
    supabase.from('schools').select('name').eq('id', schoolId).single(),
  ]);
  if (guardianResult.error || schoolResult.error) {
    throw new Error('Could not load school or guardian notification details.');
  }
  const recipientPhone = guardianResult.data
    ? normalizeKenyanPhone(guardianResult.data.phone_e164)
    : null;
  if (!recipientPhone) throw new Error('No valid guardian phone number is available.');

  const childName = `${learner.first_name} ${learner.last_name}`.trim();
  const alertMessage = `${schoolResult.data.name}: Hello ${guardianResult.data?.full_name || 'Parent'}, ${childName} visited the school sickbay (${log.symptoms}). Treatment given: ${log.treatment_given}. Please contact the school office if needed.`;
  const whatsappUrl = buildWhatsAppUrl(recipientPhone, alertMessage);

  if (markManualWhatsApp) {
    await supabase
      .from('sickbay_logs')
      .update({ parent_notified: true })
      .eq('school_id', schoolId)
      .eq('id', log.id);
    return { queued: true, channel: 'manual_whatsapp', whatsappUrl };
  }

  if (log.parent_notified) {
    return { queued: true, alreadyQueued: true, whatsappUrl };
  }

  const delivery = await deliverDirectGuardianAlert({
    schoolId,
    recipientPhone,
    message: alertMessage,
    purpose: 'sickbay_parent_alert',
    dedupeKey: `sickbay:${log.id}`,
  });

  if (!delivery.delivered) {
    return {
      queued: false,
      channel: delivery.channel,
      whatsappUrl,
      error: delivery.error,
    };
  }

  const { error: updateError } = await supabase
    .from('sickbay_logs')
    .update({ parent_notified: true })
    .eq('school_id', schoolId)
    .eq('id', log.id)
    .eq('parent_notified', false);
  if (updateError) {
    throw new Error(`Alert sent (${delivery.channel}) but status could not be saved: ${updateError.message}`);
  }
  return { queued: true, alreadyQueued: false, channel: delivery.channel, whatsappUrl };
}

export async function GET() {
  const staff = await getStaffContext(['admin', 'principal', 'nurse', 'librarian'], 'sickbay_library');
  if (staff.authorized === false) {
    return NextResponse.json({ error: staff.message }, { status: staff.status });
  }

  const supabase = createSupabaseAdminClient();
  const isHealthStaff = ['admin', 'principal', 'nurse'].includes(staff.role);
  const isLibraryStaff = ['admin', 'principal', 'librarian'].includes(staff.role);
  const [schoolResult, learnersResult, sickbayResult, booksResult, loansResult] = await Promise.all([
    supabase.from('schools').select('name').eq('id', staff.schoolId).single(),
    supabase
      .from('learners')
      .select('id, admission_number, first_name, last_name, medical_allergies, guardian_id, guardian:guardians(full_name, phone_e164), stream:streams(grade_level, stream_name)')
      .eq('school_id', staff.schoolId)
      .eq('status', 'active')
      .order('admission_number')
      .range(0, 4999),
    isHealthStaff
      ? supabase
          .from('sickbay_logs')
          .select('id, learner_id, symptoms, treatment_given, allergy_alert_acknowledged, parent_notified, visited_at')
          .eq('school_id', staff.schoolId)
          .order('visited_at', { ascending: false })
          .limit(100)
      : { data: [], error: null },
    isLibraryStaff
      ? supabase
          .from('library_books')
          .select('id, isbn, title, author, total_copies, available_copies')
          .eq('school_id', staff.schoolId)
          .order('title')
          .range(0, 1999)
      : { data: [], error: null },
    isLibraryStaff
      ? supabase
          .from('library_loans')
          .select('id, book_id, learner_id, issued_at, due_date, returned_at, overdue_sms_sent, book:library_books(title), learner:learners(admission_number, first_name, last_name, guardian:guardians(full_name, phone_e164))')
          .eq('school_id', staff.schoolId)
          .order('issued_at', { ascending: false })
          .limit(500)
      : { data: [], error: null },
  ]);

  const firstError = schoolResult.error ?? learnersResult.error ?? sickbayResult.error ?? booksResult.error ?? loansResult.error;
  if (firstError) {
    console.error('Welfare workspace load failed:', firstError.message);
    return NextResponse.json({ error: 'Could not load welfare records.' }, { status: 500 });
  }

  return NextResponse.json({
    schoolName: schoolResult.data.name,
    canSickbay: isHealthStaff,
    canLibrary: isLibraryStaff,
    learners: learnersResult.data,
    sickbayLogs: sickbayResult.data,
    books: booksResult.data,
    loans: loansResult.data,
  });
}

export async function POST(request: Request) {
  const staff = await getStaffContext(['admin', 'principal', 'nurse', 'librarian'], 'sickbay_library');
  if (staff.authorized === false) {
    return NextResponse.json({ error: staff.message }, { status: staff.status });
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 });
  }
  const parsed = actionSchema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Welfare request is invalid.' }, { status: 400 });
  }

  const action = parsed.data;
  const supabase = createSupabaseAdminClient();
  if (action.type === 'sickbay' || action.type === 'notify-sickbay') {
    if (!['admin', 'principal', 'nurse'].includes(staff.role)) {
      return NextResponse.json({ error: 'Only authorized health staff can access sickbay records.' }, { status: 403 });
    }

    if (action.type === 'notify-sickbay') {
      try {
        const res = await queueSickbayNotification(
          staff.schoolId,
          action.logId,
          Boolean(action.markManualWhatsApp),
        );
        return NextResponse.json(res, { status: res.queued ? 202 : 200 });
      } catch (error: unknown) {
        console.error('Sickbay parent notification failed:', error instanceof Error ? error.message : 'unknown error');
        return NextResponse.json({ error: error instanceof Error ? error.message : 'Could not send parent notification.' }, { status: 400 });
      }
    }

    const { data: learner, error: learnerError } = await supabase
      .from('learners')
      .select('id, medical_allergies')
      .eq('school_id', staff.schoolId)
      .eq('id', action.learnerId)
      .eq('status', 'active')
      .maybeSingle();
    if (learnerError) {
      console.error('Sickbay learner lookup failed:', learnerError.message);
      return NextResponse.json({ error: 'Could not verify the learner.' }, { status: 500 });
    }
    if (!learner) return NextResponse.json({ error: 'Learner not found for this school.' }, { status: 404 });
    if (learner.medical_allergies?.trim() && !action.allergyAlertAcknowledged) {
      return NextResponse.json({ error: 'Review and acknowledge the learner allergy warning before saving treatment.' }, { status: 400 });
    }

    const { data: log, error } = await supabase
      .from('sickbay_logs')
      .insert({
        school_id: staff.schoolId,
        learner_id: action.learnerId,
        nurse_id: staff.userId,
        symptoms: action.symptoms,
        treatment_given: action.treatmentGiven,
        allergy_alert_acknowledged: action.allergyAlertAcknowledged,
      })
      .select('id')
      .single();
    if (error) {
      console.error('Sickbay log creation failed:', error.message);
      return NextResponse.json({ error: 'Could not save this sickbay visit.' }, { status: 500 });
    }

    if (action.notifyParent) {
      try {
        const notifyResult = await queueSickbayNotification(staff.schoolId, log.id, false);
        return NextResponse.json({
          saved: true,
          logId: log.id,
          parentNotificationQueued: notifyResult.queued,
          channel: notifyResult.channel,
          whatsappUrl: notifyResult.whatsappUrl,
          notificationError: notifyResult.error,
        }, { status: 201 });
      } catch (notifyError: unknown) {
        console.error('Sickbay visit saved but parent notification failed:', notifyError instanceof Error ? notifyError.message : 'unknown error');
        return NextResponse.json({
          saved: true,
          logId: log.id,
          parentNotificationQueued: false,
          notificationError: notifyError instanceof Error ? notifyError.message : 'Could not send parent notification.',
        }, { status: 201 });
      }
    }
    return NextResponse.json({ saved: true, logId: log.id, parentNotificationQueued: false }, { status: 201 });
  }

  if (!['admin', 'principal', 'librarian'].includes(staff.role)) {
    return NextResponse.json({ error: 'Only authorized library staff can manage books and loans.' }, { status: 403 });
  }

  if (action.type === 'notify-loan') {
    const [{ data: loan }, { data: school }] = await Promise.all([
      supabase
        .from('library_loans')
        .select('id, due_date, book:library_books(title), learner:learners(first_name, last_name, guardian:guardians(full_name, phone_e164))')
        .eq('school_id', staff.schoolId)
        .eq('id', action.loanId)
        .maybeSingle(),
      supabase.from('schools').select('name').eq('id', staff.schoolId).single(),
    ]);
    if (!loan || !school) {
      return NextResponse.json({ error: 'Library loan was not found.' }, { status: 404 });
    }
    const learnerObj = Array.isArray(loan.learner) ? loan.learner[0] : loan.learner;
    const bookObj = Array.isArray(loan.book) ? loan.book[0] : loan.book;
    const guardianObj = learnerObj?.guardian
      ? (Array.isArray(learnerObj.guardian) ? learnerObj.guardian[0] : learnerObj.guardian)
      : null;
    const phone = guardianObj?.phone_e164 ? normalizeKenyanPhone(guardianObj.phone_e164) : null;
    if (!phone) {
      return NextResponse.json({ error: 'No valid guardian phone number is linked to this learner.' }, { status: 400 });
    }

    const msg = `${school.name}: Reminder for ${guardianObj?.full_name || 'Parent'} — ${learnerObj?.first_name ?? 'your child'} has an overdue library book "${bookObj?.title ?? 'Library Book'}" (due ${loan.due_date}). Please arrange return.`;
    const whatsappUrl = buildWhatsAppUrl(phone, msg);

    if (action.markManualWhatsApp) {
      await supabase
        .from('library_loans')
        .update({ overdue_sms_sent: true })
        .eq('school_id', staff.schoolId)
        .eq('id', loan.id);
      return NextResponse.json({ queued: true, channel: 'manual_whatsapp', whatsappUrl });
    }

    const delivery = await deliverDirectGuardianAlert({
      schoolId: staff.schoolId,
      recipientPhone: phone,
      message: msg,
      purpose: 'library_overdue_alert',
      dedupeKey: `library:${loan.id}`,
    });
    if (delivery.delivered) {
      await supabase
        .from('library_loans')
        .update({ overdue_sms_sent: true })
        .eq('school_id', staff.schoolId)
        .eq('id', loan.id);
    }
    return NextResponse.json({
      queued: delivery.delivered,
      channel: delivery.channel,
      whatsappUrl,
      notificationError: delivery.error,
    });
  }

  if (action.type === 'book') {
    const { data, error } = await supabase
      .from('library_books')
      .insert({
        school_id: staff.schoolId,
        isbn: action.isbn || null,
        title: action.title,
        author: action.author,
        total_copies: action.totalCopies,
        available_copies: action.totalCopies,
      })
      .select('id, isbn, title, author, total_copies, available_copies')
      .single();
    if (error) {
      console.error('Library book creation failed:', error.message);
      return NextResponse.json({ error: 'Could not add this library book. Check the ISBN is not already registered.' }, { status: 400 });
    }
    return NextResponse.json({ book: data }, { status: 201 });
  }

  if (action.type === 'issue') {
    const { data, error } = await supabase.rpc('issue_library_book', {
      p_school_id: staff.schoolId,
      p_book_id: action.bookId,
      p_learner_id: action.learnerId,
      p_due_date: action.dueDate,
    });
    if (error) {
      console.error('Library book issue failed:', error.message);
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    return NextResponse.json({ loanId: data }, { status: 201 });
  }

  const { data, error } = await supabase.rpc('return_library_book', {
    p_school_id: staff.schoolId,
    p_loan_id: action.loanId,
  });
  if (error) {
    console.error('Library book return failed:', error.message);
    return NextResponse.json({ error: error.message }, { status: 400 });
  }
  return NextResponse.json({ returned: true, result: data });
}
