import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createSupabaseAdminClient } from '../../../../lib/supabase-admin';
import { getStaffContext } from '../../../../lib/staff-auth';

const noticeSchema = z.object({
  title: z.string().trim().min(1).max(160),
  body: z.string().trim().min(1).max(5000),
  isPublished: z.boolean(),
});

export async function GET() {
  const staff = await getStaffContext(['admin', 'principal']);
  if (staff.authorized === false) {
    return NextResponse.json({ error: staff.message }, { status: staff.status });
  }
  const { data, error } = await createSupabaseAdminClient()
    .from('school_notices')
    .select('id, title, body, is_published, published_at, created_at')
    .eq('school_id', staff.schoolId)
    .order('created_at', { ascending: false })
    .limit(50);
  if (error) {
    console.error('School notices load failed:', error.message);
    return NextResponse.json({ error: 'Could not load school notices.' }, { status: 500 });
  }
  return NextResponse.json({ notices: data });
}

export async function POST(request: Request) {
  const staff = await getStaffContext(['admin', 'principal']);
  if (staff.authorized === false) {
    return NextResponse.json({ error: staff.message }, { status: staff.status });
  }
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 });
  }
  const parsed = noticeSchema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Notice details are invalid.' }, { status: 400 });
  }

  const publishedAt = parsed.data.isPublished ? new Date().toISOString() : null;
  const { error } = await createSupabaseAdminClient().from('school_notices').insert({
    school_id: staff.schoolId,
    title: parsed.data.title,
    body: parsed.data.body,
    is_published: parsed.data.isPublished,
    published_at: publishedAt,
    created_by: staff.userId,
  });
  if (error) {
    console.error('School notice creation failed:', error.message);
    return NextResponse.json({ error: 'Could not save this school notice.' }, { status: 500 });
  }
  return NextResponse.json({ saved: true }, { status: 201 });
}
