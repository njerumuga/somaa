import type { ReactNode } from 'react';
import { redirect } from 'next/navigation';
import { getStaffContext } from '../../../lib/staff-auth';

export default async function LessonPlansLayout({ children }: { children: ReactNode }) {
  const staff = await getStaffContext(['teacher', 'admin', 'principal'], null);
  if (staff.authorized === false) redirect('/dashboard');
  return children;
}
