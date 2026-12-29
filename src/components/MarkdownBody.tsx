import { useEffect, useMemo, useState } from 'react';
import { renderMarkdownHtml } from '../lib/markdownRender';
import { resolveMarkdownImageSources } from '../lib/noteImages';

let lightboxOpenFlag = false;
export function isImageLightboxOpen(): boolean {
  return lightboxOpenFlag;
}

interface Props {
  markdown: string;
  className?: string;
  dataTestId?: string;
}

export default function MarkdownBody({ markdown, className = '', dataTestId }: Props) {
  const baseHtml = useMemo(() => renderMarkdownHtml(markdown), [markdown]);
  const [html, setHtml] = useState(baseHtml);
  const [lightbox, setLightbox] = useState<{ src: string; alt: string } | null>(null);

  useEffect(() => {
    let alive = true;
    setHtml(baseHtml);
    if (baseHtml.includes('<img')) {
      resolveMarkdownImageSources(baseHtml)
        .then((next) => { if (alive) setHtml(next); })
        .catch(() => { /* 保留原始 HTML */ });
    }
    return () => { alive = false; };
  }, [baseHtml]);

  useEffect(() => {
    lightboxOpenFlag = Boolean(lightbox);
    if (!lightbox) return () => { lightboxOpenFlag = false; };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        setLightbox(null);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      lightboxOpenFlag = false;
      window.removeEventListener('keydown', onKey, true);
    };
  }, [lightbox]);

  return (
    <>
      <div
        className={`md-markdown-body ${className}`.trim()}
        data-testid={dataTestId}
        onClick={(e) => {
          const t = e.target as HTMLElement;
          if (t instanceof HTMLImageElement) {
            e.preventDefault();
            e.stopPropagation();
            const src = t.currentSrc || t.src;
            if (src && t.classList.contains('md-image')) setLightbox({ src, alt: t.alt });
          }
        }}
        dangerouslySetInnerHTML={{ __html: html }}
      />
      {lightbox && (
        <div
          className="md-image-lightbox"
          data-testid="md-image-lightbox"
          onMouseDown={(e) => { e.stopPropagation(); setLightbox(null); }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="md-image-lightbox-card" onMouseDown={(e) => e.stopPropagation()}>
            <img src={lightbox.src} alt={lightbox.alt} />
            <div className="md-image-lightbox-bar">
              <span>{lightbox.alt || '图片预览'}</span>
              <button type="button" className="btn btn-soft btn-sm" onClick={() => setLightbox(null)}>关闭（Esc）</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
