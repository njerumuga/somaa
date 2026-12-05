export function normalizeStudentAdmissionNumber(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function studentPortalAlias(schoolId: string, admissionNumber: string): string {
  const schoolKey = schoolId.replaceAll('-', '').toLowerCase();
  const admissionKey = normalizeStudentAdmissionNumber(admissionNumber);
  return `student.${schoolKey}.${admissionKey}@student.somaa.local`;
}
