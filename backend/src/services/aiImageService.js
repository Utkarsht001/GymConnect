import { GoogleGenAI } from '@google/genai';

/**
 * AI Image Fallback Service for GymConnect.
 *
 * Activated strictly when a gym has NO verified owner photos, NO official website/social photos,
 * and NO Google Places API photos. Clearly marks every generated item as `AI_GENERATED`.
 */

const AI_PHOTO_CATEGORIES = ['EXTERIOR', 'WORKOUT_AREA', 'EQUIPMENT', 'CARDIO', 'TRAINING_AREA'];
const AI_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const MAX_CACHED_IMAGES = 120;

// In-memory LRU-style image buffer cache: key -> { buffer, contentType, expiresAt }
const aiImageBufferCache = new Map();
let geminiImageQuotaBlockedUntil = 0;

const STATIC_CATEGORY_PATHS = {
  EXTERIOR: '/ai-gyms/exterior-modern.jpg',
  WORKOUT_AREA: '/ai-gyms/workout-floor-modern.jpg',
  EQUIPMENT: '/ai-gyms/equipment-strength.jpg',
  CARDIO: '/ai-gyms/cardio-zone-modern.jpg',
  TRAINING_AREA: '/ai-gyms/training-area-turf.jpg',
};

function computeDeterministicSeed(input) {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash >>> 0) % 999999 + 1;
}

function inferSpecialtyContext(gymName = '') {
  const lower = gymName.toLowerCase();
  if (lower.includes('cricket')) return 'indoor and outdoor cricket nets practice pitch academy';
  if (lower.includes('badminton')) return 'professional indoor badminton wooden court with bright stadium lighting';
  if (lower.includes('karate') || lower.includes('martial')) return 'clean martial arts karate dojo with tatami training mats';
  if (lower.includes('shooting')) return 'indoor air rifle Olympic shooting range training lane facility';
  if (lower.includes('polo')) return 'premier equestrian sports club pavilion and manicured polo field';
  if (lower.includes('cross fit') || lower.includes('crossfit')) return 'functional CrossFit box with rigs, bumper plates, kettlebells, and turf';
  if (lower.includes('yoga') || lower.includes('wellness') || lower.includes('aura') || lower.includes('vlcc')) {
    return 'modern wellness and fitness studio with glass windows, warm architectural wood and cyan accents';
  }
  return 'modern Indian commercial fitness club and strength training gym';
}

export function buildAiImagePrompt({ name = 'Fitness Club', city = 'Jaipur', category = 'WORKOUT_AREA' }) {
  const venueType = inferSpecialtyContext(name);
  const cleanCity = city || 'Jaipur';

  switch (category.toUpperCase()) {
    case 'EXTERIOR':
      return `Photorealistic wide architectural exterior photograph of ${venueType} in ${cleanCity} India at dusk, clean modern glass facade with glowing indoor lights, realistic urban streetfront, no text or watermarks`;
    case 'EQUIPMENT':
      return `Photorealistic commercial gym photograph inside ${venueType}, chrome barbells, calibrated weight plates, cable machines, black dumbbell rack, sharp studio lighting, no text or watermarks`;
    case 'CARDIO':
      return `Photorealistic wide shot of modern cardio training zone inside ${venueType} in ${cleanCity}, rows of sleek treadmills, ellipticals, and spin bikes near large windows, no text or watermarks`;
    case 'TRAINING_AREA':
      return `Photorealistic wide shot of functional athletic training turf and conditioning area inside ${venueType}, kettlebells, battle ropes, pull-up rig, dark matte ceiling lights, no text or watermarks`;
    case 'WORKOUT_AREA':
    default:
      return `Photorealistic wide-angle interior view of spacious main workout floor inside ${venueType} in ${cleanCity}, black rubber flooring, Olympic squat racks, benches, wall mirrors, modern LED lighting, no text or watermarks`;
  }
}

export function buildAiPreviewGalleryItems(gym, googleMapsUri) {
  const orderedCategories = ['EXTERIOR', 'WORKOUT_AREA', 'EQUIPMENT', 'CARDIO', 'TRAINING_AREA'];
  const offset = computeDeterministicSeed(`${gym.id}-${gym.name || ''}`) % orderedCategories.length;

  // Rotate primary category deterministically per gym so adjacent cards show varied angles,
  // while keeping 4 unique, non-repeating pre-generated AI assets served directly from Edge CDN (<50ms).
  const rotated = [];
  for (let i = 0; i < 4; i++) {
    rotated.push(orderedCategories[(offset + i) % orderedCategories.length]);
  }

  return rotated.map((category, idx) => {
    const assetPath = STATIC_CATEGORY_PATHS[category] || STATIC_CATEGORY_PATHS.WORKOUT_AREA;
    return {
      id: `ai-preview-${gym.id}-${category.toLowerCase()}`,
      url: assetPath,
      thumbnailUrl: assetPath,
      category,
      sourceType: 'AI_GENERATED',
      sourceLabel: 'AI Generated Preview',
      caption: `AI-generated representative ${category.toLowerCase().replace('_', ' ')} preview (verified photos pending)`,
      attributionName: 'GymConnect AI Image Generator',
      attributionUri: null,
      authorAttributions: [
        {
          displayName: 'GymConnect AI Preview (Representative Only)',
          uri: null,
        },
      ],
      googleMapsUri,
      displayOrder: idx,
      isAuthentic: false,
    };
  });
}

