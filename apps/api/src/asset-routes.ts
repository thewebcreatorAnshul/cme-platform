import { Router } from 'express';
import { z } from 'zod';
import { ApiError, requirePermission, cohortAccess } from './security.js';
import { wrap, parse, id, send, audit } from './http.js';
import { randomUUID } from 'node:crypto';
import { fileStorage } from './file-storage.js';
import { Asset, SubmissionVersion, Submission } from './models.js';

export const router = Router();
function storage() {
  if (!fileStorage) throw new ApiError(503, 'File uploads are not configured. Use text or a link.');
  return fileStorage;
}
router.post(
  '/api/assets/sign',
  wrap(async (req, res) => {
    const provider = storage();
    if (req.auth.role !== 'INTERN') throw new ApiError(403, 'Permission denied');
    const { bytes, format } = parse(
      z.object({
        bytes: z
          .number()
          .int()
          .positive()
          .max(10 * 1024 * 1024),
        format: z.enum(['pdf', 'png', 'jpg', 'jpeg']),
      }),
      req.body,
    );
    const publicId = `cme/${req.auth.id}/${randomUUID()}`;
    const a = await Asset.create({ ownerId: req.auth.id, publicId, bytes, format });
    audit(req.auth.id, 'ASSET_UPLOAD_SIGNED', String(a._id), undefined, { bytes, format });
    send(res, {
      assetId: String(a._id),
      ...provider.authorizeUpload(publicId),
    });
  }),
);
router.post(
  '/api/assets/complete',
  wrap(async (req, res) => {
    const provider = storage();
    const { assetId } = parse(z.object({ assetId: z.string() }), req.body);
    const a = await Asset.findOne({ _id: id(assetId), ownerId: req.auth.id, state: 'PENDING' });
    if (!a) throw new ApiError(404, 'Upload not found');
    let remote: { bytes: number; format: string };
    try {
      remote = await provider.inspect(a.publicId);
    } catch {
      await Asset.deleteMany({ _id: a._id });
      throw new ApiError(400, 'Uploaded file not found in storage');
    }
    if (
      remote.bytes > 10 * 1024 * 1024 ||
      !['pdf', 'png', 'jpg', 'jpeg'].includes(remote.format) ||
      remote.bytes !== a.bytes ||
      (remote.format !== a.format &&
        !(['jpg', 'jpeg'].includes(remote.format) && ['jpg', 'jpeg'].includes(a.format)))
    ) {
      await provider.remove(a.publicId);
      await Asset.deleteMany({ _id: a._id });
      audit(req.auth.id, 'ASSET_UPLOAD_REJECTED', String(a._id), undefined, {
        bytes: remote.bytes,
        format: remote.format,
      });
      throw new ApiError(400, 'Uploaded file failed validation');
    }
    a.state = 'READY';
    a.format = remote.format;
    await a.save();
    audit(req.auth.id, 'ASSET_UPLOAD_COMPLETED', String(a._id), undefined, {
      bytes: remote.bytes,
      format: remote.format,
    });
    send(res, { assetId: String(a._id) });
  }),
);
router.get(
  '/api/assets/:id/download',
  wrap(async (req, res) => {
    const provider = storage();
    const a = await Asset.findOne({ _id: id(req.params.id), state: 'READY' });
    if (!a) throw new ApiError(404, 'File not found');
    if (String(a.ownerId) !== req.auth.id) {
      requirePermission(req.auth.role, 'review');
      const versions = await SubmissionVersion.find({ assets: String(a._id) }).lean();
      let allowed = false;
      for (const v of versions) {
        const s = await Submission.findById(v.submissionId);
        if (s) {
          try {
            await cohortAccess(req.auth, String(s.cohortId), true);
            allowed = true;
            break;
          } catch {
            /* no access */
          }
        }
      }
      if (!allowed) throw new ApiError(403, 'File access denied');
    }
    const url = provider.downloadUrl(a.publicId, a.format);
    send(res, { url });
  }),
);
