export interface PhotoAuthorAttribution {
  displayName: string;
  uri?: string | null;
  photoUri?: string | null;
}

export interface GymPhotoItem {
  id: string;
  url: string;
  thumbnailUrl?: string;
  category: string;
  sourceType?: string;
  sourceLabel?: string;
  caption?: string | null;
  attributionName?: string | null;
  attributionUri?: string | null;
  authorAttributions?: PhotoAuthorAttribution[];
  googleMapsUri?: string | null;
  widthPx?: number | null;
  heightPx?: number | null;
  isAuthentic?: boolean;
}

export function getBackendBaseUrl(): string {
  return import.meta.env.VITE_API_URL
    ? import.meta.env.VITE_API_URL.replace(/\/+$/, '')
    : (import.meta.env.DEV ? 'http://localhost:5000' : 'https://gym-connect-8xvg.vercel.app');
}

/**
 * Resolves photo URLs returned by the backend, ensuring relative backend proxy endpoints
 * (such as `/api/gyms/place-photo?...` or `/api/gyms/:id/media/...`) target the API origin,
 * and optimizes external Unsplash URLs to serve compressed WebP images.
 */
export function resolveGymPhotoUrl(url?: string | null, targetWidth?: number): string | null {
  if (!url || typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/api/')) {
    return `${getBackendBaseUrl()}${trimmed}`;
  }
  if (trimmed.includes('images.unsplash.com/')) {
    let optimized = trimmed;
    if (targetWidth && targetWidth > 0) {
      if (/[?&]w=\d+/.test(optimized)) {
        optimized = optimized.replace(/([?&])w=\d+/, `$1w=${targetWidth}`);
      } else {
        optimized += `${optimized.includes('?') ? '&' : '?'}w=${targetWidth}`;
      }
    }
    if (!optimized.includes('fm=')) {
      optimized += `${optimized.includes('?') ? '&' : '?'}fm=webp`;
    }
    if (!optimized.includes('q=')) {
      optimized += '&q=75';
    }
    if (!optimized.includes('auto=')) {
      optimized += '&auto=format';
    }
    return optimized;
  }
  return trimmed;
}

export function buildResponsiveSrcSet(
  url?: string | null,
  widths: number[] = [360, 640, 960]
): string | undefined {
  if (!url || !url.includes('images.unsplash.com/')) return undefined;
  return widths
    .map((w) => {
      const sized = resolveGymPhotoUrl(url, w);
      return sized ? `${sized} ${w}w` : null;
    })
    .filter(Boolean)
    .join(', ');
}

export function buildGoogleMapsFallbackUrl(gym: {
  name?: string;
  address?: string;
  city?: string;
  googleMapsUri?: string | null;
  googlePlaceId?: string | null;
}): string {
  if (gym.googleMapsUri) return gym.googleMapsUri;
  if (gym.googlePlaceId) {
    return `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(gym.googlePlaceId)}`;
  }
  const query = [gym.name, gym.address, gym.city].filter(Boolean).join(', ');
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query || 'Gym Jaipur')}`;
}

export function formatPhotoCategoryLabel(category?: string): string {
  switch ((category || '').toUpperCase()) {
    case 'EXTERIOR':
      return 'Gym Exterior';
    case 'WORKOUT_AREA':
      return 'Workout Area';
    case 'EQUIPMENT':
      return 'Equipment';
    case 'CARDIO':
      return 'Cardio Section';
    case 'TRAINING_AREA':
      return 'Training Area';
    case 'INTERIOR':
      return 'Interior';
    case 'GOOGLE_MAPS':
      return 'Google Maps Photo';
    default:
      return 'Facility Photo';
  }
}

export function getStaticAiFallbackAsset(category?: string): string {
  switch ((category || '').toUpperCase()) {
    case 'EXTERIOR':
      return '/ai-gyms/exterior-modern.jpg';
    case 'EQUIPMENT':
      return '/ai-gyms/equipment-strength.jpg';
    case 'CARDIO':
      return '/ai-gyms/cardio-zone-modern.jpg';
    case 'TRAINING_AREA':
      return '/ai-gyms/training-area-turf.jpg';
    case 'WORKOUT_AREA':
    default:
      return '/ai-gyms/workout-floor-modern.jpg';
  }
}
