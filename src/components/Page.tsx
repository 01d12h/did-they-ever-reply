import TopNav from './TopNav'

// Shared page shell and buttons so /, the demo and /track feel like one app.
export const btnPrimary =
  'inline-flex min-h-11 items-center justify-center rounded-[4px] bg-accent px-5 py-3 font-semibold text-white'
export const btnSecondary =
  'inline-flex min-h-11 items-center justify-center rounded-[4px] border border-ink px-5 py-3 font-semibold text-ink'

export { TopNav }

export default function Page({ children, wide = false }: { children: React.ReactNode; wide?: boolean }) {
  return (
    <>
      <TopNav />
      <main className={`mx-auto flex min-h-[calc(100svh-49px)] w-full max-w-md flex-col px-6 pb-10 ${wide ? 'md:max-w-6xl md:px-10' : 'md:max-w-2xl'}`}>{children}</main>
    </>
  )
}
