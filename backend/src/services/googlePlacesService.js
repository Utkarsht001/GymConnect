import prisma from '../prisma.js';
import { buildAiPreviewGalleryItems } from './aiImageService.js';

/**
 * Google Places API (New) integration & policy-compliant photo resolver.
 *
 * Policy compliance:
 * 1. GOOGLE_PLACES_API_KEY is read strictly server-side and never exposed to the browser.
 * 2. Place IDs (`googlePlaceId`) and official Google Maps links (`googleMapsUri`) may be persisted.
 * 3. Ephemeral Places photo resource names and temporary CDN photoUris are NEVER persisted in DB;
 *    they are fetched dynamically and cached briefly in memory with strict TTL.
 * 4. Every returned Places photo includes its required `authorAttributions` and `googleMapsUri`.
 */

const PLACES_API_BASE = 'https://places.googleapis.com/v1';
const PLACE_CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes in-memory cache (never persisted)
const PLACE_MISS_TTL_MS = 5 * 60 * 1000;
const MAX_PLACES_PHOTOS = 5;

const placePhotosCache = new Map(); // gymId -> { photos, googlePlaceId, googleMapsUri, expiresAt }

// Known generic stock photo URLs previously attached by import_jaipur_gyms.js / seed.js
const SHARED_STOCK_PHOTO_PATTERNS = [
  'images.unsplash.com/photo-1534438327276-14e5300c3a48',
  'images.unsplash.com/photo-1540497077202-7c8a3999166f',
  'images.unsplash.com/photo-1571902943202-507ec2618e8f',
  'images.unsplash.com/photo-1581009146145-b5ef050c2e1e',
  'images.unsplash.com/photo-1517838277536-f5f99be501cd',
  'images.unsplash.com/photo-1593079831268-3381b0db4a77',
  'images.unsplash.com/photo-1541534741688-6078c6bfb5c5',
  'images.unsplash.com/photo-1575052814086-f385e2e2ad1b',
  'images.unsplash.com/photo-1545205597-3d9d02c29597',
];

export const PHOTO_CATEGORY_PRIORITY = [
  'EXTERIOR',
  'WORKOUT_AREA',
  'EQUIPMENT',
  'CARDIO',
  'TRAINING_AREA',
  'INTERIOR',
  'OTHER',
];

export function getPlacesApiKey() {
  return (process.env.GOOGLE_PLACES_API_KEY || process.env.GOOGLE_MAPS_API_KEY || '').trim();
}

export function isPlacesApiConfigured() {
  return getPlacesApiKey().length > 0;
}

export function isSharedStockUrl(url) {
  if (!url || typeof url !== 'string') return false;
  return SHARED_STOCK_PHOTO_PATTERNS.some((pattern) => url.includes(pattern));
}

