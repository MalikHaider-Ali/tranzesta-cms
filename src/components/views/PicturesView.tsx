'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import {
  Upload,
  Search,
  Trash2,
  AlertCircle,
  CheckCircle2,
  Image as ImageIcon,
  Edit3,
  X,
} from 'lucide-react';
import { apiRequest } from '@/lib/api';
import type { PictureAsset, UserRecord } from '@/types/cms';

export function PicturesView({
  user,
  initialPictures,
}: {
  user: UserRecord;
  initialPictures: PictureAsset[];
}) {
  const router = useRouter();
  const [pictures, setPictures] = useState<PictureAsset[]>(initialPictures);
  const [query, setQuery] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [altText, setAltText] = useState('');
  const [caption, setCaption] = useState('');
  const [uploading, setUploading] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'warn' | 'err'; text: string } | null>(
    null
  );

  const [editing, setEditing] = useState<PictureAsset | null>(null);
  const [editAlt, setEditAlt] = useState('');
  const [editCaption, setEditCaption] = useState('');

  useEffect(() => {
    setPictures(initialPictures);
  }, [initialPictures]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return pictures;
    return pictures.filter(
      (p) =>
        p.filename.toLowerCase().includes(q) ||
        p.alt_text.toLowerCase().includes(q) ||
        p.caption.toLowerCase().includes(q)
    );
  }, [pictures, query]);

  async function handleUpload(e: FormEvent) {
    e.preventDefault();
    if (!file) return;
    setUploading(true);
    setFeedback(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('alt_text', altText);
      fd.append('caption', caption);
      const res = await apiRequest<{ picture: PictureAsset; widthWarning: string | null }>(
        '/api/pictures/upload',
        { method: 'POST', body: fd }
      );
      setPictures((prev) => [res.picture, ...prev]);
      setFile(null);
      setAltText('');
      setCaption('');
      setFeedback(
        res.widthWarning
          ? {
              type: 'warn',
              text: `Converted to WebP (${Math.round(res.picture.size_bytes / 1024)}KB). Note: ${
                res.widthWarning
              }`,
            }
          : {
              type: 'ok',
              text: `Uploaded ${res.picture.filename} (${res.picture.width}x${
                res.picture.height
              } WebP, ${Math.round(res.picture.size_bytes / 1024)}KB).`,
            }
      );
      router.refresh();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Upload failed.' });
    } finally {
      setUploading(false);
    }
  }

  async function handleSaveMeta(e: FormEvent) {
    e.preventDefault();
    if (!editing) return;
    try {
      const res = await apiRequest<{ picture: PictureAsset }>(`/api/pictures/${editing.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ alt_text: editAlt, caption: editCaption }),
      });
      setPictures((prev) =>
        prev.map((p) =>
          p.id === editing.id ? { ...res.picture, used_in_posts: p.used_in_posts } : p
        )
      );
      setEditing(null);
      router.refresh();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Update failed.' });
    }
  }

  async function handleSafeDelete(pic: PictureAsset) {
    setFeedback(null);
    try {
      await apiRequest(`/api/pictures/${pic.id}`, { method: 'DELETE' });
      setPictures((prev) => prev.filter((p) => p.id !== pic.id));
      setFeedback({ type: 'ok', text: `Safely deleted unused picture "${pic.filename}".` });
      router.refresh();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Safe delete blocked.',
      });
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-[#181311]">Pictures</h1>
          <p className="text-xs text-[#5c534c] mt-0.5">
            Automatically converted to WebP (&le; 200KB) via Sharp and stored in Supabase Storage. Featured blog images require &ge; 1200px width and descriptive alt text.
          </p>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-[#7c726a] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search filename or alt text..."
            className="w-full pl-9 pr-3 py-1.5 text-sm bg-white border border-[#d6d0ca] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#8a5a22]/30"
          />
        </div>
      </div>

      {/* Upload Form */}
      <form onSubmit={handleUpload} className="bg-white rounded-xl border border-[#e2dfdc] p-5 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-[#3b332d] mb-1">
              Image file (JPEG, PNG, WebP)
            </label>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              required
              onChange={(e) => setFile(e.target.files?.[0] || null)}
              className="w-full text-xs text-[#3b332d] file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border file:border-[#d6d0ca] file:bg-[#f6f4f2] file:text-xs file:font-medium hover:file:bg-[#ebe6e1]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#3b332d] mb-1">
              Alt text (required)
            </label>
            <input
              type="text"
              required
              value={altText}
              onChange={(e) => setAltText(e.target.value)}
              placeholder="Descriptive accessibility & SEO alt text"
              className="w-full px-3 py-1.5 text-sm border border-[#d6d0ca] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#8a5a22]/30"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#3b332d] mb-1">
              Caption (optional, distinct from alt)
            </label>
            <input
              type="text"
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              placeholder="Editorial context shown beneath image"
              className="w-full px-3 py-1.5 text-sm border border-[#d6d0ca] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#8a5a22]/30"
            />
          </div>
        </div>

        <div className="flex items-center justify-between gap-3">
          {feedback ? (
            <div
              className={`flex items-center gap-2 text-xs px-3 py-1.5 rounded-lg ${
                feedback.type === 'ok'
                  ? 'bg-emerald-50 text-emerald-800'
                  : feedback.type === 'warn'
                  ? 'bg-amber-50 text-amber-900'
                  : 'bg-red-50 text-red-700'
              }`}
            >
              {feedback.type === 'ok' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" />
              )}
              <span>{feedback.text}</span>
            </div>
          ) : (
            <span className="text-xs text-[#6d625a]">Max upload 10MB; auto-optimized to WebP.</span>
          )}

          <button
            type="submit"
            disabled={uploading || !file}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#8a5a22] hover:bg-[#73491a] text-white rounded-lg disabled:opacity-60 whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" />
            {uploading ? 'Optimizing WebP...' : 'Upload & Optimize'}
          </button>
        </div>
      </form>

      {/* Grid */}
      {filtered.length === 0 ? (
        <div className="p-8 bg-white rounded-xl border border-[#e2dfdc] text-sm text-[#6d625a]">
          No pictures uploaded yet or matching your search.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filtered.map((pic) => {
            const usage = pic.used_in_posts || [];
            return (
              <div
                key={pic.id}
                className="bg-white rounded-xl border border-[#e2dfdc] overflow-hidden flex flex-col"
              >
                <div className="aspect-video bg-[#f5f2ef] relative overflow-hidden">
                  <img
                    src={pic.url}
                    alt={pic.alt_text}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="p-4 flex-1 flex flex-col justify-between space-y-3">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-mono font-medium text-[#181311] truncate">
                        {pic.filename}
                      </span>
                      <span className="text-[11px] font-mono tabular-nums text-[#6d625a] shrink-0">
                        {pic.width}×{pic.height} · {Math.round(pic.size_bytes / 1024)}KB
                      </span>
                    </div>
                    <p className="text-xs text-[#3b332d] mt-1.5 line-clamp-2">{pic.alt_text}</p>
                    {pic.caption && (
                      <p className="text-[11px] text-[#6d625a] mt-1 italic line-clamp-1">
                        {pic.caption}
                      </p>
                    )}
                  </div>

                  <div className="pt-2.5 border-t border-[#efece8] flex items-center justify-between gap-2">
                    <span className="text-xs text-[#5c534c] tabular-nums">
                      {usage.length === 0 ? (
                        'Unused'
                      ) : (
                        <span title={usage.map((u) => u.h1_title).join(', ')}>
                          Used in {usage.length} post{usage.length > 1 ? 's' : ''}
                        </span>
                      )}
                    </span>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setEditing(pic);
                          setEditAlt(pic.alt_text);
                          setEditCaption(pic.caption);
                        }}
                        className="p-1.5 text-[#433b35] hover:bg-[#f1f1f1] rounded"
                        title="Edit alt text and caption"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>

                      {(user.role === 'Admin' || user.role === 'Editor') && (
                        <button
                          type="button"
                          onClick={() => handleSafeDelete(pic)}
                          className={`p-1.5 rounded ${
                            usage.length > 0
                              ? 'text-[#a89f97] hover:bg-[#f1f1f1]'
                              : 'text-[#6d625a] hover:text-red-700 hover:bg-red-50'
                          }`}
                          title={
                            usage.length > 0
                              ? `Safe delete blocked: used in ${usage.map((u) => u.h1_title).join(', ')}`
                              : 'Delete unused picture'
                          }
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {editing && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveMeta}
            className="bg-white rounded-xl border border-[#e2dfdc] w-full max-w-md overflow-hidden shadow-xl"
          >
            <div className="px-5 py-3.5 bg-[#181311] text-white flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <ImageIcon className="w-4 h-4 text-[#c7bdb6]" />
                Edit Picture Metadata
              </div>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="p-1 rounded hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#3b332d] mb-1">
                  Alt text (required)
                </label>
                <input
                  required
                  value={editAlt}
                  onChange={(e) => setEditAlt(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#d6d0ca] rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#3b332d] mb-1">Caption</label>
                <input
                  value={editCaption}
                  onChange={(e) => setEditCaption(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#d6d0ca] rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  className="px-3 py-1.5 text-xs font-medium border border-[#dad5d0] rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-3.5 py-1.5 text-xs font-medium bg-[#8a5a22] hover:bg-[#73491a] text-white rounded-lg"
                >
                  Save changes
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
