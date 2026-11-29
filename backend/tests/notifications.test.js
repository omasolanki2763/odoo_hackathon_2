const request = require('supertest');
const { connect, disconnect } = require('./setup');
const { generateToken } = require('../src/config/jwt');
const User = require('../src/models/User');
const Notification = require('../src/models/Notification');
const app = require('../src/app');

jest.setTimeout(120000);

beforeAll(async () => {
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-for-notifications';
  await connect();
});

afterAll(disconnect);

let memberCounter = 0;

const createMember = async (overrides = {}) => {
  memberCounter += 1;
  const user = await User.create({
    username: `notif_member_${memberCounter}`,
    email: `notif_member_${memberCounter}@rewear.test`,
    password: 'Password1',
    points: 100,
    ...overrides
  });
  return { user, token: generateToken(user._id) };
};

describe('Notification API routes and caller isolation', () => {
  test('returns caller notifications and supports unread count, read-all, and isRead filtering', async () => {
    const alice = await createMember();
    const bob = await createMember();

    // Seed notifications for Alice: 2 unread, 1 read
    const n1 = await Notification.create({
      userId: alice.user._id,
      type: 'swap_request',
      title: 'New swap request',
      message: 'Someone wants your jacket',
      isRead: false
    });
    const n2 = await Notification.create({
      userId: alice.user._id,
      type: 'points_received',
      title: 'Points added',
      message: '75 points added',
      isRead: false
    });
    const n3 = await Notification.create({
      userId: alice.user._id,
      type: 'item_approved',
      title: 'Item approved',
      message: 'Fisherman knit approved',
      isRead: true
    });

    // Seed 1 unread notification for Bob
    await Notification.create({
      userId: bob.user._id,
      type: 'swap_request',
      title: 'Bob swap request',
      message: 'Someone wants Bob item',
      isRead: false
    });

    // 1. GET /api/notifications/unread/count for Alice
    const countRes = await request(app)
      .get('/api/notifications/unread/count')
      .set('Authorization', `Bearer ${alice.token}`);
    expect(countRes.status).toBe(200);
    expect(countRes.body.data.unreadCount).toBe(2);

    // 2. GET /api/notifications (all) for Alice: must return all 3 (both read and unread)
    const allRes = await request(app)
      .get('/api/notifications')
      .set('Authorization', `Bearer ${alice.token}`);
    expect(allRes.status).toBe(200);
    expect(allRes.body.data).toHaveLength(3);
    const ids = allRes.body.data.map((n) => n._id.toString());
    expect(ids).toContain(n1._id.toString());
    expect(ids).toContain(n2._id.toString());
    expect(ids).toContain(n3._id.toString());

    // 3. GET /api/notifications?isRead=false: returns only unread (n1, n2)
    const unreadRes = await request(app)
      .get('/api/notifications?isRead=false')
      .set('Authorization', `Bearer ${alice.token}`);
    expect(unreadRes.status).toBe(200);
    expect(unreadRes.body.data).toHaveLength(2);

    // 4. PUT /api/notifications/:id/read marks single notification as read
    const readOneRes = await request(app)
      .put(`/api/notifications/${n1._id}/read`)
      .set('Authorization', `Bearer ${alice.token}`);
    expect(readOneRes.status).toBe(200);
    expect(readOneRes.body.data.isRead).toBe(true);

    const countAfterOne = await request(app)
      .get('/api/notifications/unread/count')
      .set('Authorization', `Bearer ${alice.token}`);
    expect(countAfterOne.body.data.unreadCount).toBe(1);

    // 5. PUT /api/notifications/read-all marks all Alice's notifications as read
    const readAllRes = await request(app)
      .put('/api/notifications/read-all')
      .set('Authorization', `Bearer ${alice.token}`);
    expect(readAllRes.status).toBe(200);

    const countAfterAll = await request(app)
      .get('/api/notifications/unread/count')
      .set('Authorization', `Bearer ${alice.token}`);
    expect(countAfterAll.body.data.unreadCount).toBe(0);

    // Bob's unread count must still be 1 (unaffected by Alice's read-all)
    const bobCount = await request(app)
      .get('/api/notifications/unread/count')
      .set('Authorization', `Bearer ${bob.token}`);
    expect(bobCount.body.data.unreadCount).toBe(1);
  });

  test('a member can never read, mark, or delete another member notification', async () => {
    const victim = await createMember();
    const attacker = await createMember();

    const notif = await Notification.create({
      userId: victim.user._id,
      type: 'swap_accepted',
      title: 'Private accepted swap',
      message: 'Meet at station',
      isRead: false
    });

    // Attacker cannot view victim's notification by ID
    const getRes = await request(app)
      .get(`/api/notifications/${notif._id}`)
      .set('Authorization', `Bearer ${attacker.token}`);
    expect(getRes.status).toBe(403);

    // Attacker cannot mark victim's notification as read
    const putRes = await request(app)
      .put(`/api/notifications/${notif._id}/read`)
      .set('Authorization', `Bearer ${attacker.token}`);
    expect(putRes.status).toBe(403);

    // Attacker cannot delete victim's notification
    const delRes = await request(app)
      .delete(`/api/notifications/${notif._id}`)
      .set('Authorization', `Bearer ${attacker.token}`);
    expect(delRes.status).toBe(403);

    // Verify victim's notification is still intact and unread
    const checkDoc = await Notification.findById(notif._id);
    expect(checkDoc).not.toBeNull();
    expect(checkDoc.isRead).toBe(false);
  });

  test('updates allowlisted notification email preferences on PUT /api/auth/profile', async () => {
    const member = await createMember();

    const updateRes = await request(app)
      .put('/api/auth/profile')
      .set('Authorization', `Bearer ${member.token}`)
      .send({
        preferences: {
          notifications: {
            newSwapRequests: true,
            swapStatusChanges: true,
            pointsActivity: true,
            adminDecisions: false
          }
        }
      });

    expect(updateRes.status).toBe(200);
    const updatedUser = await User.findById(member.user._id);
    expect(updatedUser.preferences.notifications.pointsActivity).toBe(true);
    expect(updatedUser.preferences.notifications.adminDecisions).toBe(false);
    expect(updatedUser.preferences.notifications.newSwapRequests).toBe(true);
  });
});
