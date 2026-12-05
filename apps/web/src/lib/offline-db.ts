'use client';

import Dexie, { type Table } from 'dexie';

export type OfflineSyncStatus = 'pending' | 'synced';
export type AttendanceStatus = 'present' | 'absent' | 'late';

export interface OfflineAttendanceRecord {
  id: string;
  school_id: string;
  learner_id: string;
  date: string;
  status: AttendanceStatus;
  sync_status: OfflineSyncStatus;
  client_updated_at: string;
}

export interface OfflineAssessmentRecord {
  id: string;
  school_id: string;
  term_id: string;
  stream_id: string;
  learner_id: string;
  subject_code: string;
  subject_name: string;
  score: number | null;
  teacher_remarks: string;
  sync_status: OfflineSyncStatus;
  client_updated_at: string;
}

export interface CachedClassroomRoster {
  id: string;
  school_id: string;
  stream_id: string;
  grade_level: string;
  stream_name: string;
  learners: Array<{
    id: string;
    admission_number: string;
    first_name: string;
    last_name: string;
  }>;
  refreshed_at: string;
}

export interface CachedClassroomContext {
  id: string;
  school_id: string;
  terms: Array<{
    id: string;
    academic_year: number;
    term_number: number;
    is_current: boolean;
  }>;
  streams: Array<{
    id: string;
    grade_level: string;
    stream_name: string;
  }>;
  refreshed_at: string;
}

class SomaaOfflineDB extends Dexie {
  offline_attendance!: Table<OfflineAttendanceRecord, string>;
  offline_assessments!: Table<OfflineAssessmentRecord, string>;
  classroom_rosters!: Table<CachedClassroomRoster, string>;
  classroom_contexts!: Table<CachedClassroomContext, string>;

  constructor() {
    super('SomaaOfflineDB');
    this.version(3).stores({
      offline_attendance:
        'id, school_id, learner_id, date, sync_status, client_updated_at, &[school_id+learner_id+date], [school_id+sync_status]',
      offline_assessments:
        'id, school_id, term_id, stream_id, learner_id, subject_code, sync_status, client_updated_at, [school_id+term_id+stream_id], [school_id+term_id+learner_id+subject_code], [school_id+sync_status]',
      classroom_rosters: 'id, school_id, stream_id',
      classroom_contexts: 'id, school_id',
    }).upgrade(async (transaction) => {
      const assessments = transaction.table<OfflineAssessmentRecord, string>('offline_assessments');
      const records = await assessments.toArray();
      const migrated = records.map((record) => ({
        ...record,
        id: isUuid(record.id) ? record.id : crypto.randomUUID(),
      }));
      if (migrated.some((record, index) => record.id !== records[index].id)) {
        await assessments.clear();
        await assessments.bulkPut(migrated);
      }
    });
  }
}

export const somaaOfflineDb = new SomaaOfflineDB();

