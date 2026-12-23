'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Plus, Search, Upload, ExternalLink, X, AlertCircle, CheckCircle2 } from 'lucide-react';
import { apiRequest } from '@/lib/api';
import type { PostRecord, UserRecord } from '@/types/cms';

export function BlogPostsView({
  user,
  initialPosts,
  initialSearch = '',
  initialTab = 'all',
}: {
  user: UserRecord;
  initialPosts: PostRecord[];
  initialSearch?: string;
  initialTab?: 'all' | 'not_live' | 'edited';
}) {
  const router = useRouter();
  const [posts, setPosts] = useState<PostRecord[]>(initialPosts);
  const [tab, setTab] = useState<'all' | 'not_live' | 'edited'>(initialTab);
  const [query, setQuery] = useState(initialSearch);
  const [sourceFilter, setSourceFilter] = useState<'all' | 'auto' | 'manual'>('all');
  const [categoryFilter, setCategoryFilter] = useState('all');

  const [migrateOpen, setMigrateOpen] = useState(false);
  const [migrateJson, setMigrateJson] = useState('');
  const [migrateStatus, setMigrateStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [migrating, setMigrating] = useState(false);

  useEffect(() => {
    setPosts(initialPosts);
  }, [initialPosts]);

  useEffect(() => {
    setQuery(initialSearch);
  }, [initialSearch]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const p of posts) {
      for (const c of p.categories) set.add(c);
    }
    return Array.from(set).sort();
  }, [posts]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return posts.filter((p) => {
      if (tab === 'not_live' && p.status === 'published') return false;
      if (tab === 'edited' && !p.has_unpublished_changes) return false;
      if (sourceFilter !== 'all' && p.source !== sourceFilter) return false;
      if (categoryFilter !== 'all' && !p.categories.includes(categoryFilter)) return false;
      if (!q) return true;
      return (
        p.h1_title.toLowerCase().includes(q) ||
        p.slug.toLowerCase().includes(q) ||
        p.excerpt.toLowerCase().includes(q) ||
        p.primary_keyword.toLowerCase().includes(q)
      );
    });
  }, [posts, tab, query, sourceFilter, categoryFilter]);

  // Show 25 rows at a time; a new filter starts again from page 1
  const PER_PAGE = 25;
  const [page, setPage] = useState(1);
  useEffect(() => {
    setPage(1);
  }, [tab, query, sourceFilter, categoryFilter]);
  const totalPages = Math.max(1, Math.ceil(filtered.length / PER_PAGE));
  const currentPage = Math.min(page, totalPages);
  const visible = filtered.slice((currentPage - 1) * PER_PAGE, currentPage * PER_PAGE);

  async function handleMigrate(e: FormEvent) {
    e.preventDefault();
    setMigrating(true);
    setMigrateStatus(null);
    try {
      const parsed = JSON.parse(migrateJson);
      const list = Array.isArray(parsed) ? parsed : parsed.posts;
      const res = await apiRequest<{ imported: number; updated: number }>(
        '/api/posts/migrate-export',
        {
          method: 'POST',
          body: JSON.stringify({ posts: list }),
        }
      );
      setMigrateStatus({
        ok: true,
        text: `Migration complete: ${res.imported} imported, ${res.updated} updated (legacy HTML preserved).`,
      });
      const refreshed = await apiRequest<{ posts: PostRecord[] }>('/api/posts');
      setPosts(refreshed.posts);
      router.refresh();
    } catch (err) {
      setMigrateStatus({
        ok: false,
        text: err instanceof Error ? err.message : 'Invalid posts-export.json payload.',
      });
    } finally {
      setMigrating(false);
    }
  }

  function renderStatusBadge(status: PostRecord['status']) {
    if (status === 'published') {
      return (
        <span className="inline-flex items-center px-2 py-0.5 text-xs font-medium rounded bg-emerald-50 text-emerald-800 border border-emerald-200 whitespace-nowrap">
          Published
        </span>
      );
    }
    if (status === 'awaiting_approval') {
      return (
        <span className="inline-flex items-center px-2 py-0.5 text-xs font-medium rounded bg-amber-50 text-amber-900 border border-amber-200 whitespace-nowrap">
          Awaiting approval
        </span>
      );
    }
    if (status === 'scheduled') {
      return (
        <span className="inline-flex items-center px-2 py-0.5 text-xs font-medium rounded bg-sky-50 text-sky-900 border border-sky-200 whitespace-nowrap">
          Scheduled
        </span>
      );
    }
    return (
      <span className="inline-flex items-center px-2 py-0.5 text-xs font-medium rounded bg-[#f1f1f1] text-[#433b35] border border-[#d6d0ca] whitespace-nowrap">
        Draft
      </span>
    );
  }

  const notLiveCount = posts.filter((p) => p.status !== 'published').length;
  const editedCount = posts.filter((p) => p.has_unpublished_changes).length;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-[#181311]">Blog posts</h1>
          <div className="flex flex-wrap items-center gap-3 text-xs text-[#5c534c] mt-0.5">
            <span>Single source of truth for tranzesta.com/blog</span>
            <span>·</span>
            <a
              href="/sitemap.xml"
              target="_blank"
              rel="noopener noreferrer"
              className="text-[#8a5a22] hover:underline inline-flex items-center gap-1"
            >
              sitemap.xml <ExternalLink className="w-3 h-3" />
            </a>
            <span>·</span>
            <a
              href="/feed.xml"
              target="_blank"
              rel="noopener noreferrer"
              className="text-[#8a5a22] hover:underline inline-flex items-center gap-1"
            >
              RSS feed.xml <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          {(user.role === 'Admin' || user.role === 'Editor') && (
            <button
              type="button"
              onClick={() => {
                setMigrateStatus(null);
                setMigrateOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white border border-[#dad5d0] hover:bg-[#faf8f6] text-[#181311] rounded-lg whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5 text-[#8a5a22]" />
              Import posts-export.json
            </button>
          )}
          <Link
            href="/posts/new"
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#8a5a22] hover:bg-[#73491a] text-white rounded-lg whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Add post
          </Link>
        </div>
      </div>

      {/* Tabs + Filters */}
      <div className="bg-white rounded-xl border border-[#e2dfdc] p-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-[#f1f1f1] rounded-lg w-fit">
          {(
            [
              ['all', `All (${posts.length})`],
              ['not_live', `Not on the site yet (${notLiveCount})`],
              ['edited', `Edited here (${editedCount})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                tab === key ? 'bg-white text-[#181311] shadow-xs' : 'text-[#5c534c] hover:text-[#181311]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 sm:w-60">
            <Search className="w-4 h-4 text-[#7c726a] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter title, slug, keyword..."
              className="w-full pl-9 pr-3 py-1.5 text-xs border border-[#d6d0ca] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#8a5a22]/30"
            />
          </div>

          <select
            aria-label="Filter by category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="px-2.5 py-1.5 text-xs border border-[#d6d0ca] rounded-lg bg-white"
          >
            <option value="all">All categories</option>
            {categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by source"
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value as 'all' | 'auto' | 'manual')}
            className="px-2.5 py-1.5 text-xs border border-[#d6d0ca] rounded-lg bg-white"
          >
            <option value="all">All sources</option>
            <option value="manual">Manual</option>
            <option value="auto">Auto</option>
          </select>
        </div>
      </div>

      {/* Table */}
      <div className="bg-white rounded-xl border border-[#e2dfdc] overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-8 text-sm text-[#6d625a]">No blog posts match your filter.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#faf8f6] border-b border-[#e5e0db] text-xs font-semibold text-[#5c534c]">
                  <th className="py-3 px-4">Title and excerpt</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Publish date and category</th>
                  <th className="py-3 px-4">Last edited</th>
                  <th className="py-3 px-4 text-right">Source</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#efece8] text-sm">
                {visible.map((post) => (
                  <tr
                    key={post.id}
                    onClick={() => router.push(`/posts/${post.id}`)}
                    className="hover:bg-[#faf8f6] cursor-pointer transition-colors"
                  >
                    <td className="py-3.5 px-4 max-w-md">
                      <div className="font-medium text-[#181311] line-clamp-1">{post.h1_title}</div>
                      <div className="text-xs text-[#6d625a] line-clamp-1 mt-0.5">
                        {post.excerpt || post.meta_description || `/blog/${post.slug}`}
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="flex flex-col items-start gap-1">
                        {renderStatusBadge(post.status)}
                        {post.has_unpublished_changes && post.status === 'published' && (
                          <span className="text-[11px] text-[#8a5a22]">Unpublished edit</span>
                        )}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-xs text-[#433b35]">
                      <div className="tabular-nums">
                        {post.published_at
                          ? new Date(post.published_at).toLocaleDateString('en-GB', { timeZone: 'Europe/London' })
                          : post.scheduled_at
                          ? `Sched: ${new Date(post.scheduled_at).toLocaleDateString('en-GB', { timeZone: 'Europe/London' })}`
                          : 'Unpublished'}
                      </div>
                      <div className="text-[#6d625a] mt-0.5">
                        {post.categories.join(', ') || 'Uncategorized'}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-xs text-[#5c534c] tabular-nums whitespace-nowrap">
                      {new Date(post.updated_at).toLocaleString('en-GB', {
                          timeZone: 'Asia/Karachi',
                          dateStyle: 'medium',
                          timeStyle: 'short',
                    })}
                    </td>
                    <td className="py-3.5 px-4 text-right text-xs font-medium text-[#433b35]">
                      {post.source === 'auto' ? 'Auto' : 'Manual'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <nav aria-label="Pagination" className="flex items-center justify-between px-4 py-3 text-xs border-t border-[#e1e1e1]">
              <span>
                {(currentPage - 1) * PER_PAGE + 1}–{Math.min(currentPage * PER_PAGE, filtered.length)} of {filtered.length}
              </span>
              <div className="flex items-center gap-2">
                <button type="button" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}
                  className="px-3 py-1.5 rounded-lg border border-[#d6d0ca] bg-white disabled:opacity-40">Previous</button>
                <span>Page {currentPage} of {totalPages}</span>
                <button type="button" disabled={currentPage === totalPages} onClick={() => setPage(currentPage + 1)}
                  className="px-3 py-1.5 rounded-lg border border-[#d6d0ca] bg-white disabled:opacity-40">Next</button>
              </div>
            </nav>
          </div>
        )}
      </div>

      {/* Legacy posts-export.json Migration Modal */}
      {migrateOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-[#e2dfdc] w-full max-w-2xl overflow-hidden shadow-xl">
            <div className="px-5 py-3.5 bg-[#181311] text-white flex items-center justify-between">
              <h2 className="text-sm font-semibold">
                Import build/posts-export.json (Repeatable Migration)
              </h2>
              <button
                type="button"
                onClick={() => setMigrateOpen(false)}
                className="p-1 rounded hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleMigrate} className="p-5 space-y-4">
              <p className="text-xs text-[#5c534c] leading-relaxed">
                Paste JSON array or upload your <code className="font-mono">posts-export.json</code>{' '}
                file. Existing posts match by <code className="font-mono">id</code> or{' '}
                <code className="font-mono">slug</code> and keep{' '}
                <code className="font-mono">preserve_raw_html: true</code> so custom HTML is never
                stripped.
              </p>

              <input
                type="file"
                accept=".json,application/json"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (f) setMigrateJson(await f.text());
                }}
                className="text-xs file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border file:border-[#d6d0ca] file:bg-[#f6f4f2]"
              />

              <textarea
                rows={8}
                required
                value={migrateJson}
                onChange={(e) => setMigrateJson(e.target.value)}
                placeholder='[{"id": 101, "slug": "example", "title": "Example Post", "content": "<p>...</p>", "cats": ["US Tax"], "metadesc": "..."}]'
                className="w-full p-3 text-xs font-mono border border-[#d6d0ca] rounded-lg"
              />

              {migrateStatus && (
                <div
                  className={`flex items-center gap-2 text-xs p-2.5 rounded-lg ${
                    migrateStatus.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-700'
                  }`}
                >
                  {migrateStatus.ok ? (
                    <CheckCircle2 className="w-4 h-4" />
                  ) : (
                    <AlertCircle className="w-4 h-4" />
                  )}
                  <span>{migrateStatus.text}</span>
                </div>
              )}

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setMigrateOpen(false)}
                  className="px-3 py-1.5 text-xs font-medium border border-[#dad5d0] rounded-lg"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={migrating}
                  className="px-4 py-1.5 text-xs font-medium bg-[#8a5a22] hover:bg-[#73491a] text-white rounded-lg"
                >
                  {migrating ? 'Importing...' : 'Run Idempotent Import'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
