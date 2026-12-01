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
  createBookSchema,
  issueBookSchema,
  returnBookSchema,
]);

async function queueSickbayNotification(schoolId: string, logId: string) {
  const supabase = createSupabaseAdminClient();
  const { data: log, error: logError } = await supabase
    .from('sickbay_logs')
    .select('id, learner_id, parent_notified')
    .eq('school_id', schoolId)
    .eq('id', logId)
    .maybeSingle();
  if (logError) throw new Error(`Could not load sickbay notification: ${logError.message}`);
  if (!log) throw new Error('Sickbay record was not found for this school.');
  if (log.parent_notified) return { queued: true, alreadyQueued: true };

  const { data: learner, error: learnerError } = await supabase
    .from('learners')
    .select('id, guardian_id')
    .eq('school_id', schoolId)
    .eq('id', log.learner_id)
    .maybeSingle();
  if (learnerError) throw new Error(`Could not load learner contact: ${learnerError.message}`);
  if (!learner?.guardian_id) throw new Error('No guardian is linked to this learner.');

  const [guardianResult, schoolResult] = await Promise.all([
    supabase
      .from('guardians')
      .select('phone_e164')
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

  const workerResponse = await requestWorker('/internal/sms/bulk', {
    messages: [{
      schoolId,
      recipientPhone,
      purpose: 'sickbay_parent_alert',
      dedupeKey: `sickbay:${log.id}`,
      message: `${schoolResult.data.name}: Your child visited the school sickbay. Please contact the school office.`,
    }],
  });
  if (!workerResponse.ok) throw new Error(workerError(workerResponse.body));

  const { error: updateError } = await supabase
    .from('sickbay_logs')
    .update({ parent_notified: true })
    .eq('school_id', schoolId)
    .eq('id', log.id)
    .eq('parent_notified', false);
  if (updateError) throw new Error(`SMS was queued but sickbay notification status could not be saved: ${updateError.message}`);
  return { queued: true, alreadyQueued: false };
}

export async function GET() {
  const staff = await getStaffContext(['admin', 'principal', 'nurse', 'librarian'], 'sickbay_library');
  if (staff.authorized === false) {
    return NextResponse.json({ error: staff.message }, { status: staff.status });
  }

  const supabase = createSupabaseAdminClient();
  const isHealthStaff = ['admin', 'principal', 'nurse'].includes(staff.role);
  const isLibraryStaff = ['admin', 'principal', 'librarian'].includes(staff.role);
  const [learnersResult, sickbayResult, booksResult, loansResult] = await Promise.all([
    isHealthStaff
      ? supabase
          .from('learners')
          .select('id, admission_number, first_name, last_name, medical_allergies, guardian_id, stream:streams(grade_level, stream_name)')
          .eq('school_id', staff.schoolId)
          .eq('status', 'active')
          .order('admission_number')
          .range(0, 4999)
      : { data: [], error: null },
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
          .select('id, book_id, learner_id, issued_at, due_date, returned_at, overdue_sms_sent, book:library_books(title), learner:learners(admission_number, first_name, last_name)')
          .eq('school_id', staff.schoolId)
          .order('issued_at', { ascending: false })
          .limit(500)
      : { data: [], error: null },
  ]);

  const firstError = learnersResult.error ?? sickbayResult.error ?? booksResult.error ?? loansResult.error;
  if (firstError) {
    console.error('Welfare workspace load failed:', firstError.message);
    return NextResponse.json({ error: 'Could not load welfare records.' }, { status: 500 });
  }

  return NextResponse.json({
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
        return NextResponse.json(await queueSickbayNotification(staff.schoolId, action.logId), { status: 202 });
      } catch (error: unknown) {
        console.error('Sickbay parent notification enqueue failed:', error instanceof Error ? error.message : 'unknown error');
        return NextResponse.json({ error: error instanceof Error ? error.message : 'Could not queue parent notification.' }, { status: 503 });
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
        await queueSickbayNotification(staff.schoolId, log.id);
        return NextResponse.json({ saved: true, parentNotificationQueued: true }, { status: 201 });
      } catch (notifyError: unknown) {
        console.error('Sickbay visit saved but parent notification failed:', notifyError instanceof Error ? notifyError.message : 'unknown error');
        return NextResponse.json({
          saved: true,
          logId: log.id,
          parentNotificationQueued: false,
          notificationError: notifyError instanceof Error ? notifyError.message : 'Could not queue parent notification.',
        }, { status: 201 });
      }
    }
    return NextResponse.json({ saved: true, parentNotificationQueued: false }, { status: 201 });
  }

  if (!['admin', 'principal', 'librarian'].includes(staff.role)) {
    return NextResponse.json({ error: 'Only authorized library staff can manage books and loans.' }, { status: 403 });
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
