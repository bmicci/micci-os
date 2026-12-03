import { redirect } from 'next/navigation'
import { requireOwnerPage } from '@/lib/supabase/require-user'

// The job search is over; its people and companies live at /pipeline as the
// Network tracker. The old tabbed tracker (job_* tables) and /api/job-search
// were removed in Dec 2026; the tables and their rows are left in place so
// nothing is lost. Keep old links and bookmarks working.
export default async function JobSearchRedirect() {
  await requireOwnerPage()
  redirect('/pipeline')
}
