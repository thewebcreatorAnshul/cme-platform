import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import argon2 from 'argon2';
import { randomBytes } from 'node:crypto';
import { app } from '../apps/api/src/app.js';
import {
  closeDatabase,
  connectDatabase,
  Cohort,
  Membership,
  User,
  AuditEvent,
  Asset,
} from '../apps/api/src/models.js';

// The provider is simulated. No files or credentials are sent to Cloudinary.
const provider = vi.hoisted(() => ({
  inspect: vi.fn(async () => ({ bytes: 100, format: 'pdf' })),
  remove: vi.fn(async () => {}),
  authorizeUpload: vi.fn(() => ({
    cloudName: 'test',
    apiKey: 'test',
    params: {},
    signature: 'test',
  })),
  downloadUrl: vi.fn(() => 'https://example.test/signed-download'),
}));
vi.mock('../apps/api/src/file-storage.js', () => ({ fileStorage: provider }));

describe('Upload API with simulated storage provider', () => {
  const founder = request.agent(app);
  const intern = request.agent(app);
  const other = request.agent(app);
  const password = randomBytes(24).toString('hex');
  let cohortId: string;
  const post = (agent: typeof founder, path: string, body: unknown) =>
    agent.post(path).set('X-CME-Request', '1').send(body);
  beforeAll(async () => {
    connectDatabase(':memory:');
    const passwordHash = await argon2.hash(password);
    const cohort = Cohort.create({ name: 'Upload test' });
    cohortId = cohort._id;
    for (const [name, role, agent] of [
      ['founder', 'FOUNDER', founder],
      ['intern', 'INTERN', intern],
      ['other', 'INTERN', other],
    ] as const) {
      const user = User.create({
        name,
        username: name,
        email: name + '@example.test',
        passwordHash,
        role,
      });
      Membership.create({ cohortId, userId: user._id });
      expect((await post(agent, '/api/auth/login', { identity: name, password })).status).toBe(200);
    }
  }, 30000);
  afterAll(() => closeDatabase());

  it('validates uploads and restricts attachment access', async () => {
    const signed = await post(intern, '/api/assets/sign', { bytes: 100, format: 'pdf' });
    expect(signed.status).toBe(200);
    const assetId = signed.body.data.assetId;
    expect((await post(other, '/api/assets/complete', { assetId })).status).toBe(404);
    expect((await post(intern, '/api/assets/complete', { assetId })).status).toBe(200);
    const task = await post(founder, '/api/tasks', {
      cohortId,
      title: 'Attachment task',
      maxPoints: 10,
      status: 'PUBLISHED',
      cohortWide: true,
    });
    const submitted = await post(intern, '/api/tasks/' + task.body.data._id + '/submission', {
      assets: [assetId],
    });
    expect(submitted.status).toBe(201);
    expect((await other.get('/api/assets/' + assetId + '/download')).status).toBe(403);
    expect((await founder.get('/api/assets/' + assetId + '/download')).body.data.url).toBe(
      'https://example.test/signed-download',
    );
    expect((await intern.get('/api/assets/' + assetId + '/download')).status).toBe(200);
  });

  it('rejects mismatched remote file metadata and cleans up pending assets', async () => {
    const signed = await post(intern, '/api/assets/sign', { bytes: 50, format: 'pdf' });
    const assetId = signed.body.data.assetId;
    expect((await post(intern, '/api/assets/complete', { assetId })).status).toBe(400);
    expect(provider.remove).toHaveBeenCalled();
    expect(await Asset.findById(assetId)).toBeNull();

    const missingSigned = await post(intern, '/api/assets/sign', { bytes: 100, format: 'pdf' });
    const missingId = missingSigned.body.data.assetId;
    provider.inspect.mockRejectedValueOnce(new Error('Not found in Cloudinary'));
    expect((await post(intern, '/api/assets/complete', { assetId: missingId })).status).toBe(400);
    expect(await Asset.findById(missingId)).toBeNull();

    expect(
      await AuditEvent.countDocuments({
        action: { $in: ['ASSET_UPLOAD_SIGNED', 'ASSET_UPLOAD_COMPLETED', 'ASSET_UPLOAD_REJECTED'] },
      }),
    ).toBeGreaterThanOrEqual(3);
  });
});
