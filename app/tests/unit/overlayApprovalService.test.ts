import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockBatchSet = vi.fn();
const mockBatchUpdate = vi.fn();
const mockBatchCommit = vi.fn();
const mockDeleteDoc = vi.fn();
const mockUpdateDoc = vi.fn();

vi.mock('firebase/firestore', () => ({
  writeBatch: () => ({ set: mockBatchSet, update: mockBatchUpdate, commit: mockBatchCommit }),
  doc: vi.fn((_db, ...path) => path.join('/')),
  collection: vi.fn((_db, path) => path),
  serverTimestamp: vi.fn(() => 'SERVER_TS'),
  deleteDoc: (...args) => mockDeleteDoc(...args),
  updateDoc: (...args) => mockUpdateDoc(...args),
}));

vi.mock('../../src/firebase', () => ({ db: {} }));
vi.mock('../../src/utils/logError', () => ({ logError: vi.fn() }));

vi.mock('../../src/utils/geojson', () => ({
  sanitizeGeoJSON: (raw) => {
    if (!raw || raw.type !== 'FeatureCollection') throw new Error('Invalid GeoJSON.');
    return raw;
  },
}));

const { approveUpload, rejectUpload, deleteUpload } = await import('../../src/services/overlayApprovalService');

const upload = {
  name: 'Trail',
  description: 'A trail',
  color: '#ff0000',
  geojson: JSON.stringify({ type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [0, 0] }, properties: {} }] }),
  featureCount: 1,
};

beforeEach(() => vi.clearAllMocks());

describe('approveUpload', () => {
  it('creates overlay and updates upload in a batch', async () => {
    mockBatchCommit.mockResolvedValue(undefined);
    await approveUpload('up1', upload, 'admin1');
    expect(mockBatchSet).toHaveBeenCalledOnce();
    expect(mockBatchUpdate).toHaveBeenCalledOnce();
    expect(mockBatchCommit).toHaveBeenCalledOnce();
  });

  it('throws on invalid GeoJSON', async () => {
    await expect(
      approveUpload('up2', { ...upload, geojson: '{"bad":true}' }, 'admin1')
    ).rejects.toThrow('Invalid GeoJSON');
  });

  it('throws on unparseable JSON', async () => {
    await expect(
      approveUpload('up3', { ...upload, geojson: 'not json' }, 'admin1')
    ).rejects.toThrow();
  });
});

describe('rejectUpload', () => {
  it('updates the document with rejected status', async () => {
    mockUpdateDoc.mockResolvedValue(undefined);
    await rejectUpload('up1', 'admin1', 'Looks wrong');
    expect(mockUpdateDoc).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ status: 'rejected', reviewedBy: 'admin1', reviewNote: 'Looks wrong' })
    );
  });

  it('omits reviewNote when note is empty', async () => {
    mockUpdateDoc.mockResolvedValue(undefined);
    await rejectUpload('up1', 'admin1', '');
    const call = mockUpdateDoc.mock.calls[0][1];
    expect(call).not.toHaveProperty('reviewNote');
  });
});

describe('deleteUpload', () => {
  it('deletes the document', async () => {
    mockDeleteDoc.mockResolvedValue(undefined);
    await deleteUpload('up1');
    expect(mockDeleteDoc).toHaveBeenCalledOnce();
  });

  it('throws and logs on failure', async () => {
    mockDeleteDoc.mockRejectedValue(new Error('fail'));
    await expect(deleteUpload('up1')).rejects.toThrow('fail');
  });
});