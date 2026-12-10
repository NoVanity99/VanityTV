import type { ImageRef, Person } from './items';

export interface ImageOptions {
  /** Width in device pixels the image will be shown at; the server scales down to it. */
  width: number;
  quality?: number;
}

/**
 * URL of an item image. Jellyfin serves images without authentication, and
 * the tag makes the URL change whenever the artwork does, so it caches well.
 */
export function imageUrl(serverAddress: string, image: ImageRef, options: ImageOptions): string {
  const width = Math.max(1, Math.round(options.width));
  const quality = options.quality ?? 90;
  return (
    `${serverAddress}/Items/${encodeURIComponent(image.itemId)}/Images/${image.type}` +
    `?tag=${encodeURIComponent(image.tag)}&maxWidth=${width}&quality=${quality}`
  );
}

/** Portrait of a cast or crew member, or null when the server has none. */
export function personImageUrl(serverAddress: string, person: Pick<Person, 'id' | 'imageTag'>, width: number): string | null {
  if (!person.imageTag) return null;
  return imageUrl(serverAddress, { itemId: person.id, type: 'Primary', tag: person.imageTag }, { width });
}
