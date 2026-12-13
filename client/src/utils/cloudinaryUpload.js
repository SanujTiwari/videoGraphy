import { apiRequest } from '../api';

export const MAX_VIDEO_BYTES = 100 * 1024 * 1024;
export const MAX_IMAGE_BYTES = 15 * 1024 * 1024;

export async function uploadToCloudinarySigned({
  file,
  category = 'Wedding',
  mediaType = 'image',
  folderPrefix = 'anmol_videography',
  onProgress,
}) {
  if (!file) throw new Error('No file selected.');
  const maxBytes = mediaType === 'video' ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES;
  if (file.size > maxBytes) {
    throw new Error(
      mediaType === 'video'
        ? 'Video must be no larger than 100 MB.'
        : 'Image must be no larger than 15 MB.'
    );
  }

  const sig = await apiRequest('/gallery/admin/upload-signature', {
    method: 'POST',
    body: JSON.stringify({
      category,
      media_type: mediaType,
      mime_type: file.type,
      file_size: file.size,
      folder_prefix: folderPrefix,
    }),
  });

  const formData = new FormData();
  formData.append('file', file);
  formData.append('api_key', sig.api_key);
  formData.append('timestamp', String(sig.timestamp));
  formData.append('signature', sig.signature);
  formData.append('folder', sig.folder);
  if (sig.tags) formData.append('tags', sig.tags);

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', sig.upload_url, true);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && typeof onProgress === 'function') {
        const pct = Math.min(100, Math.round((event.loaded / event.total) * 100));
        onProgress(pct);
      }
    };

    xhr.onload = () => {
      try {
        const data = JSON.parse(xhr.responseText || '{}');
        if (xhr.status >= 200 && xhr.status < 300 && data.secure_url) {
          resolve({
            image_url: data.secure_url,
            public_id: data.public_id,
            bytes: data.bytes || file.size,
            format: data.format,
            media_type: data.resource_type || mediaType,
          });
        } else {
          reject(new Error(data?.error?.message || 'Cloudinary upload failed.'));
        }
      } catch {
        reject(new Error('Invalid response from Cloudinary upload.'));
      }
    };

    xhr.onerror = () => reject(new Error('Network error during Cloudinary upload.'));
    xhr.onabort = () => reject(new Error('Upload cancelled.'));
    xhr.send(formData);
  });
}
