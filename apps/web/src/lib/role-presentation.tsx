import type { ReactNode } from 'react';
import { Megaphone, BookMarked, Briefcase, Compass, GraduationCap } from 'lucide-react';
import type { ClassRole } from '@campfire/shared';

export const ROLE_ICONS: Record<ClassRole, ReactNode> = {
  INSTRUCTOR: <Megaphone size={12} className="text-yellow-400" />,
  ASSISTANT: <BookMarked size={12} className="text-cyan-400" />,
  MANAGER: <Briefcase size={12} className="text-blue-400" />,
  MENTOR: <Compass size={12} className="text-green-400" />,
  STUDENT: <GraduationCap size={12} className="text-subtle-foreground" />,
};

export function getRoleIcon(role: string | undefined | null): ReactNode {
  if (!role || !(role in ROLE_ICONS)) return null;
  return ROLE_ICONS[role as ClassRole];
}
