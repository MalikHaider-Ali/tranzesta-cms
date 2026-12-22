'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Rocket,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Plus,
  Inbox,
  Image as ImageIcon,
  ArrowLeftRight,
  Code2,
  X,
  Copy,
  Check,
  ExternalLink,
} from 'lucide-react';
import { apiRequest } from '@/lib/api';
import type {
  AuditLogEntry,
  ContactEnquiry,
  PostRecord,
  PublishRun,
  UserRecord,
} from '@/types/cms';

export interface DashboardData {
  counts: {
    newEnquiries: number;
    postsToApprove: number;
    unpublishedChanges: number;
    totalPosts: number;
    publishedPosts: number;
    redirectsCount: number;
    picturesCount: number;
  };
  latestEnquiries: ContactEnquiry[];
  approvalQueue: PostRecord[];
  recentActivity: AuditLogEntry[];
  lastPublish: PublishRun | null;
  publishHistory: PublishRun[];
}

export function HomeView({ user, initialData }: { user: UserRecord; initialData: DashboardData }) {
  const router = useRouter();
  const [data, setData] = useState<DashboardData>(initialData);
  const [publishing, setPublishing] = useState(false);
  const [publishMessage, setPublishMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );
  const [docsOpen, setDocsOpen] = useState(false);
  const [docsTab, setDocsTab] = useState<'schemaSql' | 'rlsSql' | 'buildDiffs' | 'architecture'>(
    'buildDiffs'
  );
  const [docsContent, setDocsContent] = useState<Record<string, string> | null>(null);
  const [copiedDoc, setCopiedDoc] = useState(false);

  const hour = Number(new Date().toLocaleString('en-GB', { timeZone: 'Europe/London', hour: '2-digit', hourCycle: 'h23' }));
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const firstName = user.name.split(' ')[0] || user.name;
  const formattedDate = new Date().toLocaleDateString('en-GB', { timeZone: 'Europe/London',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  const canPublishSite = user.role === 'Admin' || user.role === 'Editor';

  async function refreshDashboard() {
    const fresh = await apiRequest<DashboardData>('/api/dashboard');
    setData(fresh);
    router.refresh();
  }

  async function handlePublishSite() {
    setPublishing(true);
    setPublishMessage(null);
    try {
      const res = await apiRequest<{ publishRun: PublishRun }>('/api/publish', {
        method: 'POST',
      });
      setPublishMessage({
        type: 'ok',
        text: res.publishRun.notes,
      });
      await refreshDashboard();
    } catch (err) {
      setPublishMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Website publish failed.',
      });
    } finally {
      setPublishing(false);
    }
  }

  async function openDocsModal() {
    setDocsOpen(true);
    if (!docsContent) {
      try {
        const res = await apiRequest<Record<string, string>>('/api/docs/artifacts');
        setDocsContent(res);
      } catch {
        setDocsContent({
          schemaSql: 'Unable to load schema.sql',
          rlsSql: 'Unable to load rls.sql',
          buildDiffs: 'Unable to load BUILD_SCRIPTS_DIFF.md',
          architecture: 'Unable to load ARCHITECTURE_AND_TESTS.md',
        });
      }
    }
  }

  function copyActiveDoc() {
    if (!docsContent) return;
    navigator.clipboard.writeText(docsContent[docsTab] || '');
    setCopiedDoc(true);
    setTimeout(() => setCopiedDoc(false), 2000);
  }

  return (
    <div className="space-y-6">
      {/* Greeting + Date + Primary Action */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-[#181311] tracking-tight">
            {greeting}, {firstName}
          </h1>
          <p className="text-sm text-[#5c534c] mt-0.5">{formattedDate}</p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={openDocsModal}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-[#3b332d] bg-white hover:bg-[#faf8f6] border border-[#dad5d0] rounded-lg transition-colors whitespace-nowrap"
          >
            <Code2 className="w-4 h-4 text-[#8a5a22]" />
            SQL, Build Diffs &amp; Architecture
          </button>

          {canPublishSite && (
            <button
              type="button"
              onClick={handlePublishSite}
              disabled={publishing}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#8a5a22] hover:bg-[#73491a] rounded-lg transition-colors whitespace-nowrap disabled:opacity-60"
            >
              <Rocket className="w-4 h-4" />
              {publishing ? 'Building & Syncing...' : 'Publish to website'}
            </button>
          )}
        </div>
      </div>

      {/* Last-publish banner */}
      <div className="bg-white rounded-xl border border-[#e2dfdc] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          {data.lastPublish?.status === 'failed' ? (
            <AlertTriangle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
          ) : (
            <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
          )}
          <div>
            <div className="flex flex-wrap items-center gap-2 text-sm font-medium text-[#181311]">
              <span>
                {data.lastPublish
                  ? `Last website publish: ${new Date(data.lastPublish.created_at).toLocaleString('en-GB', { timeZone: 'Europe/London' })}`
                  : 'No static builds recorded yet'}
              </span>
              {data.lastPublish && (
                <span className="text-xs font-mono text-[#6d625a]">
                  {data.lastPublish.branch_name}
                  {data.lastPublish.commit_sha ? ` · ${data.lastPublish.commit_sha}` : ''}
                </span>
              )}
            </div>
            <p className="text-xs text-[#5c534c] mt-0.5">
              {publishMessage?.text ||
                data.lastPublish?.notes ||
                'Changes made in this CMS remain staged until you publish to tranzesta.com via Pull Request.'}
            </p>
          </div>
        </div>

        {data.lastPublish?.pr_url && (
          <a
            href={data.lastPublish.pr_url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#8a5a22] hover:underline shrink-0 whitespace-nowrap"
          >
            View PR / Build
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        )}
      </div>

      {publishMessage?.type === 'err' && (
        <div className="bg-red-50 border border-red-200 text-red-800 rounded-xl p-3.5 text-xs">
          {publishMessage.text}
        </div>
      )}

      {/* 4 Summary Counts */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Link
          href="/contacts"
          className="text-left bg-white rounded-xl border border-[#e2dfdc] p-4 hover:border-[#c8bfb7] transition-colors"
        >
          <div className="text-xs font-medium text-[#6d625a]">New enquiries</div>
          <div className="mt-2 text-2xl font-semibold text-[#181311] tabular-nums">
            {data.counts.newEnquiries}
          </div>
          <div className="mt-1 text-xs text-[#8a5a22]">View contacts inbox</div>
        </Link>

        <Link
          href="/posts?tab=not_live"
          className="text-left bg-white rounded-xl border border-[#e2dfdc] p-4 hover:border-[#c8bfb7] transition-colors"
        >
          <div className="text-xs font-medium text-[#6d625a]">Posts to approve</div>
          <div className="mt-2 text-2xl font-semibold text-amber-800 tabular-nums">
            {data.counts.postsToApprove}
          </div>
          <div className="mt-1 text-xs text-[#5c534c]">Awaiting editor review</div>
        </Link>

        <Link
          href="/posts?tab=edited"
          className="text-left bg-white rounded-xl border border-[#e2dfdc] p-4 hover:border-[#c8bfb7] transition-colors"
        >
          <div className="text-xs font-medium text-[#6d625a]">Unpublished changes</div>
          <div className="mt-2 text-2xl font-semibold text-[#181311] tabular-nums">
            {data.counts.unpublishedChanges}
          </div>
          <div className="mt-1 text-xs text-[#5c534c]">Pending next site rebuild</div>
        </Link>

        <Link
          href="/posts"
          className="text-left bg-white rounded-xl border border-[#e2dfdc] p-4 hover:border-[#c8bfb7] transition-colors"
        >
          <div className="text-xs font-medium text-[#6d625a]">Total posts</div>
          <div className="mt-2 text-2xl font-semibold text-[#181311] tabular-nums">
            {data.counts.totalPosts}
          </div>
          <div className="mt-1 text-xs text-[#5c534c]">
            {data.counts.publishedPosts} live on tranzesta.com
          </div>
        </Link>
      </div>

      {/* Shortcuts */}
      <div className="bg-white rounded-xl border border-[#e2dfdc] p-4">
        <div className="text-xs font-semibold text-[#5c534c] mb-3">Quick shortcuts</div>
        <div className="flex flex-wrap gap-2.5">
          <Link
            href="/posts/new"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#f6f4f2] hover:bg-[#ebe6e1] text-[#181311] rounded-lg border border-[#e2dfdc] transition-colors"
          >
            <Plus className="w-3.5 h-3.5 text-[#8a5a22]" />
            Write blog post
          </Link>
          {(user.role === 'Admin' || user.role === 'Editor') && (
            <Link
              href="/contacts"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#f6f4f2] hover:bg-[#ebe6e1] text-[#181311] rounded-lg border border-[#e2dfdc] transition-colors"
            >
              <Inbox className="w-3.5 h-3.5 text-[#8a5a22]" />
              Review enquiries
            </Link>
          )}
          <Link
            href="/pictures"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#f6f4f2] hover:bg-[#ebe6e1] text-[#181311] rounded-lg border border-[#e2dfdc] transition-colors"
          >
            <ImageIcon className="w-3.5 h-3.5 text-[#8a5a22]" />
            Upload WebP picture
          </Link>
          <Link
            href="/redirects"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#f6f4f2] hover:bg-[#ebe6e1] text-[#181311] rounded-lg border border-[#e2dfdc] transition-colors"
          >
            <ArrowLeftRight className="w-3.5 h-3.5 text-[#8a5a22]" />
            Manage 301 redirects
          </Link>
        </div>
      </div>

      {/* Main 2-column Grid: Approval Queue + Latest Enquiries */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white rounded-xl border border-[#e2dfdc] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#ece8e4] flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#181311]">Approval queue</h2>
            <Link href="/posts" className="text-xs font-medium text-[#8a5a22] hover:underline">
              All posts
            </Link>
          </div>
          {data.approvalQueue.length === 0 ? (
            <div className="p-6 text-sm text-[#6d625a]">
              No automated or writer posts are waiting for approval.
            </div>
          ) : (
            <ul className="divide-y divide-[#efece8]">
              {data.approvalQueue.map((post) => (
                <li
                  key={post.id}
                  className="p-4 flex items-start justify-between gap-4 hover:bg-[#faf9f7]"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-[#181311] truncate">
                      {post.h1_title}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#6d625a]">
                      <span className="inline-flex items-center px-2 py-0.5 rounded bg-amber-50 text-amber-900 border border-amber-200 font-medium">
                        Awaiting approval
                      </span>
                      <span>·</span>
                      <span>{post.source === 'auto' ? 'Auto' : 'Manual'}</span>
                      <span>·</span>
                      <span className="tabular-nums">
                        {new Date(post.created_at).toLocaleDateString('en-GB', { timeZone: 'Europe/London' })}
                      </span>
                    </div>
                  </div>
                  <Link
                    href={`/posts/${post.id}`}
                    className="shrink-0 px-3 py-1.5 text-xs font-medium bg-[#8a5a22] hover:bg-[#73491a] text-white rounded-lg transition-colors"
                  >
                    Review
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="bg-white rounded-xl border border-[#e2dfdc] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#ece8e4] flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#181311]">Latest enquiries</h2>
            {(user.role === 'Admin' || user.role === 'Editor') && (
              <Link
                href="/contacts"
                className="text-xs font-medium text-[#8a5a22] hover:underline"
              >
                Open contacts
              </Link>
            )}
          </div>
          {data.latestEnquiries.length === 0 ? (
            <div className="p-6 text-sm text-[#6d625a]">All enquiries have been handled.</div>
          ) : (
            <ul className="divide-y divide-[#efece8]">
              {data.latestEnquiries.map((item) => (
                <li
                  key={item.id}
                  onClick={() => (user.role === 'Admin' || user.role === 'Editor') && router.push('/contacts')}
                  className="p-4 hover:bg-[#faf9f7] cursor-pointer transition-colors"
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-sm font-medium text-[#181311]">{item.name}</span>
                    <span className="text-xs text-[#6d625a] tabular-nums">
                      {item.lives_in} · {new Date(item.received_at).toLocaleDateString('en-GB', { timeZone: 'Europe/London' })}
                    </span>
                  </div>
                  <div className="text-xs font-medium text-[#8a5a22] mt-0.5">{item.topic}</div>
                  <p className="text-xs text-[#5c534c] mt-1 line-clamp-2">{item.message}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Recent Activity */}
      <section className="bg-white rounded-xl border border-[#e2dfdc] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#ece8e4]">
          <h2 className="text-sm font-semibold text-[#181311]">Recent activity</h2>
        </div>
        {data.recentActivity.length === 0 ? (
          <div className="p-5 text-xs text-[#6d625a]">No activity recorded yet.</div>
        ) : (
          <ul className="divide-y divide-[#efece8]">
            {data.recentActivity.map((log) => (
              <li key={log.id} className="px-5 py-3 flex items-center justify-between gap-4 text-xs">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Clock className="w-3.5 h-3.5 text-[#8a5a22] shrink-0" />
                  <span className="text-[#181311] truncate">{log.summary}</span>
                </div>
                <div className="shrink-0 text-[#6d625a] tabular-nums whitespace-nowrap">
                  {log.actor_role} · {new Date(log.created_at).toLocaleString('en-GB', { timeZone: 'Europe/London' })}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Architecture, SQL & Build Script Diffs Drawer Modal */}
      {docsOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-[#e2dfdc] w-full max-w-4xl max-h-[88vh] flex flex-col overflow-hidden shadow-xl">
            <div className="px-5 py-3.5 bg-[#181311] text-white flex items-center justify-between">
              <h3 className="text-sm font-semibold">
                Production Database SQL, RLS &amp; Build Script Diffs
              </h3>
              <button
                type="button"
                onClick={() => setDocsOpen(false)}
                className="p-1 rounded hover:bg-white/10"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-5 py-2.5 bg-[#f6f4f2] border-b border-[#e2dfdc] flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                {(
                  [
                    ['buildDiffs', 'Build Script Diffs'],
                    ['schemaSql', 'supabase/schema.sql'],
                    ['rlsSql', 'supabase/rls.sql'],
                    ['architecture', 'Architecture & Tests'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setDocsTab(key)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors ${
                      docsTab === key
                        ? 'bg-[#8a5a22] text-white'
                        : 'text-[#433b35] hover:bg-[#e5e0db]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={copyActiveDoc}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-[#dad5d0] rounded-lg hover:bg-[#faf8f6]"
              >
                {copiedDoc ? (
                  <Check className="w-3.5 h-3.5 text-emerald-700" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                {copiedDoc ? 'Copied' : 'Copy file'}
              </button>
            </div>

            <div className="flex-1 overflow-auto p-5 bg-[#fbfaf9]">
              <pre className="text-xs font-mono text-[#181311] whitespace-pre-wrap leading-relaxed">
                {docsContent ? docsContent[docsTab] : 'Loading documentation...'}
              </pre>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
