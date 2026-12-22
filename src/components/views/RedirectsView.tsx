'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Plus, Trash2, AlertCircle, Code2, X } from 'lucide-react';
import { apiRequest } from '@/lib/api';
import type { RedirectRule, UserRecord } from '@/types/cms';

export function RedirectsView({
  user,
  initialRedirects,
}: {
  user: UserRecord;
  initialRedirects: RedirectRule[];
}) {
  const router = useRouter();
  const [redirects, setRedirects] = useState<RedirectRule[]>(initialRedirects);
  const [sourcePath, setSourcePath] = useState('');
  const [targetPath, setTargetPath] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [vercelPreview, setVercelPreview] = useState('');

  const canEdit = user.role === 'Admin' || user.role === 'Editor';

  useEffect(() => {
    setRedirects(initialRedirects);
  }, [initialRedirects]);

  async function handleAdd(e: FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const res = await apiRequest<{ redirect: RedirectRule }>('/api/redirects', {
        method: 'POST',
        body: JSON.stringify({ source_path: sourcePath, target_path: targetPath }),
      });
      setRedirects((prev) => [res.redirect, ...prev]);
      setSourcePath('');
      setTargetPath('');
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create redirect.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(id: string) {
    setError('');
    try {
      await apiRequest(`/api/redirects/${id}`, { method: 'DELETE' });
      setRedirects((prev) => prev.filter((r) => r.id !== id));
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete redirect.');
    }
  }

  async function openVercelPreview() {
    const res = await apiRequest<{ generated_for: string; redirects: unknown[] }>(
      '/api/redirects/vercel-preview'
    );
    setVercelPreview(JSON.stringify(res, null, 2));
    setPreviewOpen(true);
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-[#181311]">Redirects (301 Permanent)</h1>
          <p className="text-xs text-[#5c534c] mt-0.5">
            Automatically created when a published slug changes or a post is deleted. Fed into{' '}
            <code className="font-mono">gen-vercel.js</code> on the next rebuild; never hand-edit{' '}
            <code className="font-mono">vercel.json</code>.
          </p>
        </div>

        <button
          type="button"
          onClick={openVercelPreview}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-white border border-[#dad5d0] hover:bg-[#faf8f6] rounded-lg whitespace-nowrap"
        >
          <Code2 className="w-4 h-4 text-[#8a5a22]" />
          Preview gen-vercel.js feed
        </button>
      </div>

      {canEdit && (
        <form onSubmit={handleAdd} className="bg-white rounded-xl border border-[#e2dfdc] p-5 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#3b332d] mb-1">Old address</label>
              <input
                type="text"
                required
                value={sourcePath}
                onChange={(e) => setSourcePath(e.target.value)}
                placeholder="/blog/old-article-slug"
                className="w-full px-3 py-2 text-sm font-mono border border-[#d6d0ca] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#8a5a22]/30 focus:border-[#8a5a22]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#3b332d] mb-1">
                Send visitors to
              </label>
              <input
                type="text"
                required
                value={targetPath}
                onChange={(e) => setTargetPath(e.target.value)}
                placeholder="/blog/new-article-slug"
                className="w-full px-3 py-2 text-sm font-mono border border-[#d6d0ca] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#8a5a22]/30 focus:border-[#8a5a22]"
              />
            </div>
          </div>

          {error && (
            <div className="flex items-start gap-2 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex items-center justify-between gap-3">
            <span className="text-xs text-[#6d625a]">
              Duplicates, self-loops, multi-hop chains, and external URLs are blocked automatically.
            </span>
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#8a5a22] hover:bg-[#73491a] text-white rounded-lg whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              Add 301 redirect
            </button>
          </div>
        </form>
      )}

      <div className="bg-white rounded-xl border border-[#e2dfdc] overflow-hidden">
        {redirects.length === 0 ? (
          <div className="p-8 text-sm text-[#6d625a]">No redirect rules configured yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#faf8f6] border-b border-[#e5e0db] text-xs font-semibold text-[#5c534c]">
                  <th className="py-3 px-4">Old address</th>
                  <th className="py-3 px-4">Send visitors to</th>
                  <th className="py-3 px-4">Code</th>
                  <th className="py-3 px-4">Origin</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#efece8] text-sm">
                {redirects.map((r) => (
                  <tr key={r.id} className="hover:bg-[#faf8f6]">
                    <td className="py-3 px-4 font-mono text-xs text-[#181311]">{r.source_path}</td>
                    <td className="py-3 px-4 font-mono text-xs text-[#8a5a22]">{r.target_path}</td>
                    <td className="py-3 px-4 font-mono text-xs tabular-nums">{r.status_code}</td>
                    <td className="py-3 px-4 text-xs text-[#5c534c]">
                      {r.reason === 'slug_change'
                        ? 'Auto (slug change)'
                        : r.reason === 'post_deleted'
                        ? 'Auto (post deleted)'
                        : 'Manual'}{' '}
                      · {r.created_by}
                    </td>
                    <td className="py-3 px-4 text-right">
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => handleDelete(r.id)}
                          className="p-1.5 text-[#6d625a] hover:text-red-700 rounded hover:bg-red-50"
                          title="Delete redirect"
                          aria-label={`Delete redirect ${r.source_path}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {previewOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-[#e2dfdc] w-full max-w-2xl overflow-hidden shadow-xl">
            <div className="px-5 py-3.5 bg-[#181311] text-white flex items-center justify-between">
              <h2 className="text-sm font-semibold">Output for build/gen-vercel.js</h2>
              <button
                type="button"
                onClick={() => setPreviewOpen(false)}
                className="p-1 rounded hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <pre className="p-5 text-xs font-mono bg-[#fbfaf9] max-h-[65vh] overflow-auto">
              {vercelPreview}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}
