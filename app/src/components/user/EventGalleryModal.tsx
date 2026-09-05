import { useState } from 'react';
import { X, ChevronLeft, ChevronRight, Image as ImageIcon } from 'lucide-react';
import StorageImage from '../shared/StorageImage';
import type { EventImage } from '@watershed/shared';

interface EventGalleryModalProps {
  images: EventImage[];
  eventTitle: string;
  onClose: () => void;
  initialIndex?: number;
}

export default function EventGalleryModal({
  images,
  eventTitle,
  onClose,
  initialIndex = 0,
}: EventGalleryModalProps) {
  const [currentIndex, setCurrentIndex] = useState(initialIndex);

  if (!images || images.length === 0) return null;

  const current = images[currentIndex] || images[0];

  const handlePrev = () => {
    setCurrentIndex((prev) => (prev > 0 ? prev - 1 : images.length - 1));
  };

  const handleNext = () => {
    setCurrentIndex((prev) => (prev < images.length - 1 ? prev + 1 : 0));
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Photo gallery for ${eventTitle}`}
      className="fixed inset-0 bg-black/80 z-[2500] flex flex-col items-center justify-center p-4"
    >
      <div className="w-full max-w-4xl bg-slate-900 text-white rounded-2xl overflow-hidden shadow-2xl flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b border-slate-800">
          <div>
            <h3 className="font-bold text-lg text-white">{eventTitle}</h3>
            <p className="text-sm text-gray-400">
              Photo {currentIndex + 1} of {images.length}
            </p>
          </div>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-white p-2 rounded-lg hover:bg-slate-800"
            aria-label="Close gallery"
          >
            <X size={24} />
          </button>
        </div>

        {/* Main Image Area */}
        <div className="relative flex-1 flex items-center justify-center bg-black/40 min-h-[300px] max-h-[60vh] overflow-hidden p-4">
          <StorageImage
            path={current.path}
            alt={current.caption || `${eventTitle} photo ${currentIndex + 1}`}
            className="max-h-full max-w-full object-contain rounded-lg"
            fallback={
              <div className="text-gray-400 flex flex-col items-center">
                <ImageIcon size={48} />
                <p className="text-sm mt-2">Image unavailable</p>
              </div>
            }
          />

          {images.length > 1 && (
            <>
              <button
                onClick={handlePrev}
                className="absolute left-4 top-1/2 -translate-y-1/2 bg-black/60 hover:bg-black/90 text-white p-2.5 rounded-full transition-all focus:ring-2 focus:ring-teal-400"
                aria-label="Previous photo"
              >
                <ChevronLeft size={24} />
              </button>
              <button
                onClick={handleNext}
                className="absolute right-4 top-1/2 -translate-y-1/2 bg-black/60 hover:bg-black/90 text-white p-2.5 rounded-full transition-all focus:ring-2 focus:ring-teal-400"
                aria-label="Next photo"
              >
                <ChevronRight size={24} />
              </button>
            </>
          )}
        </div>

        {/* Caption */}
        {current.caption && (
          <div className="p-4 bg-slate-800/80 border-t border-slate-700/60">
            <p className="text-sm text-gray-200">{current.caption}</p>
          </div>
        )}

        {/* Thumbnails strip */}
        {images.length > 1 && (
          <div className="flex gap-2 p-3 bg-slate-950 overflow-x-auto border-t border-slate-800">
            {images.map((img, idx) => (
              <button
                key={img.id || idx}
                onClick={() => setCurrentIndex(idx)}
                className={`flex-shrink-0 w-16 h-16 rounded-lg overflow-hidden border-2 transition-all ${
                  idx === currentIndex ? 'border-teal-400 ring-2 ring-teal-400/40' : 'border-transparent opacity-60 hover:opacity-100'
                }`}
                aria-label={`View photo ${idx + 1}`}
                aria-current={idx === currentIndex ? 'true' : undefined}
              >
                <StorageImage
                  path={img.thumbnailPath || img.path}
                  alt={`Thumbnail ${idx + 1}`}
                  className="w-full h-full object-cover"
                />
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
