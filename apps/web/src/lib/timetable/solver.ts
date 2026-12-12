export type SlotType = 'lesson' | 'break' | 'lunch' | 'assembly' | 'clubs' | 'games';
export type AvailabilityWindow = 'any' | 'morning_only' | 'afternoon_only';

export interface BellSlot {
  id?: string;
  day_of_week: number;
  period_index: number;
  start_time: string;
  end_time: string;
  label: string;
  slot_type: SlotType;
  teacher_id?: string | null;
  notes?: string | null;
}

export interface SubjectLoad {
  id: string;
  stream_id: string;
  subject_name: string;
  teacher_id: string;
  lessons_per_week: number;
  double_lessons: number;
  preferred_room?: string | null;
  availability_window?: AvailabilityWindow | null;
  unavailable_days?: number[] | null;
}

export interface TimetableEntryDraft {
  day_of_week: number;
  period_index: number;
  stream_id: string;
  subject_name: string;
  teacher_id: string;
  room_name: string | null;
  is_locked: boolean;
}

export interface GenerationResult {
  entries: TimetableEntryDraft[];
  unplaced: Array<{
    stream_id: string;
    subject_name: string;
    teacher_id: string;
    missing_lessons: number;
    reason: string;
  }>;
  stats: {
    totalRequested: number;
    totalPlaced: number;
    collisions: number;
  };
}

interface LessonBlock {
  stream_id: string;
  subject_name: string;
  teacher_id: string;
  room_name: string | null;
  length: 1 | 2;
  load_id: string;
  availability_window: AvailabilityWindow;
  unavailable_days: number[];
}

function key(a: string | number, b: string | number, c?: string | number) {
  return c === undefined ? `${a}:${b}` : `${a}:${b}:${c}`;
}

