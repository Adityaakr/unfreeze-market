/**
 * Skeleton while a screen's server data loads: hero, four stat cards and a table, sized like the
 * real screen so nothing jumps when it arrives.
 */
export default function AppLoading() {
  return (
    <div aria-busy="true" aria-label="Loading screen" data-testid="screen-loading">
      <div className="relative mb-8 overflow-hidden rounded-[24px] border border-line bg-white px-5 pt-7 pb-7 md:px-10 md:pt-10 md:pb-10">
        <div className="pointer-events-none absolute inset-0 bg-[url(/framer/hero-bg.png)] bg-[length:110%_auto] bg-[position:100%_60%] bg-no-repeat opacity-40" />
        <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(90deg,#fff_0%,rgb(255_255_255/0.9)_45%,rgb(255_255_255/0.3)_100%)]" />
        <div className="relative max-w-[640px]">
          <div className="skeleton h-[44px] w-[220px] md:h-[60px] md:w-[300px]" />
          <div className="skeleton mt-4 h-7 w-[85%]" />
          <div className="skeleton mt-3 h-5 w-[95%]" />
          <div className="skeleton mt-2 h-5 w-[70%]" />
          <div className="mt-6 flex gap-3">
            <div className="skeleton h-11 w-[140px] rounded-[14px]" />
            <div className="skeleton h-11 w-[120px] rounded-[14px]" />
          </div>
        </div>
      </div>
      <div className="mb-8 grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="app-card h-[138px] p-5">
            <div className="skeleton h-4 w-[60%]" />
            <div className="skeleton mt-5 h-8 w-[50%]" />
            <div className="skeleton mt-3 h-3.5 w-[70%]" />
          </div>
        ))}
      </div>
      <div className="app-card overflow-hidden">
        <div className="flex items-center gap-3 border-b border-line px-5 py-4">
          <div className="skeleton size-9 rounded-[12px]" />
          <div className="skeleton h-5 w-[180px]" />
        </div>
        {Array.from({ length: 6 }, (_, i) => (
          <div
            key={i}
            className="flex items-center gap-4 border-b border-line-2 px-5 py-4 last:border-0"
          >
            <div className="skeleton size-[34px] shrink-0 rounded-full" />
            <div className="skeleton h-4 w-[18%]" />
            <div className="skeleton ml-auto h-4 w-[12%]" />
            <div className="skeleton h-4 w-[12%] max-md:hidden" />
            <div className="skeleton h-4 w-[10%] max-md:hidden" />
          </div>
        ))}
      </div>
    </div>
  );
}
