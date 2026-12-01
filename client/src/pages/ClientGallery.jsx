import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { apiRequest } from '../api';

export function ClientGallery() {
  const { token } = useParams();
  const [media, setMedia] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    apiRequest(`/media/access/${encodeURIComponent(token)}`)
      .then((response) => { if (active) setMedia(response.media); })
      .catch((err) => { if (active) setError(err.message); });
    return () => { active = false; };
  }, [token]);

  return <section className="max-w-5xl mx-auto px-4 py-16">
    <h1 className="font-serif text-3xl font-bold text-center">Your Private Gallery</h1>
    {error && <p className="mt-6 text-center text-red-700">{error}</p>}
    {!media && !error && <p className="mt-6 text-center text-charcoal-500">Loading secure gallery…</p>}
    {media && <div className="mt-8 rounded-2xl border border-gold-200 bg-white p-4 sm:p-8">
      <p className="font-semibold">{media.title}</p>
      <p className="text-sm text-charcoal-500">{media.category}</p>
      {media.media_type === 'video'
        ? <video className="mt-4 max-h-[70vh] w-full bg-black" src={media.url} controls playsInline />
        : <img className="mt-4 max-h-[70vh] w-full object-contain" src={media.url} alt={media.title} />}
      <p className="mt-3 text-xs text-charcoal-500">This secure media link expires shortly. Reload this page to request a fresh link.</p>
    </div>}
  </section>;
}