export function generateCollisionFreeTimetable(
  bellSlots: BellSlot[],
  loads: SubjectLoad[],
  lockedEntries: TimetableEntryDraft[] = [],
): GenerationResult {
  const days = [...new Set(bellSlots.map((s) => s.day_of_week))].sort((a, b) => a - b);
  const sortedSlots = [...bellSlots].sort((a, b) =>
    a.day_of_week === b.day_of_week
      ? a.period_index - b.period_index
      : a.day_of_week - b.day_of_week,
  );

  // Determine lunch cutoff per day so "morning_only" and "afternoon_only" are exact
  const lunchPeriodByDay = new Map<number, number>();
  for (const day of days) {
    const lunch = sortedSlots.find((s) => s.day_of_week === day && s.slot_type === 'lunch');
    if (lunch) {
      lunchPeriodByDay.set(day, lunch.period_index);
    } else {
      // Fallback: midpoint of periods on that day
      const dayPeriods = sortedSlots.filter((s) => s.day_of_week === day).map((s) => s.period_index);
      const mid = dayPeriods[Math.floor(dayPeriods.length / 2)] ?? 8;
      lunchPeriodByDay.set(day, mid);
    }
  }

  const lessonSlotsByDay = new Map<number, BellSlot[]>();
  const validLessonPeriods = new Set<string>();
  const contiguousNextPeriod = new Map<string, number>();

  for (const day of days) {
    const dayAll = sortedSlots.filter((s) => s.day_of_week === day);
    const dayLessons = dayAll.filter((s) => s.slot_type === 'lesson');
    lessonSlotsByDay.set(day, dayLessons);

    for (let i = 0; i < dayAll.length; i += 1) {
      const curr = dayAll[i];
      if (curr.slot_type !== 'lesson') continue;
      validLessonPeriods.add(key(day, curr.period_index));
      const next = dayAll[i + 1];
      if (next && next.slot_type === 'lesson' && next.period_index === curr.period_index + 1) {
        contiguousNextPeriod.set(key(day, curr.period_index), next.period_index);
      }
    }
  }

  const streamBusy = new Set<string>();
  const teacherBusy = new Set<string>();
  const roomBusy = new Set<string>();
  const subjectDayCount = new Map<string, number>();

  for (const slot of sortedSlots) {
    if (slot.slot_type !== 'lesson' && slot.teacher_id) {
      teacherBusy.add(key(slot.teacher_id, slot.day_of_week, slot.period_index));
    }
  }

  const placed: TimetableEntryDraft[] = [];
  const lockedCountByLoad = new Map<string, number>();

  for (const entry of lockedEntries) {
    if (!validLessonPeriods.has(key(entry.day_of_week, entry.period_index))) continue;
    const sKey = key(entry.stream_id, entry.day_of_week, entry.period_index);
    const tKey = key(entry.teacher_id, entry.day_of_week, entry.period_index);
    const rKey = entry.room_name ? key(entry.room_name.trim().toLowerCase(), entry.day_of_week, entry.period_index) : '';
    if (streamBusy.has(sKey) || teacherBusy.has(tKey) || (rKey && roomBusy.has(rKey))) {
      continue;
    }
    streamBusy.add(sKey);
    teacherBusy.add(tKey);
    if (rKey) roomBusy.add(rKey);

    const sdKey = key(entry.stream_id, entry.subject_name, entry.day_of_week);
    subjectDayCount.set(sdKey, (subjectDayCount.get(sdKey) ?? 0) + 1);
    placed.push({ ...entry, is_locked: true });

    const matchedLoad = loads.find(
      (l) => l.stream_id === entry.stream_id && l.subject_name === entry.subject_name,
    );
    if (matchedLoad) {
      lockedCountByLoad.set(matchedLoad.id, (lockedCountByLoad.get(matchedLoad.id) ?? 0) + 1);
    }
  }

  const blocks: LessonBlock[] = [];
  let totalRequested = 0;

  for (const load of loads) {
    totalRequested += load.lessons_per_week;
    const alreadyLocked = lockedCountByLoad.get(load.id) ?? 0;
    let remaining = Math.max(0, load.lessons_per_week - alreadyLocked);
    const maxDoubles = Math.min(load.double_lessons, Math.floor(remaining / 2));
    const windowPref = load.availability_window ?? 'any';
    const unavailDays = load.unavailable_days ?? [];

    for (let d = 0; d < maxDoubles; d += 1) {
      blocks.push({
        stream_id: load.stream_id,
        subject_name: load.subject_name,
        teacher_id: load.teacher_id,
        room_name: load.preferred_room?.trim() || null,
        length: 2,
        load_id: load.id,
        availability_window: windowPref,
        unavailable_days: unavailDays,
      });
      remaining -= 2;
    }
    for (let s = 0; s < remaining; s += 1) {
      blocks.push({
        stream_id: load.stream_id,
        subject_name: load.subject_name,
        teacher_id: load.teacher_id,
        room_name: load.preferred_room?.trim() || null,
        length: 1,
        load_id: load.id,
        availability_window: windowPref,
        unavailable_days: unavailDays,
      });
    }
  }

  const teacherWeeklyLessons = new Map<string, number>();
  for (const load of loads) {
    teacherWeeklyLessons.set(
      load.teacher_id,
      (teacherWeeklyLessons.get(load.teacher_id) ?? 0) + load.lessons_per_week,
    );
  }

  // Schedule tightest constraints first: restricted availability windows, double lessons, special rooms, busy teachers
  blocks.sort((a, b) => {
    const restrA = (a.availability_window !== 'any' ? 2 : 0) + (a.unavailable_days.length > 0 ? 1 : 0);
    const restrB = (b.availability_window !== 'any' ? 2 : 0) + (b.unavailable_days.length > 0 ? 1 : 0);
    if (restrB !== restrA) return restrB - restrA;
    if (b.length !== a.length) return b.length - a.length;
    const roomA = a.room_name ? 1 : 0;
    const roomB = b.room_name ? 1 : 0;
    if (roomB !== roomA) return roomB - roomA;
    return (teacherWeeklyLessons.get(b.teacher_id) ?? 0) - (teacherWeeklyLessons.get(a.teacher_id) ?? 0);
  });

  const unplacedMap = new Map<
    string,
    { stream_id: string; subject_name: string; teacher_id: string; missing_lessons: number }
  >();

  for (const block of blocks) {
    interface Candidate {
      day: number;
      periods: number[];
      score: number;
    }
    const candidates: Candidate[] = [];

    for (const day of days) {
      if (block.unavailable_days.includes(day)) continue;
      const dayLessons = lessonSlotsByDay.get(day) ?? [];
      const lunchPeriod = lunchPeriodByDay.get(day) ?? 8;
      const sameSubjectToday = subjectDayCount.get(key(block.stream_id, block.subject_name, day)) ?? 0;

      for (const slot of dayLessons) {
        const periods = [slot.period_index];
        if (block.length === 2) {
          const nextP = contiguousNextPeriod.get(key(day, slot.period_index));
          if (!nextP) continue;
          periods.push(nextP);
        }

        // Enforce morning_only / afternoon_only teacher availability
        if (block.availability_window === 'morning_only' && periods.some((p) => p >= lunchPeriod)) {
          continue;
        }
        if (block.availability_window === 'afternoon_only' && periods.some((p) => p <= lunchPeriod)) {
          continue;
        }

        const fits = periods.every((p) => {
          const sKey = key(block.stream_id, day, p);
          const tKey = key(block.teacher_id, day, p);
          const rKey = block.room_name ? key(block.room_name.toLowerCase(), day, p) : '';
          return !streamBusy.has(sKey) && !teacherBusy.has(tKey) && (!rKey || !roomBusy.has(rKey));
        });

        if (!fits) continue;

        const streamDailyLoad = dayLessons.filter((l) =>
          streamBusy.has(key(block.stream_id, day, l.period_index)),
        ).length;
        const teacherDailyLoad = dayLessons.filter((l) =>
          teacherBusy.has(key(block.teacher_id, day, l.period_index)),
        ).length;

        // Strongly prefer filling earlier periods cleanly and spreading subjects across the week
        const score = sameSubjectToday * 120 + streamDailyLoad * 4 + teacherDailyLoad * 3 + slot.period_index * 0.5;
        candidates.push({ day, periods, score });
      }
    }

    candidates.sort((a, b) => a.score - b.score);
    const chosen = candidates[0];

    if (!chosen) {
      const existing = unplacedMap.get(block.load_id);
      if (existing) {
        existing.missing_lessons += block.length;
      } else {
        unplacedMap.set(block.load_id, {
          stream_id: block.stream_id,
          subject_name: block.subject_name,
          teacher_id: block.teacher_id,
          missing_lessons: block.length,
        });
      }
      continue;
    }

    for (const p of chosen.periods) {
      streamBusy.add(key(block.stream_id, chosen.day, p));
      teacherBusy.add(key(block.teacher_id, chosen.day, p));
      if (block.room_name) {
        roomBusy.add(key(block.room_name.toLowerCase(), chosen.day, p));
      }
      placed.push({
        day_of_week: chosen.day,
        period_index: p,
        stream_id: block.stream_id,
        subject_name: block.subject_name,
        teacher_id: block.teacher_id,
        room_name: block.room_name,
        is_locked: false,
      });
    }

    const sdKey = key(block.stream_id, block.subject_name, chosen.day);
    subjectDayCount.set(sdKey, (subjectDayCount.get(sdKey) ?? 0) + block.length);
  }

  const unplaced = [...unplacedMap.values()].map((item) => ({
    ...item,
    reason:
      'Not enough collision-free lesson slots matching this teacher’s availability window and weekly load.',
  }));

  return {
    entries: placed.sort((a, b) =>
      a.day_of_week !== b.day_of_week
        ? a.day_of_week - b.day_of_week
        : a.period_index !== b.period_index
          ? a.period_index - b.period_index
          : a.stream_id.localeCompare(b.stream_id),
    ),
    unplaced,
    stats: {
      totalRequested,
      totalPlaced: placed.length,
      collisions: 0,
    },
  };
}

