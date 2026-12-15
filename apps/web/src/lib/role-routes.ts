import type { StaffRole } from '@somaa/shared';

const ROLE_ALLOWED_PREFIXES: Record<StaffRole, readonly string[]> = {
  admin: ['/dashboard'],
  principal: ['/dashboard'],
  teacher: [
    '/dashboard/students',
    '/dashboard/timetable',
    '/dashboard/attendance',
    '/dashboard/exams',
    '/dashboard/lesson-plans',
    '/dashboard/assessments',
  ],
  bursar: [
    '/dashboard/admissions',
    '/dashboard/fees',
    '/dashboard/payroll',
  ],
  nurse: ['/dashboard/welfare'],
  librarian: ['/dashboard/welfare'],
  gate: ['/dashboard/gate'],
  driver: ['/dashboard/transport'],
  staff: [],
};

export function canRoleAccessDashboardPath(role: StaffRole, pathname: string): boolean {
  if (role === 'admin' || role === 'principal') return true;
  if (pathname === '/dashboard' || pathname === '/dashboard/') return true;

  const allowed = ROLE_ALLOWED_PREFIXES[role] ?? [];
  return allowed.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}
