import { Download, Film } from 'lucide-react';

const manuals = [
  {
    title: 'Download Supervisor Manual Video',
    file: 'bandishuru_telugu_tutorial.mp4',
    duration: '2:46',
    size: '28.7 MB',
  },
  {
    title: 'Download Complete Guide Video',
    coverage: '(Supervisor + Driver + Buddy)',
    file: 'bandishuru_complete_guide_telugu.mp4',
    duration: '2:00',
    size: '26.9 MB',
  },
];

export function UserManualVideos() {
  return (
    <section aria-labelledby="manual-videos-heading" className="surface-card rounded-2xl p-4 sm:p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 id="manual-videos-heading" className="flex items-center gap-2 text-base font-bold text-[#0A192F]">
          <Film aria-hidden="true" className="size-5 shrink-0 text-sky-700" />
          User Manual Videos
        </h2>
        <span className="text-xs font-medium text-slate-600">Telugu · MP4</span>
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,21rem),1fr))] gap-3">
        {manuals.map(({ title, coverage, file, duration, size }) => (
          <a
            key={file}
            href={`/manuals/${file}`}
            download={file}
            aria-label={coverage ? `${title} ${coverage}` : title}
            aria-describedby={file}
            className="group flex min-h-16 items-center gap-3 rounded-xl border border-sky-100 bg-sky-50/70 p-3 text-[#0A192F] hover:border-sky-300 hover:bg-sky-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600"
          >
            <span className="min-w-0 flex-1 text-sm font-bold leading-snug">
              <span className="block text-balance">{title}</span>
              {coverage && (
                <span className="mt-0.5 block text-pretty text-xs font-medium text-slate-600">
                  {coverage}
                </span>
              )}
              <span id={file} className="mt-1 block text-xs font-semibold tabular-nums text-sky-800">
                {duration} · {size}
              </span>
            </span>
            <span className="grid size-10 shrink-0 place-items-center rounded-full bg-[#13335D] text-white transition-colors group-hover:bg-sky-700">
              <Download aria-hidden="true" className="size-5" />
            </span>
          </a>
        ))}
      </div>
    </section>
  );
}