export function buildPresetBellSlots(preset: 'primary' | 'secondary'): BellSlot[] {
  const days = [1, 2, 3, 4, 5];
  const slots: BellSlot[] = [];

  for (const day of days) {
    if (preset === 'primary') {
      const template: Array<Omit<BellSlot, 'day_of_week'>> = [
        { period_index: 1, start_time: '08:00', end_time: '08:20', label: day === 1 || day === 5 ? 'Morning Assembly' : 'Morning Prep / Reading', slot_type: 'assembly' },
        { period_index: 2, start_time: '08:20', end_time: '08:55', label: 'Lesson 1', slot_type: 'lesson' },
        { period_index: 3, start_time: '08:55', end_time: '09:30', label: 'Lesson 2', slot_type: 'lesson' },
        { period_index: 4, start_time: '09:30', end_time: '09:45', label: 'Short Break', slot_type: 'break' },
        { period_index: 5, start_time: '09:45', end_time: '10:20', label: 'Lesson 3', slot_type: 'lesson' },
        { period_index: 6, start_time: '10:20', end_time: '10:55', label: 'Lesson 4', slot_type: 'lesson' },
        { period_index: 7, start_time: '10:55', end_time: '11:25', label: 'Tea Break', slot_type: 'break' },
        { period_index: 8, start_time: '11:25', end_time: '12:00', label: 'Lesson 5', slot_type: 'lesson' },
        { period_index: 9, start_time: '12:00', end_time: '12:35', label: 'Lesson 6', slot_type: 'lesson' },
        { period_index: 10, start_time: '12:35', end_time: '14:00', label: 'Lunch Break', slot_type: 'lunch' },
        { period_index: 11, start_time: '14:00', end_time: '14:35', label: 'Lesson 7', slot_type: 'lesson' },
        { period_index: 12, start_time: '14:35', end_time: '15:10', label: 'Lesson 8', slot_type: 'lesson' },
        {
          period_index: 13,
          start_time: '15:10',
          end_time: '16:15',
          label: day === 3 ? 'Clubs & Societies' : 'Games & Physical Education',
          slot_type: day === 3 ? 'clubs' : 'games',
        },
      ];
      for (const item of template) {
        slots.push({ day_of_week: day, ...item });
      }
    } else {
      const template: Array<Omit<BellSlot, 'day_of_week'>> = [
        { period_index: 1, start_time: '07:45', end_time: '08:05', label: day === 1 || day === 5 ? 'School Assembly' : 'Morning Prep', slot_type: 'assembly' },
        { period_index: 2, start_time: '08:05', end_time: '08:45', label: 'Lesson 1', slot_type: 'lesson' },
        { period_index: 3, start_time: '08:45', end_time: '09:25', label: 'Lesson 2', slot_type: 'lesson' },
        { period_index: 4, start_time: '09:25', end_time: '09:40', label: 'Short Break', slot_type: 'break' },
        { period_index: 5, start_time: '09:40', end_time: '10:20', label: 'Lesson 3', slot_type: 'lesson' },
        { period_index: 6, start_time: '10:20', end_time: '11:00', label: 'Lesson 4', slot_type: 'lesson' },
        { period_index: 7, start_time: '11:00', end_time: '11:30', label: 'Tea Break', slot_type: 'break' },
        { period_index: 8, start_time: '11:30', end_time: '12:10', label: 'Lesson 5', slot_type: 'lesson' },
        { period_index: 9, start_time: '12:10', end_time: '12:50', label: 'Lesson 6', slot_type: 'lesson' },
        { period_index: 10, start_time: '12:50', end_time: '14:00', label: 'Lunch Break', slot_type: 'lunch' },
        { period_index: 11, start_time: '14:00', end_time: '14:40', label: 'Lesson 7', slot_type: 'lesson' },
        { period_index: 12, start_time: '14:40', end_time: '15:20', label: 'Lesson 8', slot_type: 'lesson' },
        { period_index: 13, start_time: '15:20', end_time: '16:00', label: 'Lesson 9', slot_type: 'lesson' },
        {
          period_index: 14,
          start_time: '16:00',
          end_time: '17:00',
          label: day === 3 ? 'Clubs & Societies' : 'Games & Co-Curricular',
          slot_type: day === 3 ? 'clubs' : 'games',
        },
      ];
      for (const item of template) {
        slots.push({ day_of_week: day, ...item });
      }
    }
  }

  return slots;
}
