import { useState } from 'react';
import { Lightbox } from '../ui/lightbox';
import { hallPhotoList, type HallPhotoFields } from '../../utils/hallPhotos';
import { thumbProps } from '../../utils/photoUrl';

/**
 * The room being booked, as one short row beside the plan: three small photos
 * at most, the last carrying "+N", and the whole gallery one press away. It
 * takes no height at all from an area with no photos.
 */
export const AreaPhotos = ({ area, label }: { area: HallPhotoFields & { name: string }; label: string }) => {
  const photos = hallPhotoList(area);
  const [open, setOpen] = useState<number | null>(null);
  if (photos.length === 0) return null;
  const shown = photos.slice(0, 3);
  const more = photos.length - shown.length;
  const step = (by: number) => setOpen((i) => (i === null ? i : (i + by + photos.length) % photos.length));

  return (
    <div className="fm-photos" role="group" aria-label={label}>
      {shown.map((photo, i) => (
        <button key={photo} type="button" className="fm-photo" onClick={() => setOpen(i)}
          aria-label={`${area.name} — ${label} ${i + 1}/${photos.length}`}>
          <img {...thumbProps(photo, 100)} alt="" width={100} height={68} />
          {more > 0 && i === shown.length - 1 && <span className="fm-photo-more">+{more}</span>}
        </button>
      ))}
      {open !== null && (
        <Lightbox src={photos[open]} alt={area.name} onClose={() => setOpen(null)}
          onPrev={photos.length > 1 ? () => step(-1) : undefined}
          onNext={photos.length > 1 ? () => step(1) : undefined} />
      )}
    </div>
  );
};
