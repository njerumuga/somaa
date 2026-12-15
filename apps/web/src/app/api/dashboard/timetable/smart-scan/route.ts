import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createSupabaseAdminClient } from '../../../../../lib/supabase-admin';
import { getStaffContext } from '../../../../../lib/staff-auth';
import { extractTimetableWithGemini } from '../../../../../lib/smart-timetable-extract';

export const maxDuration = 60;

const syncSchema = z.object({
  replaceExistingBell: z.boolean().optional().default(false),
  replaceExistingLoads: z.boolean().optional().default(false),
  replaceExistingEntries: z.boolean().optional().default(false),
  bellSlots: z
    .array(
      z.object({
        day_of_week: z.number().int().min(1).max(6),
        period_index: z.number().int().min(1).max(20),
        start_time: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/),
        end_time: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/),
        label: z.string().trim().min(1).max(80),
        slot_type: z.enum(['lesson', 'break', 'lunch', 'assembly', 'clubs', 'games']),
      }),
    )
    .max(200),
  subjectLoads: z
    .array(
      z.object({
        grade_level: z.string().trim().min(1).max(60),
        stream_name: z.string().trim().min(1).max(60),
        subject_name: z.string().trim().min(1).max(100),
        teacher_id: z.string().uuid().nullable().optional(),
        teacher_name: z.string().trim().max(120).optional().default(''),
        lessons_per_week: z.number().int().min(1).max(20),
        double_lessons: z.number().int().min(0).max(5).optional().default(0),
        preferred_room: z.string().trim().max(80).optional().default(''),
        availability_window: z.enum(['any', 'morning_only', 'afternoon_only']).optional().default('any'),
        unavailable_days: z.array(z.number().int().min(1).max(6)).optional().default([]),
      }),
    )
    .max(1000)
    .optional()
    .default([]),
  entries: z
    .array(
      z.object({
        grade_level: z.string().trim().min(1).max(60),
        stream_name: z.string().trim().min(1).max(60),
        day_of_week: z.number().int().min(1).max(6),
        period_index: z.number().int().min(1).max(20),
        subject_name: z.string().trim().min(1).max(100),
        teacher_id: z.string().uuid().nullable().optional(),
        teacher_name: z.string().trim().max(120).optional().default(''),
        room_name: z.string().trim().max(80).optional().default(''),
      }),
    )
    .max(1500),
});

function toTitleCase(raw: string): string {
  return raw
    .trim()
    .replace(/\s+/g, ' ')
    .split(' ')
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1).toLowerCase() : ''))
    .join(' ');
}