function saveToBufferCache(cacheKey, buffer, contentType) {
  if (aiImageBufferCache.size >= MAX_CACHED_IMAGES) {
    const oldestKey = aiImageBufferCache.keys().next().value;
    if (oldestKey) aiImageBufferCache.delete(oldestKey);
  }
  aiImageBufferCache.set(cacheKey, {
    buffer,
    contentType,
    expiresAt: Date.now() + AI_CACHE_TTL_MS,
  });
}

export function getStaticFallbackRedirectUrl(category = 'WORKOUT_AREA') {
  const frontendOrigin = (process.env.FRONTEND_URL || 'https://gym-connect-six.vercel.app').replace(/\/+$/, '');
  const relativeAsset = STATIC_CATEGORY_PATHS[(category || '').toUpperCase()] || STATIC_CATEGORY_PATHS.WORKOUT_AREA;
  return `${frontendOrigin}${relativeAsset}`;
}

/**
 * Dynamically generates (or returns cached) AI preview photograph bytes for a gym without real photos.
 * Tries Gemini Image API first if quota allows, then Pollinations AI, and falls back safely to static CDN assets.
 */
export async function generateAiGymPhoto({ gymId = 'default', name = 'Fitness Club', city = 'Jaipur', category = 'WORKOUT_AREA', live = false }) {
  const normalizedCategory = AI_PHOTO_CATEGORIES.includes(category.toUpperCase())
    ? category.toUpperCase()
    : 'WORKOUT_AREA';

  const cacheKey = `${gymId}:${normalizedCategory}`;
  const cached = aiImageBufferCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) {
    return { type: 'buffer', buffer: cached.buffer, contentType: cached.contentType };
  }

  // Fast path by default: redirect immediately to compressed static AI asset unless live=true is requested
  if (!live) {
    return {
      type: 'redirect',
      redirectUrl: getStaticFallbackRedirectUrl(normalizedCategory),
    };
  }

  const prompt = buildAiImagePrompt({ name, city, category: normalizedCategory });

  // 1. Try Google Gemini Native Image Generation if GEMINI_API_KEY is available and not quota-blocked
  const geminiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (geminiKey && Date.now() > geminiImageQuotaBlockedUntil) {
    try {
      const ai = new GoogleGenAI({ apiKey: geminiKey });
      const model = process.env.GEMINI_IMAGE_MODEL || 'gemini-2.5-flash-image';
      const resp = await ai.models.generateContent({
        model,
        contents: prompt,
        config: { responseModalities: ['IMAGE'] },
      });
      const parts = resp?.candidates?.[0]?.content?.parts || [];
      const imgPart = parts.find((p) => p?.inlineData?.data);
      if (imgPart?.inlineData?.data) {
        const buffer = Buffer.from(imgPart.inlineData.data, 'base64');
        const contentType = imgPart.inlineData.mimeType || 'image/png';
        saveToBufferCache(cacheKey, buffer, contentType);
        return { type: 'buffer', buffer, contentType };
      }
    } catch (err) {
      if (String(err.message).includes('429') || String(err.message).includes('RESOURCE_EXHAUSTED')) {
        geminiImageQuotaBlockedUntil = Date.now() + 15 * 60 * 1000; // Cool off for 15 min
      }
    }
  }

  // 2. Live AI Generation via Pollinations (deterministically seeded per gymId + category)
  const seed = computeDeterministicSeed(`${gymId}-${name}-${normalizedCategory}`);
  const pollinationsUrl = `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?width=960&height=540&nologo=true&seed=${seed}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const aiRes = await fetch(pollinationsUrl, { signal: controller.signal });
    clearTimeout(timer);
    const contentType = aiRes.headers.get('content-type') || '';
    if (aiRes.ok && contentType.startsWith('image/')) {
      const arrayBuf = await aiRes.arrayBuffer();
      if (arrayBuf.byteLength > 2000) {
        const buffer = Buffer.from(arrayBuf);
        saveToBufferCache(cacheKey, buffer, contentType);
        return { type: 'buffer', buffer, contentType };
      }
    }
  } catch (err) {
    clearTimeout(timer);
  }

  // 3. Guaranteed CDN fallback asset (non-broken pre-generated AI image)
  return {
    type: 'redirect',
    redirectUrl: getStaticFallbackRedirectUrl(normalizedCategory),
  };
}