function isUuid(value: string): boolean {
  return /^[\da-f]{8}-[\da-f]{4}-[1-8][\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(value);
}

async function findAssessmentRecord(input: {
  school_id: string;
  term_id: string;
  stream_id: string;
  learner_id: string;
  subject_code: string;
}): Promise<OfflineAssessmentRecord | undefined> {
  return somaaOfflineDb.offline_assessments
    .where('[school_id+term_id+stream_id]')
    .equals([input.school_id, input.term_id, input.stream_id])
    .filter((record) =>
      record.learner_id === input.learner_id
      && record.subject_code === input.subject_code)
    .first();
}

export async function cacheClassroomContext(input: Omit<CachedClassroomContext, 'id' | 'refreshed_at'>) {
  await somaaOfflineDb.classroom_contexts.put({
    ...input,
    id: input.school_id,
    refreshed_at: new Date().toISOString(),
  });
}

export async function cacheClassroomRoster(input: Omit<CachedClassroomRoster, 'id' | 'refreshed_at'>) {
  await somaaOfflineDb.classroom_rosters.put({
    ...input,
    id: `${input.school_id}:${input.stream_id}`,
    refreshed_at: new Date().toISOString(),
  });
}

export async function cacheAssessmentMarks(input: {
  schoolId: string;
  termId: string;
  streamId: string;
  subjectCode: string;
  subjectName: string;
  marks: Array<{
    learner_id: string;
    raw_score: number | null;
    teacher_remarks: string | null;
    client_updated_at?: string | null;
  }>;
}): Promise<void> {
  const rows: OfflineAssessmentRecord[] = [];
  for (const mark of input.marks) {
    const current = await findAssessmentRecord({
      school_id: input.schoolId,
      term_id: input.termId,
      stream_id: input.streamId,
      learner_id: mark.learner_id,
      subject_code: input.subjectCode,
    });
    if (current?.sync_status === 'pending') continue;
    rows.push({
      id: current?.id ?? crypto.randomUUID(),
      school_id: input.schoolId,
      term_id: input.termId,
      stream_id: input.streamId,
      learner_id: mark.learner_id,
      subject_code: input.subjectCode,
      subject_name: input.subjectName,
      score: mark.raw_score === null ? null : Number(mark.raw_score),
      teacher_remarks: mark.teacher_remarks ?? '',
      sync_status: 'synced',
      client_updated_at: mark.client_updated_at ?? new Date().toISOString(),
    });
  }
  if (rows.length) await somaaOfflineDb.offline_assessments.bulkPut(rows);
}

export async function saveAttendanceOffline(input: {
  schoolId: string;
  learnerId: string;
  date: string;
  status: AttendanceStatus;
}): Promise<OfflineAttendanceRecord> {
  const key = [input.schoolId, input.learnerId, input.date] as [string, string, string];
  const current = await somaaOfflineDb.offline_attendance
    .where('[school_id+learner_id+date]')
    .equals(key)
    .first();
  const row: OfflineAttendanceRecord = {
    id: current?.id ?? crypto.randomUUID(),
    school_id: input.schoolId,
    learner_id: input.learnerId,
    date: input.date,
    status: input.status,
    sync_status: 'pending',
    client_updated_at: new Date().toISOString(),
  };
  await somaaOfflineDb.offline_attendance.put(row);
  return row;
}

export async function saveAssessmentsOffline(
  input: Omit<OfflineAssessmentRecord, 'id' | 'sync_status' | 'client_updated_at'>[],
): Promise<void> {
  const now = new Date().toISOString();
  const rows: OfflineAssessmentRecord[] = [];
  for (const mark of input) {
    const current = await findAssessmentRecord(mark);
    rows.push({
      ...mark,
      id: current?.id ?? crypto.randomUUID(),
      sync_status: 'pending',
      client_updated_at: now,
    });
  }
  await somaaOfflineDb.offline_assessments.bulkPut(rows);
}

interface SyncRecordResult {
  client_record_id: string;
  record_type: 'attendance' | 'assessment';
  server_record: Record<string, unknown>;
}

const syncInProgress = new Map<string, Promise<number>>();

export async function syncPendingClassroomRecords(schoolId: string): Promise<number> {
  if (!navigator.onLine) return 0;
  const existingSync = syncInProgress.get(schoolId);
  if (existingSync) return existingSync;

  const sync = syncPendingClassroomRecordsForSchool(schoolId);
  syncInProgress.set(schoolId, sync);
  try {
    return await sync;
  } finally {
    if (syncInProgress.get(schoolId) === sync) syncInProgress.delete(schoolId);
  }
}

async function syncPendingClassroomRecordsForSchool(schoolId: string): Promise<number> {
  let synced = 0;
  const [attendance, assessments] = await Promise.all([
    somaaOfflineDb.offline_attendance
      .where('[school_id+sync_status]')
      .equals([schoolId, 'pending'])
      .toArray(),
    somaaOfflineDb.offline_assessments
      .where('[school_id+sync_status]')
      .equals([schoolId, 'pending'])
      .toArray(),
  ]);
  const records = [
    ...attendance.map((record) => ({
      record_type: 'attendance' as const,
      client_record_id: record.id,
      learner_id: record.learner_id,
      attendance_date: record.date,
      status: record.status,
      client_updated_at: record.client_updated_at,
    })),
    ...assessments.map((record) => ({
      record_type: 'assessment' as const,
      client_record_id: record.id,
      learner_id: record.learner_id,
      term_id: record.term_id,
      subject_code: record.subject_code,
      subject_name: record.subject_name,
      score: record.score,
      teacher_remarks: record.teacher_remarks,
      client_updated_at: record.client_updated_at,
    })),
  ];

  for (let offset = 0; offset < records.length; offset += 500) {
    const batch = records.slice(offset, offset + 500);
    const submittedAtById = new Map(batch.map((record) => [
      record.client_record_id,
      record.client_updated_at,
    ]));
    const response = await fetch('/api/sync/classroom', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ records: batch }),
    });
    const result: unknown = await response.json();
    if (!response.ok) {
      const message =
        typeof result === 'object' &&
        result !== null &&
        'error' in result &&
        typeof result.error === 'string'
          ? result.error
          : 'Could not synchronize classroom records.';
      throw new Error(message);
    }

    const responseRecords = (result as { records: SyncRecordResult[] }).records;
    let applied = 0;
    await somaaOfflineDb.transaction('rw', somaaOfflineDb.offline_attendance, somaaOfflineDb.offline_assessments, async () => {
      for (const syncedRecord of responseRecords) {
        if (syncedRecord.record_type === 'attendance') {
          const current = await somaaOfflineDb.offline_attendance.get(syncedRecord.client_record_id);
          if (
            current?.sync_status !== 'pending' ||
            current.client_updated_at !== submittedAtById.get(syncedRecord.client_record_id)
          ) continue;
          const server = syncedRecord.server_record;
          await somaaOfflineDb.offline_attendance.update(syncedRecord.client_record_id, {
            status: server.status as AttendanceStatus,
            date: String(server.date),
            client_updated_at: String(server.client_updated_at),
            sync_status: 'synced',
          });
          applied += 1;
        } else {
          const current = await somaaOfflineDb.offline_assessments.get(syncedRecord.client_record_id);
          if (
            current?.sync_status !== 'pending' ||
            current.client_updated_at !== submittedAtById.get(syncedRecord.client_record_id)
          ) continue;
          const server = syncedRecord.server_record;
          await somaaOfflineDb.offline_assessments.update(syncedRecord.client_record_id, {
            score: server.raw_score === null ? null : Number(server.raw_score),
            teacher_remarks: typeof server.teacher_remarks === 'string' ? server.teacher_remarks : '',
            client_updated_at: String(server.client_updated_at),
            sync_status: 'synced',
          });
          applied += 1;
        }
      }
    });
    synced += applied;
  }

  return synced;
}
