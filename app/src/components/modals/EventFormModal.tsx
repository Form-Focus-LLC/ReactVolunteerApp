import { useState, useRef } from 'react';
import { X, Upload, Trash2, Loader, Check, Image as ImageIcon, Star } from 'lucide-react';
import { ref, uploadBytes } from 'firebase/storage';
import { storage, db } from '../../firebase';
import { doc, collection } from 'firebase/firestore';
import { useApp } from '../../context/AppContext';
import { deleteEventImageFn } from '../../libs/callables';
import { logError } from '../../utils/logError';
import { makeThumbnail } from '../../utils/thumbnail';
import StorageImage from '../shared/StorageImage';
import MapView from '../Map';
import type { EventImage } from '@watershed/shared';

export default function EventFormModal() {
  const {
    editingEventId,
    setEditingEventId,
    setShowEventModal,
    saveEvent,
    eventForm,
    setEventForm,
    eventError,
    setEventError,
    overlayGroups,
    effectiveVisibleIds,
    runBackendTask,
  } = useApp();

  // Status for adding images: 'empty' | 'loading' | 'progress' | 'failure' | 'success'
  const [imageUploadStatus, setImageUploadStatus] = useState<'empty' | 'loading' | 'progress' | 'failure' | 'success'>('empty');
  const [imageUploadMessage, setImageUploadMessage] = useState<string>('');
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Pre-generate an event ID if creating a new event so images have a valid scope path
  const [activeEventId] = useState<string>(() => {
    if (editingEventId) return editingEventId;
    const newDocRef = doc(collection(db, 'events'));
    setEditingEventId(newDocRef.id);
    return newDocRef.id;
  });

  const images: EventImage[] = Array.isArray(eventForm.images) ? eventForm.images : [];

  const handleImageSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // 1. Client-side sanitization: mime type (jpeg, png, webp)
    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp'];
    if (!allowedTypes.includes(file.type)) {
      setImageUploadStatus('failure');
      setImageUploadMessage('Invalid image type. Only JPEG, PNG, and WebP are allowed.');
      logError(new Error('Invalid image type: ' + file.type), 'EventFormModal-imageType', { fileName: file.name, type: file.type });
      e.target.value = '';
      return;
    }

    // 2. Client-side sanitization: reasonable size limit 5 MB
    const maxSize = 5 * 1024 * 1024;
    if (file.size > maxSize) {
      setImageUploadStatus('failure');
      setImageUploadMessage('File size exceeds 5 MB limit.');
      logError(new Error('Image size limit exceeded: ' + file.size), 'EventFormModal-imageSize', { fileName: file.name, size: file.size });
      e.target.value = '';
      return;
    }

    setImageUploadStatus('loading');
    setImageUploadMessage('Uploading image...');
    setUploadProgress(20);

    try {
      const ext = file.type === 'image/webp' ? 'webp' : file.type === 'image/png' ? 'png' : 'jpg';
      const imageId = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const storagePath = `events/${activeEventId}/${imageId}.${ext}`;

      setUploadProgress(40);
      const fileRef = ref(storage, storagePath);
      await uploadBytes(fileRef, file, { contentType: file.type });
      setUploadProgress(70);

      // Thumbnail generation
      let thumbnailPath = '';
      const thumbBlob = await makeThumbnail(file);
      if (thumbBlob) {
        thumbnailPath = `events/${activeEventId}/thumb_${imageId}.jpg`;
        const thumbRef = ref(storage, thumbnailPath);
        await uploadBytes(thumbRef, thumbBlob, { contentType: 'image/jpeg' });
      }

      setUploadProgress(100);

      const newImage: EventImage = {
        id: imageId,
        path: storagePath,
        caption: '',
        thumbnailPath: thumbnailPath || undefined,
        isCover: images.length === 0, // first image defaults to cover
      };

      setEventForm((prev: any) => ({
        ...prev,
        images: [...(prev.images || []), newImage],
      }));

      setImageUploadStatus('success');
      setImageUploadMessage('Image uploaded successfully!');
      setTimeout(() => {
        setImageUploadStatus('empty');
        setImageUploadMessage('');
      }, 2500);
    } catch (err: any) {
      setImageUploadStatus('failure');
      setImageUploadMessage(err?.message || 'Failed to upload image.');
      // Crashlytics logging
      logError(err, 'EventFormModal-imageUploadFailure', {
        eventId: activeEventId,
        fileName: file.name,
      });
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleCaptionChange = (index: number, caption: string) => {
    setEventForm((prev: any) => {
      const nextImages = [...(prev.images || [])];
      nextImages[index] = { ...nextImages[index], caption };
      return { ...prev, images: nextImages };
    });
  };

  const handleSetCover = (index: number) => {
    setEventForm((prev: any) => {
      const nextImages = (prev.images || []).map((img: EventImage, i: number) => ({
        ...img,
        isCover: i === index,
      }));
      return { ...prev, images: nextImages };
    });
  };

  const handleRemoveImage = async (index: number) => {
    const target = images[index];
    if (!target) return;

    try {
      if (activeEventId && target.path) {
        await runBackendTask('Removing image from storage...', () =>
          deleteEventImageFn({
            eventId: activeEventId,
            imageId: target.id,
            path: target.path,
            thumbnailPath: target.thumbnailPath,
          })
        );
      }
      setEventForm((prev: any) => {
        const nextImages = (prev.images || []).filter((_: any, i: number) => i !== index);
        // Ensure at least one image remains cover if any exist
        if (nextImages.length > 0 && !nextImages.some((img: EventImage) => img.isCover)) {
          nextImages[0].isCover = true;
        }
        return { ...prev, images: nextImages };
      });
    } catch (err) {
      logError(err, 'EventFormModal-removeImage', { eventId: activeEventId, imagePath: target.path });
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-[2000] p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl p-6 sm:p-8 max-w-2xl w-full shadow-2xl my-8">
        <div className="flex justify-between items-center mb-6">
          <h2 className="text-2xl font-bold text-gray-800">
            {editingEventId ? 'Edit Event' : 'New Event'}
          </h2>
          <button
            onClick={() => setShowEventModal(false)}
            className="text-gray-400 hover:text-gray-600"
            aria-label="Close modal"
          >
            <X size={24} />
          </button>
        </div>

        <form onSubmit={saveEvent} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">Title *</label>
            <input
              type="text"
              placeholder="Event Title"
              required
              value={eventForm.title}
              onChange={e => setEventForm({ ...eventForm, title: e.target.value })}
              className="w-full px-4 py-2.5 rounded-xl border border-gray-200 focus:border-teal-500 outline-none text-sm"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">Date *</label>
              <input
                type="date"
                required
                value={eventForm.date}
                onChange={e => setEventForm({ ...eventForm, date: e.target.value })}
                className="w-full px-4 py-2.5 rounded-xl border border-gray-200 focus:border-teal-500 outline-none text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">Time *</label>
              <input
                type="text"
                placeholder="e.g. 9:00 AM - 12:00 PM"
                required
                value={eventForm.time}
                onChange={e => setEventForm({ ...eventForm, time: e.target.value })}
                className="w-full px-4 py-2.5 rounded-xl border border-gray-200 focus:border-teal-500 outline-none text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">Location *</label>
            <input
              type="text"
              placeholder="e.g. East Trailhead, Tillery St"
              required
              value={eventForm.location}
              onChange={e => setEventForm({ ...eventForm, location: e.target.value })}
              className="w-full px-4 py-2.5 rounded-xl border border-gray-200 focus:border-teal-500 outline-none text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">Description</label>
            <textarea
              placeholder="Event details, what to bring, etc."
              value={eventForm.description}
              onChange={e => setEventForm({ ...eventForm, description: e.target.value })}
              rows={2}
              className="w-full px-4 py-2.5 rounded-xl border border-gray-200 focus:border-teal-500 outline-none text-sm resize-none"
            />
          </div>

          {/* Event Photos Section */}
          <div className="bg-gray-50/70 p-4 rounded-xl border border-gray-200/80 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-gray-800 flex items-center gap-1.5">
                  <ImageIcon size={16} className="text-teal-600" />
                  <span>Event Photos & Cover</span>
                </h3>
                <p className="text-xs text-gray-500">
                  JPEG, PNG, or WebP. Max 5 MB per image.
                </p>
              </div>

              <label className="flex items-center gap-1.5 px-3 py-1.5 bg-teal-50 text-teal-700 border border-teal-200 rounded-lg text-xs font-medium hover:bg-teal-100 cursor-pointer transition-colors">
                {imageUploadStatus === 'loading' ? (
                  <Loader size={14} className="animate-spin" />
                ) : (
                  <Upload size={14} />
                )}
                <span>Add Image</span>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                  onChange={handleImageSelect}
                  className="hidden"
                />
              </label>
            </div>

            {/* Status updates: loading, progress, empty, failure */}
            {imageUploadStatus === 'loading' && (
              <div className="space-y-1 bg-teal-50 p-2.5 rounded-lg border border-teal-100 text-xs text-teal-800">
                <div className="flex items-center justify-between">
                  <span>Uploading image...</span>
                  <span>{uploadProgress}%</span>
                </div>
                <div className="w-full bg-teal-200 h-1.5 rounded-full overflow-hidden">
                  <div
                    className="bg-teal-600 h-full transition-all duration-300"
                    style={{ width: `${uploadProgress}%` }}
                  />
                </div>
              </div>
            )}

            {imageUploadStatus === 'failure' && (
              <p role="alert" className="text-xs text-red-600 bg-red-50 p-2 rounded-lg">
                {imageUploadMessage}
              </p>
            )}

            {imageUploadStatus === 'success' && (
              <p className="text-xs text-emerald-600 bg-emerald-50 p-2 rounded-lg flex items-center gap-1">
                <Check size={14} /> {imageUploadMessage}
              </p>
            )}

            {/* List of Attached Images */}
            {images.length === 0 ? (
              <p className="text-xs text-gray-400 text-center py-2 italic">
                No images attached yet. Add a cover photo or gallery pictures!
              </p>
            ) : (
              <div className="space-y-3 pt-1">
                {images.map((img, idx) => (
                  <div
                    key={img.id || idx}
                    className="flex items-start gap-3 p-3 bg-white rounded-xl border border-gray-200 shadow-sm"
                  >
                    <div className="relative w-16 h-16 rounded-lg overflow-hidden flex-shrink-0 border border-gray-200">
                      <StorageImage
                        path={img.thumbnailPath || img.path}
                        alt="Event photo"
                        className="w-full h-full object-cover"
                      />
                      {img.isCover && (
                        <span className="absolute top-1 left-1 bg-amber-500 text-white p-0.5 rounded shadow">
                          <Star size={10} className="fill-white" />
                        </span>
                      )}
                    </div>

                    <div className="flex-1 space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-gray-700">
                          {img.isCover ? 'Cover Photo' : `Image ${idx + 1}`}
                        </span>
                        <div className="flex items-center gap-2">
                          {!img.isCover && (
                            <button
                              type="button"
                              onClick={() => handleSetCover(idx)}
                              className="text-[11px] text-teal-600 hover:text-teal-700 underline"
                            >
                              Make Cover
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleRemoveImage(idx)}
                            className="text-gray-400 hover:text-red-500 p-1"
                            title="Remove image"
                            aria-label={`Remove image ${idx + 1}`}
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </div>

                      {/* Caption Input */}
                      <input
                        type="text"
                        placeholder="Add a caption..."
                        value={img.caption || ''}
                        onChange={e => handleCaptionChange(idx, e.target.value)}
                        maxLength={300}
                        className="w-full px-2.5 py-1 text-xs border border-gray-200 rounded-lg focus:border-teal-500 outline-none"
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Map Location */}
          <div>
            <p className="text-xs text-gray-500 mb-1">Click the map to pin the event location</p>
            <MapView
              center={eventForm.lat ? [eventForm.lat, eventForm.lng] : [30.244, -97.712]}
              zoom={eventForm.lat ? 15 : 13}
              height="180px"
              pickMode={true}
              onPick={(latlng) => setEventForm({ ...eventForm, lat: latlng.lat, lng: latlng.lng })}
              pickedLocation={eventForm.lat ? { lat: eventForm.lat, lng: eventForm.lng } : null}
              overlayGroups={overlayGroups}
              visibleGroupIds={effectiveVisibleIds}
            />
            {eventForm.lat && (
              <p className="text-xs text-teal-600 mt-1 flex items-center gap-2">
                Pinned: {eventForm.lat.toFixed(5)}, {eventForm.lng.toFixed(5)}
                <button
                  type="button"
                  onClick={() => setEventForm({ ...eventForm, lat: null, lng: null })}
                  className="text-red-400 hover:text-red-600"
                >
                  Clear
                </button>
              </p>
            )}
          </div>

          {eventError && (
            <p role="alert" className="text-red-500 text-sm bg-red-50 px-4 py-2 rounded-lg">
              {eventError}
            </p>
          )}

          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={() => {
                setShowEventModal(false);
                setEventError('');
              }}
              className="flex-1 py-2.5 border border-gray-200 rounded-xl hover:bg-gray-50 text-sm font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="flex-1 bg-teal-500 text-white py-2.5 rounded-xl font-semibold hover:bg-teal-600 text-sm"
            >
              Save Event
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
