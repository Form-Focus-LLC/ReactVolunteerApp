import React, { useState, useEffect } from 'react';
import { ref, getDownloadURL } from 'firebase/storage';
import { storage } from '../../firebase';
import { Image as ImageIcon } from 'lucide-react';

const urlCache = new Map<string, string>();

interface StorageImageProps {
  path?: string;
  alt?: string;
  className?: string;
  onClick?: () => void;
  fallback?: React.ReactNode;
}

export default function StorageImage({
  path,
  alt = '',
  className = '',
  onClick,
  fallback,
}: StorageImageProps) {
  const [url, setUrl] = useState<string | null>(path && urlCache.has(path) ? urlCache.get(path)! : null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(!url && !!path);

  useEffect(() => {
    if (!path) {
      setUrl(null);
      setLoading(false);
      return;
    }

    if (urlCache.has(path)) {
      setUrl(urlCache.get(path)!);
      setLoading(false);
      return;
    }

    // In case path is already a data/http URL
    if (path.startsWith('http://') || path.startsWith('https://') || path.startsWith('data:') || path.startsWith('blob:')) {
      urlCache.set(path, path);
      setUrl(path);
      setLoading(false);
      return;
    }

    let active = true;
    setLoading(true);
    setError(false);

    getDownloadURL(ref(storage, path))
      .then((downloadUrl) => {
        if (active) {
          urlCache.set(path, downloadUrl);
          setUrl(downloadUrl);
          setLoading(false);
        }
      })
      .catch(() => {
        if (active) {
          setError(true);
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [path]);

  if (!path || error) {
    if (fallback) return <>{fallback}</>;
    return (
      <div className={`flex items-center justify-center bg-gray-100 text-gray-400 ${className}`} aria-label={alt || 'Image not available'}>
        <ImageIcon size={24} />
      </div>
    );
  }

  if (loading) {
    return (
      <div className={`animate-pulse bg-gray-200 ${className}`} role="status" aria-label="Loading image..." />
    );
  }

  return (
    <img
      src={url || ''}
      alt={alt}
      className={className}
      onClick={onClick}
      loading="lazy"
    />
  );
}
