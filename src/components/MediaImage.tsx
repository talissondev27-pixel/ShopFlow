import { useEffect, useState } from 'react';
import { ImageOff } from 'lucide-react';

interface MediaImageProps {
  absolutePath?: string | null;
  alt: string;
  className?: string;
  fallbackLabel?: string;
  onClick?: () => void;
}

export function MediaImage({
  absolutePath,
  alt,
  className = 'w-full h-full object-cover',
  fallbackLabel = 'Sem imagem',
  onClick,
}: MediaImageProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [absolutePath]);

  const url =
    absolutePath && typeof window.studioApi?.toMediaUrl === 'function'
      ? window.studioApi.toMediaUrl(absolutePath)
      : '';

  if (!url || failed) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 bg-zinc-950/80 text-zinc-500 select-none p-2 text-center">
        <ImageOff className="w-5 h-5 opacity-60" />
        <span className="text-[11px] leading-tight">{fallbackLabel}</span>
      </div>
    );
  }

  return (
    <img
      src={url}
      alt={alt}
      loading="lazy"
      onError={() => setFailed(true)}
      onClick={onClick}
      className={className}
    />
  );
}
