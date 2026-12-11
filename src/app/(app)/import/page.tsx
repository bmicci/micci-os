import { Upload } from 'lucide-react'
import ImportCenter from '@/components/import/ImportCenter'
import BankSyncCard from '@/components/import/BankSyncCard'
import AppleCardImportCard from '@/components/import/AppleCardImportCard'
import StatementFindingsCard from '@/components/import/StatementFindingsCard'
import { requireOwnerPage } from '@/lib/supabase/require-user'

export const metadata = {
  title: 'Import Center — micci-os',
}

export default async function ImportPage() {
  await requireOwnerPage()
  return (
    <div
      className="flex flex-col gap-6 p-4 sm:p-6 md:p-8 max-w-5xl mx-auto w-full"
      style={{ minHeight: '100%' }}
    >
      {/* Header */}
      <div>
        <div className="flex items-center gap-3 mb-1">
          <Upload size={24} strokeWidth={2} className="text-[var(--accent-cyan)]" />
          <h1
            className="gradient-text"
            style={{
              fontSize: 26,
              fontWeight: 700,
              fontFamily: 'var(--font-geist-mono)',
              letterSpacing: '-0.01em',
            }}
          >
            Import Center
          </h1>
        </div>
        <p style={{ color: 'var(--text-muted)', fontSize: 14, marginLeft: 43 }}>
          Upload Excel or CSV files to sync your financial data with Supabase. The dashboard
          will immediately reflect the imported numbers.
        </p>
      </div>

      <BankSyncCard />

      <AppleCardImportCard />

      <StatementFindingsCard />

      <ImportCenter />
    </div>
  )
}