export async function POST(request: Request) {
  const staff = await getStaffContext(['admin', 'principal']);
  if (staff.authorized === false) {
    return NextResponse.json({ error: staff.message }, { status: staff.status });
  }

  const contentType = (request.headers.get('content-type') ?? '').toLowerCase();

  // Mode 1: JSON sync from the interactive Review & Edit modal
  if (contentType.includes('application/json')) {
    let payload: unknown;
    try {
      payload = await request.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON sync payload.' }, { status: 400 });
    }

    const parsed = syncSchema.safeParse(payload);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? 'Invalid timetable sync rows.' },
        { status: 400 },
      );
    }

    const {
      bellSlots,
      subjectLoads,
      entries,
      replaceExistingBell,
      replaceExistingLoads,
      replaceExistingEntries,
    } = parsed.data;

    if (bellSlots.length === 0 && subjectLoads.length === 0 && entries.length === 0) {
      return NextResponse.json(
        { error: 'Add at least one bell slot, subject allocation, or timetable lesson to sync.' },
        { status: 400 },
      );
    }

    const supabase = createSupabaseAdminClient();

    // 1. Sync Bell Slots
    if (bellSlots.length > 0) {
      if (replaceExistingBell) {
        await supabase.from('timetable_bell_schedules').delete().eq('school_id', staff.schoolId);
      }
      const dedupBell = new Map<string, (typeof bellSlots)[number]>();
      for (const b of bellSlots) {
        dedupBell.set(`${b.day_of_week}:${b.period_index}`, b);
      }
      const bellRows = Array.from(dedupBell.values()).map((b) => ({
        school_id: staff.schoolId,
        day_of_week: b.day_of_week,
        period_index: b.period_index,
        start_time: b.start_time,
        end_time: b.end_time,
        label: b.label,
        slot_type: b.slot_type,
        teacher_id: null,
        notes: null,
      }));
      const { error: bellError } = await supabase
        .from('timetable_bell_schedules')
        .upsert(bellRows, { onConflict: 'school_id,day_of_week,period_index' });
      if (bellError) {
        console.error('Smart timetable bell upsert failed:', bellError.message);
        return NextResponse.json({ error: 'Could not save extracted bell schedule.' }, { status: 500 });
      }
    }

    // Load streams and teachers once if subjectLoads or entries are present
    let savedLoads = 0;
    let savedEntries = 0;

    if (subjectLoads.length > 0 || entries.length > 0) {
      const [{ data: existingStreams }, { data: staffRows }] = await Promise.all([
        supabase.from('streams').select('id, grade_level, stream_name').eq('school_id', staff.schoolId),
        supabase
          .from('staff_profiles')
          .select('id, full_name, role')
          .eq('school_id', staff.schoolId)
          .eq('is_active', true),
      ]);

      const streamByKey = new Map<string, string>();
      for (const s of existingStreams ?? []) {
        streamByKey.set(`${s.grade_level.trim().toLowerCase()}::${s.stream_name.trim().toLowerCase()}`, s.id);
      }

      const missingStreams = new Map<string, { school_id: string; grade_level: string; stream_name: string }>();
      for (const item of [...subjectLoads, ...entries]) {
        const g = item.grade_level.trim();
        const st = toTitleCase(item.stream_name);
        const key = `${g.toLowerCase()}::${st.toLowerCase()}`;
        if (!streamByKey.has(key) && !missingStreams.has(key)) {
          missingStreams.set(key, { school_id: staff.schoolId, grade_level: g, stream_name: st });
        }
      }

      if (missingStreams.size > 0) {
        const { data: createdStreams, error: streamErr } = await supabase
          .from('streams')
          .insert(Array.from(missingStreams.values()))
          .select('id, grade_level, stream_name');
        if (streamErr) {
          console.error('Auto stream creation failed:', streamErr.message);
          return NextResponse.json({ error: 'Could not create missing streams for timetable.' }, { status: 500 });
        }
        for (const s of createdStreams ?? []) {
          streamByKey.set(`${s.grade_level.trim().toLowerCase()}::${s.stream_name.trim().toLowerCase()}`, s.id);
        }
      }

      const activeStaff = staffRows ?? [];
      const fallbackTeacherId =
        activeStaff.find((t) => t.id === staff.userId)?.id ?? activeStaff[0]?.id ?? staff.userId;

      function resolveTeacherId(explicitId: string | null | undefined, nameHint: string): string {
        if (explicitId && activeStaff.some((s) => s.id === explicitId)) return explicitId;
        const clean = nameHint.toLowerCase().replace(/^(mr|mrs|ms|miss|tr|teacher|prof|dr)\.?\s+/i, '').trim();
        if (clean) {
          const exact = activeStaff.find((s) => s.full_name.toLowerCase().includes(clean));
          if (exact) return exact.id;
          const token = clean.split(/\s+/).find((part) => part.length >= 3);
          if (token) {
            const partial = activeStaff.find((s) => s.full_name.toLowerCase().includes(token));
            if (partial) return partial.id;
          }
        }
        return fallbackTeacherId;
      }

      // 2. Sync Subject Loads (Tab 2 allocations for Auto-Generate)
      if (subjectLoads.length > 0) {
        if (replaceExistingLoads) {
          await supabase.from('timetable_subject_loads').delete().eq('school_id', staff.schoolId);
        }

        const dedupLoads = new Map<
          string,
          {
            school_id: string;
            stream_id: string;
            subject_name: string;
            teacher_id: string;
            lessons_per_week: number;
            double_lessons: number;
            preferred_room: string | null;
            availability_window: 'any' | 'morning_only' | 'afternoon_only';
            unavailable_days: number[];
          }
        >();

        for (const l of subjectLoads) {
          const g = l.grade_level.trim();
          const st = toTitleCase(l.stream_name);
          const streamId = streamByKey.get(`${g.toLowerCase()}::${st.toLowerCase()}`);
          if (!streamId) continue;

          dedupLoads.set(`${streamId}:${l.subject_name.trim().toLowerCase()}`, {
            school_id: staff.schoolId,
            stream_id: streamId,
            subject_name: l.subject_name.trim(),
            teacher_id: resolveTeacherId(l.teacher_id, l.teacher_name),
            lessons_per_week: l.lessons_per_week,
            double_lessons: l.double_lessons,
            preferred_room: l.preferred_room.trim() || null,
            availability_window: l.availability_window,
            unavailable_days: l.unavailable_days,
          });
        }

        const loadRows = Array.from(dedupLoads.values());
        if (loadRows.length > 0) {
          const { error: loadErr } = await supabase
            .from('timetable_subject_loads')
            .upsert(loadRows, { onConflict: 'school_id,stream_id,subject_name' });
          if (loadErr) {
            console.error('Smart timetable subject loads upsert failed:', loadErr.message);
            return NextResponse.json({ error: 'Could not save extracted subject allocations.' }, { status: 500 });
          }
          savedLoads = loadRows.length;
        }
      }

      // 3. Sync Timetable Grid Entries
      if (entries.length > 0) {
        if (replaceExistingEntries) {
          await supabase.from('timetable_entries').delete().eq('school_id', staff.schoolId);
        }

        const dedupEntries = new Map<
          string,
          {
            school_id: string;
            day_of_week: number;
            period_index: number;
            stream_id: string;
            subject_name: string;
            teacher_id: string;
            room_name: string | null;
            is_locked: boolean;
          }
        >();

        for (const e of entries) {
          const g = e.grade_level.trim();
          const st = toTitleCase(e.stream_name);
          const streamId = streamByKey.get(`${g.toLowerCase()}::${st.toLowerCase()}`);
          if (!streamId) continue;

          dedupEntries.set(`${streamId}:${e.day_of_week}:${e.period_index}`, {
            school_id: staff.schoolId,
            day_of_week: e.day_of_week,
            period_index: e.period_index,
            stream_id: streamId,
            subject_name: e.subject_name.trim(),
            teacher_id: resolveTeacherId(e.teacher_id, e.teacher_name),
            room_name: e.room_name.trim() || null,
            is_locked: false,
          });
        }

        const entryRows = Array.from(dedupEntries.values());
        if (entryRows.length > 0) {
          const { error: entryErr } = await supabase
            .from('timetable_entries')
            .upsert(entryRows, { onConflict: 'school_id,stream_id,day_of_week,period_index' });
          if (entryErr) {
            console.error('Smart timetable entries upsert failed:', entryErr.message);
            return NextResponse.json({ error: 'Could not save extracted timetable entries.' }, { status: 500 });
          }
          savedEntries = entryRows.length;
        }
      }
    }

    return NextResponse.json({
      ok: true,
      savedBellSlots: bellSlots.length,
      savedLoads,
      savedEntries,
    });
  }

  // Mode 2: Multipart file upload -> AI extraction preview
  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ error: 'Upload an image, PDF, Word, or CSV timetable file.' }, { status: 400 });
  }

  const file = formData.get('file');
  if (!(file instanceof File) || file.size === 0) {
    return NextResponse.json({ error: 'Choose a timetable file to scan.' }, { status: 400 });
  }
  if (file.size > 12_000_000) {
    return NextResponse.json({ error: 'Files must be smaller than 12 MB.' }, { status: 413 });
  }

  const defaultGrade = String(formData.get('defaultGrade') ?? '').trim();
  const defaultStream = String(formData.get('defaultStream') ?? '').trim();

  try {
    const arrayBuffer = await file.arrayBuffer();
    const extracted = await extractTimetableWithGemini({
      fileBytes: new Uint8Array(arrayBuffer),
      mimeType: file.type,
      fileName: file.name,
      defaultGrade: defaultGrade || undefined,
      defaultStream: defaultStream || undefined,
    });

    if (
      extracted.bellSlots.length === 0 &&
      extracted.subjectLoads.length === 0 &&
      extracted.entries.length === 0
    ) {
      return NextResponse.json(
        { error: 'No bell times, subject allocations, or timetable lessons were detected. Try a clearer photo or file.' },
        { status: 422 },
      );
    }

    return NextResponse.json(extracted);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Smart timetable scan failed.' },
      { status: 500 },
    );
  }
}
