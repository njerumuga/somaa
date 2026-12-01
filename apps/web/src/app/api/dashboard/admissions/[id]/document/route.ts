import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createSupabaseAdminClient } from '../../../../../../lib/supabase-admin';
import { getStaffContext } from '../../../../../../lib/staff-auth';

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const staff = await getStaffContext(['admin', 'principal'], 'online_admissions');
  if (staff.authorized === false) {
    return NextResponse.json({ error: staff.message }, { status: staff.status });
  }

  const { id } = await context.params;
  if (!z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: 'Invalid application.' }, { status: 400 });
  }
  const supabase = createSupabaseAdminClient();
  const { data: application, error } = await supabase
    .from('admissions_applications')
    .select('birth_cert_url')
    .eq('school_id', staff.schoolId)
    .eq('id', id)
    .maybeSingle();
  if (error) {
    console.error('Admission document lookup failed:', error.message);
    return NextResponse.json({ error: 'Could not load this document.' }, { status: 500 });
  }
  const path = application?.birth_cert_url;
  if (!path || !path.startsWith(`${staff.schoolId}/`)) {
    return NextResponse.json({ error: 'Document not found.' }, { status: 404 });
  }

  const { data, error: signedUrlError } = await supabase.storage
    .from('admission-documents')
    .createSignedUrl(path, 300, { download: true });
  if (signedUrlError || !data?.signedUrl) {
    console.error('Admission document signing failed:', signedUrlError?.message);
    return NextResponse.json({ error: 'Could not create a secure document link.' }, { status: 500 });
  }
  return NextResponse.redirect(data.signedUrl);
}
