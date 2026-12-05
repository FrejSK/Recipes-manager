import type { ImageRef } from '../lib/draft';
import { useObjectUrl } from '../lib/object-url';

type Props = { image: ImageRef; alt: string; className?: string };

/** Renders any ImageRef; file previews get their own object URL for as long as they are mounted. */
export default function ImageRefView({ image, alt, className }: Props) {
  const blobUrl = useObjectUrl(image.kind === 'file' ? image.file : null);
  const src = image.kind === 'stored' ? `/api/images/${image.id}` : image.kind === 'remote' ? image.url : blobUrl;
  return src ? <img className={className} alt={alt} src={src} /> : null;
}