export function buildGoogleMapsListingUrl(gym) {
  if (gym?.googleMapsUri) return gym.googleMapsUri;
  if (gym?.googlePlaceId) {
    return `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(gym.googlePlaceId)}`;
  }
  const queryParts = [gym?.name, gym?.address, gym?.city].filter(Boolean).join(', ');
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(queryParts || 'Gym Jaipur')}`;
}

export function invalidatePlacePhotosCache(gymId = null) {
  if (gymId) {
    placePhotosCache.delete(gymId);
  } else {
    placePhotosCache.clear();
  }
}

function getCategoryRank(category) {
  const idx = PHOTO_CATEGORY_PRIORITY.indexOf((category || 'OTHER').toUpperCase());
  return idx === -1 ? PHOTO_CATEGORY_PRIORITY.length : idx;
}

function normalizePlacePhotoItem(photo, idx, googleMapsUri) {
  const photoName = photo?.name;
  if (!photoName || !photoName.includes('/photos/')) return null;

  const attributions = Array.isArray(photo.authorAttributions)
    ? photo.authorAttributions.map((attr) => ({
        displayName: attr.displayName || 'Google Maps Contributor',
        uri: attr.uri || googleMapsUri,
        photoUri: attr.photoUri || null,
      }))
    : [];

  return {
    id: `gplace-${idx}-${Buffer.from(photoName).toString('base64url').slice(-12)}`,
    url: `/api/gyms/place-photo?name=${encodeURIComponent(photoName)}&maxWidthPx=1200`,
    thumbnailUrl: `/api/gyms/place-photo?name=${encodeURIComponent(photoName)}&maxWidthPx=600`,
    category: 'GOOGLE_MAPS',
    sourceType: 'GOOGLE_PLACES',
    sourceLabel: 'Google Maps',
    caption: 'Official Google Maps business photo',
    attributionName: attributions.map((a) => a.displayName).join(', ') || 'Google Maps Contributor',
    attributionUri: attributions[0]?.uri || googleMapsUri,
    authorAttributions: attributions,
    googleMapsUri,
    widthPx: photo.widthPx || null,
    heightPx: photo.heightPx || null,
    isAuthentic: true,
  };
}

/**
 * Resolves and persists `googlePlaceId` & `googleMapsUri` for a gym via Places Text Search (New)
 * if not already stored, then fetches fresh photo resource names via Place Details (New).
 */
export async function fetchFreshPlacesDataForGym(gym) {
  if (!gym || !isPlacesApiConfigured()) {
    return {
      googlePlaceId: gym?.googlePlaceId || null,
      googleMapsUri: buildGoogleMapsListingUrl(gym),
      photos: [],
    };
  }

  const cached = placePhotosCache.get(gym.id);
  if (cached && Date.now() < cached.expiresAt) {
    return cached;
  }

  const apiKey = getPlacesApiKey();
  let placeId = gym.googlePlaceId || null;
  let googleMapsUri = gym.googleMapsUri || null;
  let rawPhotos = [];

  try {
    // Step 1: Resolve Place ID if missing using Text Search (New)
    if (!placeId) {
      const textQuery = [gym.name, gym.address, gym.city].filter(Boolean).join(', ');
      const searchRes = await fetch(`${PLACES_API_BASE}/places:searchText`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': apiKey,
          'X-Goog-FieldMask': 'places.id,places.displayName,places.formattedAddress,places.googleMapsUri,places.photos',
        },
        body: JSON.stringify({
          textQuery,
          locationBias: {
            circle: {
              center: {
                latitude: Number(gym.latitude) || 26.9124,
                longitude: Number(gym.longitude) || 75.7873,
              },
              radius: 5000.0,
            },
          },
          maxResultCount: 1,
        }),
      });

      if (searchRes.ok) {
        const searchData = await searchRes.json();
        const match = searchData?.places?.[0];
        if (match?.id) {
          placeId = match.id;
          googleMapsUri = match.googleMapsUri || buildGoogleMapsListingUrl({ ...gym, googlePlaceId: placeId });
          rawPhotos = Array.isArray(match.photos) ? match.photos : [];

          // Persist only Place ID and Google Maps link (never ephemeral photo URLs)
          await prisma.gym.update({
            where: { id: gym.id },
            data: { googlePlaceId: placeId, googleMapsUri },
          }).catch(() => {});
        }
      } else {
        console.warn(`[Places API] searchText failed (${searchRes.status}) for "${gym.name}"`);
      }
    } else {
      // Step 2: Fetch fresh photo resource names via Place Details (New)
      const detailRes = await fetch(`${PLACES_API_BASE}/places/${encodeURIComponent(placeId)}`, {
        method: 'GET',
        headers: {
          'X-Goog-Api-Key': apiKey,
          'X-Goog-FieldMask': 'id,googleMapsUri,photos',
        },
      });

      if (detailRes.ok) {
        const detailData = await detailRes.json();
        googleMapsUri = detailData?.googleMapsUri || googleMapsUri || buildGoogleMapsListingUrl(gym);
        rawPhotos = Array.isArray(detailData?.photos) ? detailData.photos : [];
      } else {
        console.warn(`[Places API] Place Details failed (${detailRes.status}) for placeId=${placeId}`);
      }
    }

    const resolvedMapsUri = googleMapsUri || buildGoogleMapsListingUrl({ ...gym, googlePlaceId: placeId });
    const seenNames = new Set();
    const normalizedPhotos = [];

    for (const p of rawPhotos) {
      if (normalizedPhotos.length >= MAX_PLACES_PHOTOS) break;
      if (!p?.name || seenNames.has(p.name)) continue;
      seenNames.add(p.name);
      const item = normalizePlacePhotoItem(p, normalizedPhotos.length, resolvedMapsUri);
      if (item) normalizedPhotos.push(item);
    }

    const payload = {
      googlePlaceId: placeId,
      googleMapsUri: resolvedMapsUri,
      photos: normalizedPhotos,
      expiresAt: Date.now() + (normalizedPhotos.length > 0 ? PLACE_CACHE_TTL_MS : PLACE_MISS_TTL_MS),
    };
    placePhotosCache.set(gym.id, payload);
    return payload;
  } catch (err) {
    console.warn(`[Places API] Network error for "${gym.name}":`, err.message);
    return {
      googlePlaceId: placeId,
      googleMapsUri: googleMapsUri || buildGoogleMapsListingUrl(gym),
      photos: [],
    };
  }
}

/**
 * Resolves a fresh signed Google Places media URL (skipHttpRedirect=true) on the server
 * so the API key never leaves the backend.
 */
export async function resolvePlacePhotoMediaUri(photoResourceName, maxWidthPx = 1200) {
  const apiKey = getPlacesApiKey();
  if (!apiKey) {
    return { status: 503, error: 'Google Places API key is not configured on the server.' };
  }

  if (typeof photoResourceName !== 'string' || !/^places\/[^/?#\s]+\/photos\/[^/?#\s]+$/.test(photoResourceName)) {
    return { status: 400, error: 'Invalid Places photo resource name.' };
  }

  const width = Math.min(1600, Math.max(100, parseInt(maxWidthPx, 10) || 1200));

  try {
    const mediaRes = await fetch(
      `${PLACES_API_BASE}/${photoResourceName}/media?maxWidthPx=${width}&skipHttpRedirect=true`,
      {
        method: 'GET',
        headers: {
          'X-Goog-Api-Key': apiKey,
        },
      }
    );

    if (!mediaRes.ok) {
      return { status: mediaRes.status, error: 'Failed to retrieve photo from Google Places API.' };
    }

    const mediaData = await mediaRes.json();
    if (!mediaData?.photoUri) {
      return { status: 404, error: 'Google Places photo URI not found.' };
    }

    return { status: 200, photoUri: mediaData.photoUri };
  } catch (err) {
    return { status: 502, error: 'Unable to contact Google Places media service.' };
  }
}

/**
 * Combines real DB-persisted photos (owner uploads & verified official source photos) with
 * fresh Google Places photos, deduplicated and prioritized by category (up to 5 total).
 * Falls back to AI-generated representative previews when no real photographs are found.
 */
export function buildUnifiedGymGallery(gym, placesData = null, options = { enableAiFallback: true }) {
  const googleMapsUri = placesData?.googleMapsUri || buildGoogleMapsListingUrl(gym);
  const seenUrls = new Set();
  const dbPhotos = Array.isArray(gym?.photos) ? [...gym.photos] : [];

  // Sort persisted real photos by category priority then explicit displayOrder
  dbPhotos.sort((a, b) => {
    const orderDiff = (a.displayOrder ?? 0) - (b.displayOrder ?? 0);
    if (orderDiff !== 0) return orderDiff;
    return getCategoryRank(a.category) - getCategoryRank(b.category);
  });

  const merged = [];

  for (const photo of dbPhotos) {
    if (!photo?.url || photo.sourceType === 'AI_GENERATED' || isSharedStockUrl(photo.url) || seenUrls.has(photo.url)) continue;
    seenUrls.add(photo.url);
    merged.push({
      id: photo.id,
      url: photo.url,
      thumbnailUrl: photo.url,
      category: photo.category || 'OTHER',
      sourceType: photo.sourceType || 'OWNER',
      sourceLabel:
        photo.sourceType === 'OFFICIAL_WEBSITE'
          ? 'Official Website'
          : photo.sourceType === 'SOCIAL_MEDIA'
            ? 'Official Social Media'
            : 'Verified Gym Owner',
      caption: photo.caption || null,
      attributionName: photo.attributionName || `${gym.name} Management`,
      attributionUri: photo.attributionUri || photo.sourceUri || null,
      authorAttributions: photo.attributionName
        ? [{ displayName: photo.attributionName, uri: photo.attributionUri || photo.sourceUri || null }]
        : [],
      googleMapsUri,
      isAuthentic: true,
    });
  }

  // Include non-stock owner-uploaded coverImage as fallback real photo if not already in gallery
  if (gym?.coverImage && !isSharedStockUrl(gym.coverImage) && !seenUrls.has(gym.coverImage)) {
    seenUrls.add(gym.coverImage);
    // Avoid embedding large inline base64 strings inside gallery payloads; serve via dedicated cacheable media route
    const fastCoverUrl = gym.coverImage.startsWith('data:image/')
      ? `/api/gyms/${encodeURIComponent(gym.id)}/media/coverImage`
      : gym.coverImage;
    merged.unshift({
      id: `owner-cover-${gym.id}`,
      url: fastCoverUrl,
      thumbnailUrl: fastCoverUrl,
      category: 'EXTERIOR',
      sourceType: 'OWNER',
      sourceLabel: 'Verified Gym Owner',
      caption: `${gym.name} Cover Photo`,
      attributionName: `${gym.name} Management`,
      attributionUri: null,
      authorAttributions: [{ displayName: `${gym.name} Management`, uri: null }],
      googleMapsUri,
      isAuthentic: true,
    });
  }

  // Append fresh Google Places photos up to max 5 total (without duplicating)
  const placesPhotos = Array.isArray(placesData?.photos) ? placesData.photos : [];
  for (const gp of placesPhotos) {
    if (merged.length >= MAX_PLACES_PHOTOS) break;
    if (!gp?.url || seenUrls.has(gp.url)) continue;
    seenUrls.add(gp.url);
    merged.push(gp);
  }

  const realGallery = merged.slice(0, MAX_PLACES_PHOTOS);
  const hasRealPhotos = realGallery.length > 0;
  const shouldUseAiFallback = !hasRealPhotos && options?.enableAiFallback !== false;
  const finalGallery = hasRealPhotos
    ? realGallery
    : shouldUseAiFallback
      ? buildAiPreviewGalleryItems(gym, googleMapsUri)
      : [];

  const primaryPhoto = finalGallery[0]?.url || null;

  return {
    googlePlaceId: placesData?.googlePlaceId || gym?.googlePlaceId || null,
    googleMapsUri,
    websiteUrl: gym?.websiteUrl || null,
    primaryPhoto,
    photoCount: finalGallery.length,
    galleryPhotos: finalGallery,
    hasRealPhotos,
    isAiFallback: shouldUseAiFallback && finalGallery.length > 0,
  };
}
