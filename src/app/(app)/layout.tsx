import Sidebar from '@/components/Sidebar'
import AnimatedBackground from '@/components/AnimatedBackground'
import AIChat from '@/components/AIChat'
import QueryProvider from '@/components/providers/QueryProvider'

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <QueryProvider>
      <div className="ambient-glow" aria-hidden="true"><span /></div>
      <AnimatedBackground />
      {/* h-dvh, not h-screen: on phones 100vh includes the area behind the
          browser toolbar, which cut off the bottom of every page */}
      <div className="relative z-10 flex h-dvh">
        <Sidebar />
        {/* Transparent so the ambient glow shows through and the glass
            cards have something to blur */}
        <main className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden pb-[calc(5rem+env(safe-area-inset-bottom))] md:pb-0">
          {children}
        </main>
      </div>
      <AIChat />
    </QueryProvider>
  )
}
