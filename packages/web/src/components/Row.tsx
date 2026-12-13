import { useRef, type ReactNode } from 'react';

/** A titled, horizontally scrolling strip of cards. */
export function Row({ title, children, moreHref }: { title: string; children: ReactNode; moreHref?: string }) {
  const scroller = useRef<HTMLDivElement>(null);
  const page = (direction: 1 | -1) => {
    const el = scroller.current;
    if (!el) return;
    const left = el.scrollLeft + direction * el.clientWidth * 0.85;
    try {
      el.scrollTo({ left, behavior: 'smooth' });
    } catch {
      el.scrollLeft = left;
    }
  };

  return (
    <section className="row" aria-label={title}>
      <div className="row-head">
        <h2 className="row-title">{title}</h2>
        {moreHref ? (
          <a className="row-more" href={moreHref} aria-label={`See all: ${title}`}>
            See all ›
          </a>
        ) : null}
      </div>
      <div className="row-body">
        {/* Pointer-only paging; remotes and keyboards move card to card. */}
        <button type="button" className="row-page row-page-prev" tabIndex={-1} aria-hidden="true" onClick={() => page(-1)}>
          ‹
        </button>
        <div className="row-scroller" ref={scroller}>
          {children}
        </div>
        <button type="button" className="row-page row-page-next" tabIndex={-1} aria-hidden="true" onClick={() => page(1)}>
          ›
        </button>
      </div>
    </section>
  );
}
