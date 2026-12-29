import {
  FileSpreadsheet,
  FileText,
  History,
  LayoutDashboard,
  MailCheck,
  PlusCircle,
  Settings,
  SlidersHorizontal,
  LucideIcon,
} from 'lucide-react';

export interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
}

export const NAV_ITEMS: NavItem[] = [
  { label: 'Dashboard', href: '/', icon: LayoutDashboard },
  { label: 'Add Job', href: '/add-job', icon: PlusCircle },
  { label: 'Bulk Job Import', href: '/bulk-import', icon: FileSpreadsheet },
  { label: 'Resume Manager', href: '/resumes', icon: FileText },
  { label: 'Job Preferences', href: '/preferences', icon: SlidersHorizontal },
  { label: 'Email Review Queue', href: '/review-queue', icon: MailCheck },
  { label: 'Application History', href: '/history', icon: History },
  { label: 'Settings', href: '/settings', icon: Settings },
];
