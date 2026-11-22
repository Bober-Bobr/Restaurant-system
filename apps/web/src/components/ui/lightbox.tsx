import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { thumbUrl } from '../../utils/photoUrl';

interface LightboxProps {
  src: string;
  alt?: string;
  onClose: () => void;
  // Dish photos open much smaller so they don't dominate the tablet screen.
  compact?: boolean;
  // A gallery: both or neither.
  onPrev?: () => void;
  onNext?: () => void;
}

export const Lightbox = ({ src, alt = '', onClose, compact = false, onPrev, onNext }: LightboxProps) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowLeft') onPrev?.();
      if (e.key === 'ArrowRight') onNext?.();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose, onPrev, onNext]);

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/80 p-6 backdrop-blur-sm"
      onClick={onClose}
    >
      <button
        type="button"
        onClick={onClose}
        className="absolute right-4 top-4 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20"
        aria-label="Close"
      >
        <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
        </svg>
      </button>
      {/* Opened full-screen: the image expands to fill the viewport (up to its own
          native size). object-contain preserves the aspect ratio and never upscales
          past the image's own resolution, so nothing looks stretched or blurry.
          `compact` still trims the height a touch so dish photos don't run edge to
          edge, but no longer caps the width at a small fixed size. */}
      {onPrev && (
        <button type="button" aria-label="Previous" onClick={(e) => { e.stopPropagation(); onPrev(); }}
          className="absolute left-3 top-1/2 z-10 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 text-2xl text-white hover:bg-white/20">‹</button>
      )}
      {onNext && (
        <button type="button" aria-label="Next" onClick={(e) => { e.stopPropagation(); onNext(); }}
          className="absolute right-3 top-1/2 z-10 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 text-2xl text-white hover:bg-white/20">›</button>
      )}
      <img
        src={thumbUrl(src, 1600) ?? src}
        decoding="async"
        alt={alt}
        onClick={(e) => e.stopPropagation()}
        className="rounded-2xl object-contain shadow-2xl"
        style={
          compact
            ? { maxWidth: '94vw', maxHeight: '86vh', width: 'auto', height: 'auto' }
            : { maxWidth: '94vw', maxHeight: '92vh', width: 'auto', height: 'auto' }
        }
      />
    </div>,
    document.body
  );
};
