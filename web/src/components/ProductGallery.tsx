import { useEffect, useRef, useState } from 'react';
import { ChevronLeftRegular, ChevronRightRegular } from '@fluentui/react-icons';
import { useI18n } from '../i18n';

interface ProductGalleryProps {
  /** Every picture, the main one first. */
  images: string[];
  /** The product's name. */
  alt: string;
}

/**
 * The product page's pictures. Shoppers swipe or scroll through them, or use the arrows and the small pictures below.
 * The scrolling row is the one source of truth: the arrows and small pictures scroll it, and its position says which is shown.
 */
export function ProductGallery({ images, alt }: ProductGalleryProps) {
  const { t } = useI18n();
  const track = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(0);
  const count = images.length;
  const several = count > 1;

  // Another product starts on its first picture.
  useEffect(() => {
    track.current?.scrollTo({ left: 0 });
    setShown(0);
  }, [images.join('\n')]);

  const go = (index: number) => {
    const row = track.current;
    if (!row) return;
    const next = Math.max(0, Math.min(count - 1, index));
    const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    row.scrollTo({ left: next * row.clientWidth, behavior: smooth ? 'smooth' : 'auto' });
    setShown(next);
  };
  const follow = () => {
    const row = track.current;
    if (row && row.clientWidth) setShown(Math.max(0, Math.min(count - 1, Math.round(row.scrollLeft / row.clientWidth))));
  };

  return (
    <div className="product-gallery">
      <div className="product-detail-image">
        <div
          ref={track}
          className="gallery-track"
          onScroll={several ? follow : undefined}
          // Focused, the row scrolls with the arrow keys.
          tabIndex={several ? 0 : undefined}
          role={several ? 'region' : undefined}
          aria-label={several ? t.product.pictures(alt) : undefined}
        >
          {images.map((src, index) => (
            <img
              key={`${index}-${src}`}
              src={src}
              alt={several ? t.product.pictureOf(alt, index + 1, count) : alt}
              loading={index === 0 ? undefined : 'lazy'}
              draggable={false}
            />
          ))}
        </div>
        <span className="image-note">{t.product.imageNote}</span>
        {several && (
          <>
            <button type="button" className="gallery-arrow gallery-prev" aria-label={t.product.previousPicture} disabled={shown === 0} onClick={() => go(shown - 1)}><ChevronLeftRegular /></button>
            <button type="button" className="gallery-arrow gallery-next" aria-label={t.product.nextPicture} disabled={shown === count - 1} onClick={() => go(shown + 1)}><ChevronRightRegular /></button>
            <span className="gallery-count" aria-live="polite">{t.product.pictureCount(shown + 1, count)}</span>
          </>
        )}
      </div>
      {several && (
        <div className="gallery-thumbs">
          {images.map((src, index) => (
            <button
              type="button"
              key={`${index}-${src}`}
              aria-label={t.product.showPicture(index + 1, count)}
              aria-current={index === shown ? 'true' : undefined}
              onClick={() => go(index)}
            >
              <img src={src} alt="" loading="lazy" draggable={false} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
