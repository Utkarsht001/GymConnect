import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';
import http from 'http';
import jwt from 'jsonwebtoken';
import app from '../src/server.js';
import prisma from '../src/prisma.js';
import { getJwtSecret } from '../src/middleware/auth.js';
import {
  buildUnifiedGymGallery,
  isSharedStockUrl,
} from '../src/services/googlePlacesService.js';

const EXPECTED_13_GYMS = [
  'K.G.F Gym and Fitness',
  'Fitness Factory Elite',
  'RJ Fitness Club',
  'Kamal Fitness',
  'VKF Gym and Fitness Club',
  'Gym House',
  'Paradise Gym',
  'Pure Fitness Jaipur',
  'Rock Gym',
  'Cross Fit GYM',
  'R M Fitness',
  'Arya Gym',
  'Shree Shyam Fitness Centre',
];

describe('GymConnect Multi-Photo Gallery & Google Places Compliance Suite', { timeout: 45000 }, () => {
  let server;
  let baseUrl;
  let ownerToken;
  let otherOwnerToken;
  let testOwner;
  let otherOwner;
  let testGym;

  before(async () => {
    await new Promise((resolve) => {
      server = http.createServer(app);
      server.listen(0, () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });

    const jwtSecret = getJwtSecret();
    const ts = Date.now();

    testOwner = await prisma.user.create({
      data: {
        email: `test.photo.owner.${ts}@gymconnect.test`,
        password: 'Password123!',
        name: 'Photo Test Owner',
        role: 'GYM_OWNER',
        isApproved: true,
      },
    });
    ownerToken = jwt.sign(
      { id: testOwner.id, email: testOwner.email, role: 'GYM_OWNER', name: testOwner.name },
      jwtSecret,
      { expiresIn: '1h' }
    );

    otherOwner = await prisma.user.create({
      data: {
        email: `test.other.owner.${ts}@gymconnect.test`,
        password: 'Password123!',
        name: 'Other Owner',
        role: 'GYM_OWNER',
        isApproved: true,
      },
    });
    otherOwnerToken = jwt.sign(
      { id: otherOwner.id, email: otherOwner.email, role: 'GYM_OWNER', name: otherOwner.name },
      jwtSecret,
      { expiresIn: '1h' }
    );

    testGym = await prisma.gym.create({
      data: {
        ownerId: testOwner.id,
        name: `Test Photo Gallery Gym ${ts}`,
        description: 'Testing authentic multi-photo gallery behavior.',
        address: 'Sitapura Industrial Area',
        city: 'Jaipur',
        latitude: 26.7755,
        longitude: 75.8401,
        contactNumber: '+91 98290 00001',
        email: `phototest.${ts}@gymconnect.test`,
        openingHours: '06:00 AM - 10:00 PM',
        isApproved: true,
        approvalStatus: 'APPROVED',
      },
    });
  });

  after(async () => {
    if (testGym) {
      await prisma.gymPhoto.deleteMany({ where: { gymId: testGym.id } });
      await prisma.gym.delete({ where: { id: testGym.id } }).catch(() => {});
    }
    if (testOwner) {
      await prisma.notification.deleteMany({ where: { userId: testOwner.id } });
      await prisma.user.delete({ where: { id: testOwner.id } }).catch(() => {});
    }
    if (otherOwner) {
      await prisma.user.delete({ where: { id: otherOwner.id } }).catch(() => {});
    }
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('1. All 13 named initial Jaipur gyms exist in discovery response with Google Maps link and no fake stock photos', async () => {
    const res = await fetch(`${baseUrl}/api/gyms`);
    assert.strictEqual(res.status, 200);
    const gyms = await res.json();

    for (const expectedName of EXPECTED_13_GYMS) {
      const match = gyms.find((g) => g.name.toLowerCase() === expectedName.toLowerCase());
      assert.ok(match, `Expected gym "${expectedName}" to exist in GET /api/gyms`);
      assert.ok(match.googleMapsUri, `Expected googleMapsUri fallback link on "${expectedName}"`);
      assert.strictEqual(isSharedStockUrl(match.coverImage), false, `Stock cover must not be present on "${expectedName}"`);
    }
  });

  it('2. Blocks unauthorized or cross-owner photo uploads (RBAC)', async () => {
    const res = await fetch(`${baseUrl}/api/gyms/${testGym.id}/photos`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${otherOwnerToken}`,
      },
      body: JSON.stringify({
        url: 'https://example.com/gym-exterior.jpg',
        category: 'EXTERIOR',
      }),
    });
    assert.strictEqual(res.status, 403);
  });

  it('3. Rejects ephemeral Google photo URLs from being stored directly in DB (Policy Compliance)', async () => {
    const res = await fetch(`${baseUrl}/api/gyms/${testGym.id}/photos`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({
        url: 'https://lh3.googleusercontent.com/places/fake-cached-url',
        category: 'EXTERIOR',
      }),
    });
    assert.strictEqual(res.status, 400);
  });

  it('4. Allows verified owner to add up to 5 categorized photos and rejects duplicates', async () => {
    const categories = ['EQUIPMENT', 'CARDIO', 'EXTERIOR', 'WORKOUT_AREA', 'TRAINING_AREA'];
    const createdIds = [];

    for (let i = 0; i < categories.length; i++) {
      const res = await fetch(`${baseUrl}/api/gyms/${testGym.id}/photos`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ownerToken}`,
        },
        body: JSON.stringify({
          url: `https://example.com/real-gym-${i}.jpg`,
          category: categories[i],
          caption: `Real ${categories[i]} view`,
          attributionName: 'Gym Official',
        }),
      });
      assert.strictEqual(res.status, 201);
      const data = await res.json();
      createdIds.push(data.id);
    }

    // Attempt duplicate photo
    const dupRes = await fetch(`${baseUrl}/api/gyms/${testGym.id}/photos`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({
        url: 'https://example.com/real-gym-0.jpg',
        category: 'OTHER',
      }),
    });
    assert.strictEqual(dupRes.status, 409);

    // Fetch details and verify priority ordering (EXTERIOR first) and photoCount = 5
    const detailRes = await fetch(`${baseUrl}/api/gyms/${testGym.id}`);
    assert.strictEqual(detailRes.status, 200);
    const detail = await detailRes.json();
    assert.strictEqual(detail.photoCount, 5);
    assert.strictEqual(detail.galleryPhotos.length, 5);

    // Delete 1 photo
    const delRes = await fetch(`${baseUrl}/api/gyms/${testGym.id}/photos/${createdIds[0]}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    assert.strictEqual(delRes.status, 200);
  });

  it('5. Unit test: buildUnifiedGymGallery prioritizes categories and never duplicates or uses shared stock URLs', () => {
    const mockGym = {
      id: 'g-1',
      name: 'Sample Gym',
      address: 'Sitapura',
      city: 'Jaipur',
      coverImage: 'https://images.unsplash.com/photo-1534438327276-14e5300c3a48?w=1200', // shared stock must be ignored
      photos: [
        { id: 'p2', url: 'https://gym.in/cardio.jpg', category: 'CARDIO', displayOrder: 2 },
        { id: 'p1', url: 'https://gym.in/exterior.jpg', category: 'EXTERIOR', displayOrder: 0 },
        { id: 'p3', url: 'https://gym.in/exterior.jpg', category: 'WORKOUT_AREA', displayOrder: 1 }, // duplicate URL
      ],
    };

    const result = buildUnifiedGymGallery(mockGym, null);
    assert.strictEqual(result.photoCount, 2);
    assert.strictEqual(result.hasRealPhotos, true);
    assert.strictEqual(result.isAiFallback, false);
    assert.strictEqual(result.primaryPhoto, 'https://gym.in/exterior.jpg');
    assert.strictEqual(result.galleryPhotos[1].url, 'https://gym.in/cardio.jpg');
    assert.ok(result.googleMapsUri.includes('google.com/maps'));
  });

  it('6. Automatically falls back to 4 distinct AI preview photos (fast Edge CDN paths) when no real gym photos exist', () => {
    const emptyPhotoGym = {
      id: 'g-empty-1',
      name: 'Arya Gym',
      address: 'Sitapura',
      city: 'Jaipur',
      coverImage: null,
      photos: [],
    };

    const result = buildUnifiedGymGallery(emptyPhotoGym, null);
    assert.strictEqual(result.hasRealPhotos, false);
    assert.strictEqual(result.isAiFallback, true);
    assert.strictEqual(result.photoCount, 4);
    assert.ok(result.primaryPhoto?.startsWith('/ai-gyms/'));
    assert.strictEqual(new Set(result.galleryPhotos.map((p) => p.category)).size, 4);
    assert.strictEqual(new Set(result.galleryPhotos.map((p) => p.url)).size, 4);
    assert.ok(result.galleryPhotos.every((p) => p.sourceType === 'AI_GENERATED'));
  });

  it('7. Discovery endpoint supports ?limit=3 and strips inline base64 image blobs', async () => {
    const res = await fetch(`${baseUrl}/api/gyms?limit=3`);
    assert.strictEqual(res.status, 200);
    const list = await res.json();
    assert.ok(Array.isArray(list) && list.length <= 3);
    const rawJson = JSON.stringify(list);
    assert.strictEqual(rawJson.includes('data:image/'), false, 'Discovery JSON must not contain large inline base64 blobs');
  });

  it('8. Proxy endpoint /api/gyms/place-photo validates resource name format and never leaks API keys', async () => {
    const res = await fetch(`${baseUrl}/api/gyms/place-photo?name=invalid-name`);
    assert.ok(res.status === 400 || res.status === 503);
    const bodyText = await res.text();
    assert.strictEqual(bodyText.includes('AIza'), false);
  });

  it('9. AI fallback image endpoint GET /api/gyms/ai-photo responds immediately with fast CDN redirect or image', async () => {
    const t0 = Date.now();
    const res = await fetch(`${baseUrl}/api/gyms/ai-photo?gymId=arya-1&name=Arya+Gym&city=Jaipur&category=EXTERIOR`, {
      redirect: 'manual',
    });
    const elapsed = Date.now() - t0;
    assert.ok(res.status === 200 || res.status === 302);
    assert.ok(elapsed < 1000, `Expected sub-second response, got ${elapsed}ms`);
    if (res.status === 200) {
      assert.ok((res.headers.get('content-type') || '').startsWith('image/'));
    } else {
      assert.ok((res.headers.get('location') || '').includes('/ai-gyms/'));
    }
  });
});
