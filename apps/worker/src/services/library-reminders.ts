import { normalizeKenyanPhone } from '@somaa/shared';
import { getSupabaseAdmin } from '../lib/runtime';
import { queueSmsMessage } from './sms';

interface Loan {
  id: string;
  school_id: string;
  learner_id: string;
  book_id: string;
  due_date: string;
}

interface Learner {
  id: string;
  guardian_id: string | null;
  first_name: string;
  last_name: string;
}

export async function sendOverdueLibraryReminders(): Promise<number> {
  const supabase = getSupabaseAdmin();
  const today = new Date().toISOString().slice(0, 10);
  const { data: loans, error: loansError } = await supabase
    .from('library_loans')
    .select('id, school_id, learner_id, book_id, due_date')
    .is('returned_at', null)
    .eq('overdue_sms_sent', false)
    .lt('due_date', today)
    .order('due_date')
    .range(0, 1999);
  if (loansError) throw new Error(`Could not load overdue library loans: ${loansError.message}`);
  if (!loans.length) return 0;

  const schoolIds = [...new Set(loans.map((loan: Loan) => loan.school_id))];
  const schoolsById = new Map<string, string>();
  const learnersByKey = new Map<string, Learner>();
  const guardiansByKey = new Map<string, string>();
  const booksByKey = new Map<string, string>();

  for (const schoolId of schoolIds) {
    const schoolLoans = loans.filter((loan: Loan) => loan.school_id === schoolId);
    const learnerIds = [...new Set(schoolLoans.map((loan: Loan) => loan.learner_id))];
    const bookIds = [...new Set(schoolLoans.map((loan: Loan) => loan.book_id))];
    const [schoolResult, learnersResult, booksResult] = await Promise.all([
      supabase.from('schools').select('name').eq('id', schoolId).maybeSingle(),
      supabase
        .from('learners')
        .select('id, guardian_id, first_name, last_name')
        .eq('school_id', schoolId)
        .in('id', learnerIds),
      supabase
        .from('library_books')
        .select('id, title')
        .eq('school_id', schoolId)
        .in('id', bookIds),
    ]);
    if (schoolResult.error || learnersResult.error || booksResult.error) {
      throw new Error('Could not load school, learner, or book details for overdue notices.');
    }
    if (schoolResult.data) schoolsById.set(schoolId, schoolResult.data.name);
    for (const learner of learnersResult.data) learnersByKey.set(`${schoolId}:${learner.id}`, learner);
    for (const book of booksResult.data) booksByKey.set(`${schoolId}:${book.id}`, book.title);

    const guardianIds = [...new Set(learnersResult.data.flatMap((learner) => learner.guardian_id ? [learner.guardian_id] : []))];
    if (guardianIds.length) {
      const { data: guardians, error: guardiansError } = await supabase
        .from('guardians')
        .select('id, phone_e164')
        .eq('school_id', schoolId)
        .in('id', guardianIds);
      if (guardiansError) throw new Error(`Could not load guardian details for overdue notices: ${guardiansError.message}`);
      for (const guardian of guardians) {
        guardiansByKey.set(`${schoolId}:${guardian.id}`, guardian.phone_e164);
      }
    }
  }

  let queued = 0;
  for (let offset = 0; offset < loans.length; offset += 50) {
    const batch = loans.slice(offset, offset + 50) as Loan[];
    const results = await Promise.all(batch.map(async (loan) => {
      const learner = learnersByKey.get(`${loan.school_id}:${loan.learner_id}`);
      const schoolName = schoolsById.get(loan.school_id);
      const rawPhone = learner?.guardian_id
        ? guardiansByKey.get(`${loan.school_id}:${learner.guardian_id}`)
        : undefined;
      const phone = rawPhone ? normalizeKenyanPhone(rawPhone) : null;
      if (!learner || !schoolName || !phone) return null;

      await queueSmsMessage({
        schoolId: loan.school_id,
        recipientPhone: phone,
        purpose: 'library_overdue_reminder',
        dedupeKey: `library-overdue:${loan.id}`,
        message: `${schoolName}: ${learner.first_name} ${learner.last_name} has an overdue library book "${booksByKey.get(`${loan.school_id}:${loan.book_id}`) ?? 'library book'}", due ${loan.due_date}. Please return it to the school library.`,
      });
      return loan;
    }));

    queued += results.filter((loan) => loan !== null).length;
  }
  return queued;
}
