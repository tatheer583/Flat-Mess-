import { useEffect, useState } from 'react';
import { UtensilsCrossed } from 'lucide-react';
import { toPublicAssetUrl } from '../lib/dishImages';

interface DishImageProps {
  src: string;
  alt: string;
  dishTitle: string;
  className?: string;
  compact?: boolean;
}

export function DishImage({
  src,
  alt,
  dishTitle,
  className = '',
  compact = false,
}: DishImageProps) {
  const resolvedSrc = toPublicAssetUrl(src);
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    setFailed(false);
    setLoaded(false);
  }, [resolvedSrc]);

  if (!resolvedSrc || failed) {
    return (
      <div
        role="img"
        aria-label={alt}
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-[#F5EFE1] to-[#E7DEC9] text-stone-700 ${className}`}
      >
        <UtensilsCrossed
          className={compact ? 'w-4 h-4 text-emerald-900' : 'w-6 h-6 text-emerald-900 mb-1.5'}
          aria-hidden="true"
        />
        {!compact ? (
          <span className="text-xs font-medium text-stone-700 px-3 text-center truncate max-w-full">
            {dishTitle}
          </span>
        ) : null}
      </div>
    );
  }

  return (
    <img
      src={resolvedSrc}
      alt={alt}
      loading={compact ? 'lazy' : 'eager'}
      decoding="async"
      fetchPriority={compact ? 'auto' : 'high'}
      referrerPolicy="no-referrer"
      onLoad={() => setLoaded(true)}
      onError={() => setFailed(true)}
      className={`bg-[#EFE7D4] transition-opacity duration-200 ${loaded ? 'opacity-100' : 'opacity-90'} ${className}`}
    />
  );
}
