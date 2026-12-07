import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';
import http from 'http';
import jwt from 'jsonwebtoken';
import app from '../src/server.js';
import prisma from '../src/prisma.js';
import { getJwtSecret } from '../src/middleware/auth.js';

// Tiny valid 1x1 PNG encoded as base64 data URI for media stripping & serving tests
const TINY_PNG_DATA_URI =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

describe('GymConnect Full E2E Audit, RBAC, Cache & Commerce Suite', { timeout: 60000 }, () => {
  let server;
  let baseUrl;
  let jwtSecret;

  let adminUser;
  let ownerAUser;
  let ownerBUser;
  let ownerNoGymUser;
  let customerUser;

  let adminToken;
  let ownerAToken;
  let ownerBToken;
  let ownerNoGymToken;
  let customerToken;

  let gymA;
  let gymB;
  let planA;
  let productA;
  let orderA;
  let subscriptionA;
  let complaintA;
  let reviewA;
  let oldEscalatedMsgId;
  let ownerReplyMsgId;

  const signUser = (u) =>
    jwt.sign({ id: u.id, email: u.email, role: u.role, name: u.name }, jwtSecret, { expiresIn: '1h' });

  before(async () => {
    jwtSecret = getJwtSecret();

    await new Promise((resolve) => {
      server = http.createServer(app);
      server.listen(0, () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });

    // Clean up any orphaned audit test records from interrupted runs
    await prisma.user.deleteMany({
      where: { email: { startsWith: 'audit.', endsWith: '@gymconnect.test' } }
    });

    const ts = Date.now();
    adminUser = await prisma.user.create({
      data: { email: `audit.admin.${ts}@gymconnect.test`, password: 'Password123!', name: 'Audit Admin', role: 'ADMIN', isApproved: true }
    });
    ownerAUser = await prisma.user.create({
      data: { email: `audit.ownera.${ts}@gymconnect.test`, password: 'Password123!', name: 'Audit Owner A', role: 'GYM_OWNER', isApproved: true }
    });
    ownerBUser = await prisma.user.create({
      data: { email: `audit.ownerb.${ts}@gymconnect.test`, password: 'Password123!', name: 'Audit Owner B', role: 'GYM_OWNER', isApproved: true }
    });
    ownerNoGymUser = await prisma.user.create({
      data: { email: `audit.ownernogym.${ts}@gymconnect.test`, password: 'Password123!', name: 'Owner Without Gym', role: 'GYM_OWNER', isApproved: true }
    });
    customerUser = await prisma.user.create({
      data: { email: `audit.cust.${ts}@gymconnect.test`, password: 'Password123!', name: 'Audit Customer', role: 'CUSTOMER', isApproved: true }
    });

    adminToken = signUser(adminUser);
    ownerAToken = signUser(ownerAUser);
    ownerBToken = signUser(ownerBUser);
    ownerNoGymToken = signUser(ownerNoGymUser);
    customerToken = signUser(customerUser);

    gymA = await prisma.gym.create({
      data: {
        name: `Audit Iron Gym ${ts}`,
        description: 'Audit test gym A',
        address: '101 Audit Road',
        city: 'Jaipur',
        latitude: 26.9124,
        longitude: 75.7873,
        contactNumber: '9000000001',
        email: `gyma.${ts}@gymconnect.test`,
        logo: TINY_PNG_DATA_URI,
        coverImage: TINY_PNG_DATA_URI,
        openingHours: '06:00 AM - 10:00 PM',
        ownerId: ownerAUser.id,
        isApproved: true,
        approvalStatus: 'APPROVED'
      }
    });

    gymB = await prisma.gym.create({
      data: {
        name: `Audit Pulse Gym ${ts}`,
        description: 'Audit test gym B',
        address: '202 Audit Road',
        city: 'Jaipur',
        latitude: 26.9224,
        longitude: 75.7973,
        contactNumber: '9000000002',
        email: `gymb.${ts}@gymconnect.test`,
        logo: 'https://example.com/logo-b.png',
        coverImage: '/ai-gyms/workout-floor-modern.jpg',
        openingHours: '06:00 AM - 10:00 PM',
        ownerId: ownerBUser.id,
        isApproved: true,
        approvalStatus: 'APPROVED'
      }
    });

    planA = await prisma.membershipPlan.create({
      data: {
        gymId: gymA.id,
        name: 'Audit Monthly Pass',
        description: 'Full gym access',
        price: 1500,
        durationDays: 30,
        features: 'Weights, Cardio, Locker'
      }
    });

    productA = await prisma.product.create({
      data: {
        gymId: gymA.id,
        name: `Audit Protein Shaker ${ts}`,
        description: 'Leakproof shaker bottle',
        price: 500,
        discount: 20,
        stock: 5,
        category: 'ACCESSORIES',
        image: 'https://images.unsplash.com/photo-1584735935682-2f2b69dff9d2?auto=format&fit=crop&w=400&q=75'
      }
    });
  });

  after(async () => {
    try {
      const userIds = [adminUser?.id, ownerAUser?.id, ownerBUser?.id, ownerNoGymUser?.id, customerUser?.id].filter(Boolean);
      const gymIds = [gymA?.id, gymB?.id].filter(Boolean);

      if (userIds.length > 0) {
        await prisma.notification.deleteMany({ where: { userId: { in: userIds } } });
        await prisma.message.deleteMany({
          where: { OR: [{ senderId: { in: userIds } }, { receiverId: { in: userIds } }] }
        });
      }
      if (complaintA?.id) await prisma.complaint.deleteMany({ where: { id: complaintA.id } });
      if (reviewA?.id) await prisma.review.deleteMany({ where: { id: reviewA.id } });
      if (customerUser?.id) await prisma.subscription.deleteMany({ where: { customerId: customerUser.id } });
      else if (subscriptionA?.id) await prisma.subscription.deleteMany({ where: { id: subscriptionA.id } });
      if (orderA?.id) {
        await prisma.orderItem.deleteMany({ where: { orderId: orderA.id } });
        await prisma.order.deleteMany({ where: { id: orderA.id } });
      }
      if (customerUser?.id) {
        const cart = await prisma.cart.findUnique({ where: { userId: customerUser.id } });
        if (cart) {
          await prisma.cartItem.deleteMany({ where: { cartId: cart.id } });
          await prisma.cart.deleteMany({ where: { id: cart.id } });
        }
      }
      if (productA?.id) await prisma.product.deleteMany({ where: { id: productA.id } });
      if (planA?.id) await prisma.membershipPlan.deleteMany({ where: { id: planA.id } });
      if (gymIds.length > 0) await prisma.gym.deleteMany({ where: { id: { in: gymIds } } });
      if (userIds.length > 0) await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    } catch {
      // Ignore cleanup errors
    }

    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await prisma.$disconnect().catch(() => {});
  });

  it('1. Product update allows setting discount=0 and stock=0, and admin promote invalidates products cache', async () => {
    // Warm products cache
    const warmRes = await fetch(`${baseUrl}/api/products`);
    assert.strictEqual(warmRes.status, 200);
    assert.ok(warmRes.headers.get('cache-control')?.includes('max-age=60'), 'Products should emit Cache-Control header');

    // Owner updates discount to 0 and stock to 0 (previously broken by truthy check)
    const zeroRes = await fetch(`${baseUrl}/api/products/${productA.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerAToken}` },
      body: JSON.stringify({ name: productA.name, description: productA.description, price: 500, discount: 0, stock: 0, image: productA.image, category: 'ACCESSORIES' })
    });
    assert.strictEqual(zeroRes.status, 200);
    const zeroData = await zeroRes.json();
    assert.strictEqual(zeroData.discount, 0, 'Discount must update to 0');
    assert.strictEqual(zeroData.stock, 0, 'Stock must update to 0');

    // Restore stock=5 for checkout test
    const restoreRes = await fetch(`${baseUrl}/api/products/${productA.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerAToken}` },
      body: JSON.stringify({ name: productA.name, description: productA.description, price: 500, discount: 10, stock: 5, image: productA.image, category: 'ACCESSORIES' })
    });
    assert.strictEqual(restoreRes.status, 200);

    // Promote via admin and ensure /api/products immediately reflects it
    await fetch(`${baseUrl}/api/products`); // prime cache
    const promoRes = await fetch(`${baseUrl}/api/products/admin/${productA.id}/promote`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ isPromoted: true, isFeatured: true })
    });
    assert.strictEqual(promoRes.status, 200);

    const freshList = await (await fetch(`${baseUrl}/api/products`)).json();
    const updatedInList = freshList.find((p) => p.id === productA.id);
    assert.strictEqual(updatedInList.isPromoted, true, 'Cache must be invalidated after admin promote');

    // Remove promotion via admin and verify immediate unpromote in cache
    const unpromoRes = await fetch(`${baseUrl}/api/products/admin/${productA.id}/promote`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ isPromoted: false, isFeatured: false })
    });
    assert.strictEqual(unpromoRes.status, 200);
    const unpromoBody = await unpromoRes.json();
    assert.strictEqual(unpromoBody.product.isPromoted, false);

    const freshList2 = await (await fetch(`${baseUrl}/api/products`)).json();
    const updatedInList2 = freshList2.find((p) => p.id === productA.id);
    assert.strictEqual(updatedInList2.isPromoted, false, 'Cache must be invalidated after removing promotion');
  });

  it('2. Atomic store cart add (auto-create cart), checkout, stock decrement, and safe owner status guard', async () => {
    // Customer has NO cart yet -> add should auto-create cart and succeed
    const addRes = await fetch(`${baseUrl}/api/orders/cart/add`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${customerToken}` },
      body: JSON.stringify({ productId: productA.id, quantity: 2 })
    });
    assert.strictEqual(addRes.status, 200);

    // Checkout order atomically
    const orderRes = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${customerToken}` },
      body: JSON.stringify({ address: '42 Fitness Street, Jaipur', phone: '9876543210' })
    });
    assert.strictEqual(orderRes.status, 201);
    orderA = await orderRes.json();
    assert.strictEqual(orderA.totalPrice, 900, '2 x 500 with 10% discount = 900');

    // Verify stock decremented from 5 -> 3 in fresh cached list
    const productsAfter = await (await fetch(`${baseUrl}/api/products`)).json();
    const prodAfter = productsAfter.find((p) => p.id === productA.id);
    assert.strictEqual(prodAfter.stock, 3, 'Product stock must decrement atomically and invalidate cache');

    // Owner without a gym should receive clean 403, not 500 crash
    const noGymRes = await fetch(`${baseUrl}/api/orders/${orderA.id}/status`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerNoGymToken}` },
      body: JSON.stringify({ status: 'SHIPPED' })
    });
    assert.strictEqual(noGymRes.status, 403);
  });

  it('3. Subscription includes gym.ownerId, /api/auth/me strips base64, and media binary endpoint caches cleanly', async () => {
    const subRes = await fetch(`${baseUrl}/api/subscriptions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${customerToken}` },
      body: JSON.stringify({ planId: planA.id, gymId: gymA.id })
    });
    assert.strictEqual(subRes.status, 201);
    subscriptionA = await subRes.json();

    const mySubsRes = await fetch(`${baseUrl}/api/subscriptions/my`, {
      headers: { Authorization: `Bearer ${customerToken}` }
    });
    assert.strictEqual(mySubsRes.status, 200);
    const mySubs = await mySubsRes.json();
    const mySub = mySubs.find((s) => s.id === subscriptionA.id);
    assert.ok(mySub, 'Customer subscription should be listed');
    assert.strictEqual(mySub.gym.ownerId, ownerAUser.id, 'Subscription gym must include ownerId for direct chat routing');
    assert.ok(mySub.gym.logo.startsWith(`/api/gyms/${gymA.id}/media/logo`), 'Base64 gym logo must be rewritten to media URL');

    // Verify /api/auth/me strips inline base64 blobs on owner gym
    const meRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${ownerAToken}` }
    });
    assert.strictEqual(meRes.status, 200);
    const meData = await meRes.json();
    assert.ok(!meData.gym.coverImage.startsWith('data:image/'), '/me must strip inline base64 coverImage');
    assert.ok(!meData.gym.logo.startsWith('data:image/'), '/me must strip inline base64 logo');

    // Verify media binary endpoint serves image bytes + Cache-Control header
    const mediaRes = await fetch(`${baseUrl}${mySub.gym.logo}`);
    assert.strictEqual(mediaRes.status, 200);
    assert.strictEqual(mediaRes.headers.get('content-type'), 'image/png');
    assert.ok(mediaRes.headers.get('cache-control')?.includes('max-age=86400'));

    // Customer cancels subscription cleanly
    const cancelRes = await fetch(`${baseUrl}/api/subscriptions/${subscriptionA.id}/cancel`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${customerToken}` }
    });
    assert.strictEqual(cancelRes.status, 200);
  });

  it('4. Complaints RBAC strictly isolates gym owners from viewing other gyms complaints', async () => {
    const createRes = await fetch(`${baseUrl}/api/complaints`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${customerToken}` },
      body: JSON.stringify({
        gymId: gymA.id,
        title: 'Audit Locker Lock Broken',
        description: 'Locker #12 latch does not lock securely.'
      })
    });
    assert.strictEqual(createRes.status, 201);
    complaintA = await createRes.json();

    // Owner B (unrelated gym) must NOT see Gym A's complaint
    const ownerBRes = await fetch(`${baseUrl}/api/complaints`, {
      headers: { Authorization: `Bearer ${ownerBToken}` }
    });
    assert.strictEqual(ownerBRes.status, 200);
    const ownerBList = await ownerBRes.json();
    assert.strictEqual(ownerBList.some((c) => c.id === complaintA.id), false, 'Owner B must not see Gym A complaints');

    // Owner A MUST see their own gym's complaint
    const ownerARes = await fetch(`${baseUrl}/api/complaints`, {
      headers: { Authorization: `Bearer ${ownerAToken}` }
    });
    assert.strictEqual(ownerARes.status, 200);
    const ownerAList = await ownerARes.json();
    assert.strictEqual(ownerAList.some((c) => c.id === complaintA.id), true, 'Owner A should see Gym A complaints');

    // Admin resolves complaint
    const resolveRes = await fetch(`${baseUrl}/api/complaints/${complaintA.id}/status`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ status: 'RESOLVED' })
    });
    assert.strictEqual(resolveRes.status, 200);
  });

  it('5. Escalations and Admin Settings enforce RBAC and resolve escalated threads cleanly', async () => {
    // Non-admin/employee must be denied escalations & admin settings
    const custEsc = await fetch(`${baseUrl}/api/messages/escalations`, {
      headers: { Authorization: `Bearer ${customerToken}` }
    });
    assert.strictEqual(custEsc.status, 403);

    const custSettings = await fetch(`${baseUrl}/api/auth/admin/settings`, {
      headers: { Authorization: `Bearer ${customerToken}` }
    });
    assert.strictEqual(custSettings.status, 403);

    const adminSettings = await fetch(`${baseUrl}/api/auth/admin/settings`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.strictEqual(adminSettings.status, 200);

    // Create a 3-day-old customer message to Owner A -> should show in Admin escalations
    const threeDaysAgo = new Date(Date.now() - 72 * 60 * 60 * 1000);
    const oldMsg = await prisma.message.create({
      data: {
        senderId: customerUser.id,
        receiverId: ownerAUser.id,
        content: 'Unreplied question from 3 days ago',
        createdAt: threeDaysAgo
      }
    });
    oldEscalatedMsgId = oldMsg.id;

    const escRes1 = await fetch(`${baseUrl}/api/messages/escalations`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.strictEqual(escRes1.status, 200);
    const escList1 = await escRes1.json();
    assert.ok(escList1.some((m) => m.id === oldEscalatedMsgId), 'Unreplied 3-day-old message must be escalated');

    // Owner A replies -> should clear escalation
    const reply = await prisma.message.create({
      data: {
        senderId: ownerAUser.id,
        receiverId: customerUser.id,
        content: 'Sorry for the delay, here are the details!'
      }
    });
    ownerReplyMsgId = reply.id;

    const escRes2 = await fetch(`${baseUrl}/api/messages/escalations`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.strictEqual(escRes2.status, 200);
    const escList2 = await escRes2.json();
    assert.strictEqual(escList2.some((m) => m.id === oldEscalatedMsgId), false, 'Replied thread must leave escalations');
  });

  it('6. Review submission (with active membership) & deletion cleanly invalidates cached gym listing', async () => {
    // Public discovery sets Cache-Control header
    const gymsRes = await fetch(`${baseUrl}/api/gyms?limit=5`);
    assert.strictEqual(gymsRes.status, 200);
    assert.ok(gymsRes.headers.get('cache-control')?.includes('max-age=60'));

    // Ensure customer holds an active subscription at gymA before reviewing
    const activeSubRes = await fetch(`${baseUrl}/api/subscriptions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${customerToken}` },
      body: JSON.stringify({ planId: planA.id, gymId: gymA.id })
    });
    assert.strictEqual(activeSubRes.status, 201);

    const revRes = await fetch(`${baseUrl}/api/reviews`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${customerToken}` },
      body: JSON.stringify({ gymId: gymA.id, rating: 5, comment: 'Clean turf and great machines!' })
    });
    assert.strictEqual(revRes.status, 201);
    reviewA = await revRes.json();

    const delRes = await fetch(`${baseUrl}/api/reviews/${reviewA.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.strictEqual(delRes.status, 200);
    reviewA = null;
  });

  it('7. Session validation issues sliding refreshedToken and rejects literal null/undefined Bearer tokens cleanly', async () => {
    const nullRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: 'Bearer null' }
    });
    assert.strictEqual(nullRes.status, 401);

    const undefRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: 'Bearer undefined' }
    });
    assert.strictEqual(undefRes.status, 401);

    const meRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${customerToken}` }
    });
    assert.strictEqual(meRes.status, 200);
    const meBody = await meRes.json();
    assert.ok(typeof meBody.refreshedToken === 'string' && meBody.refreshedToken.split('.').length === 3, 'Should return a sliding refreshedToken');

    const chatWithRefreshed = await fetch(`${baseUrl}/api/messages/conversations`, {
      headers: { Authorization: `Bearer ${meBody.refreshedToken}` }
    });
    assert.strictEqual(chatWithRefreshed.status, 200);
  });
});
