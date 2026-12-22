'use client';

import { useState, type FormEvent, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Home,
  Inbox,
  FileText,
  ArrowLeftRight,
  Image as ImageIcon,
  Users,
  Search,
  ExternalLink,
  LogOut,
  Menu,
  X,
} from 'lucide-react';
import { createSupabaseBrowserClient, isBrowserSupabaseConfigured } from '@/lib/supabase/client';
import type { UserRecord } from '@/types/cms';

interface AdminLayoutProps {
  user: UserRecord;
  counts: {
    newEnquiries: number;
    postsToApprove: number;
  };
  children: ReactNode;
}

export function AdminLayout({ user, counts, children }: AdminLayoutProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [globalSearch, setGlobalSearch] = useState('');

  const isPostsActive = pathname.startsWith('/posts');

  const navLinkClass = (active: boolean) =>
    `w-full flex items-center justify-between px-3 py-2 rounded-lg text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8a5a22] ${
      active
        ? 'bg-white text-[#181311] shadow-xs border border-[#dad5d0]'
        : 'text-[#433b35] hover:bg-[#e1dedb] hover:text-[#181311]'
    }`;

  async function handleSignOut() {
    if (isBrowserSupabaseConfigured()) {
      const supabase = createSupabaseBrowserClient();
      await supabase.auth.signOut();
    }
    router.push('/login');
    router.refresh();
  }

  function handleSearchSubmit(e: FormEvent) {
    e.preventDefault();
    const q = globalSearch.trim();
    router.push(q ? `/posts?q=${encodeURIComponent(q)}` : '/posts');
  }

  const avatarSrc = user.avatar_url || '/images/avatar_admin_user_1797928140008.jpg';

  const sidebarContent = (
    <nav aria-label="Primary CMS Navigation" className="p-4 space-y-6">
      <div className="space-y-1">
        <Link
          href="/"
          onClick={() => setMobileMenuOpen(false)}
          className={navLinkClass(pathname === '/')}
        >
          <span className="flex items-center gap-2.5 whitespace-nowrap">
            <Home className="w-4 h-4 text-[#8a5a22]" />
            Home
          </span>
        </Link>

        {(user.role === 'Admin' || user.role === 'Editor') && (
          <Link
            href="/contacts"
            onClick={() => setMobileMenuOpen(false)}
            className={navLinkClass(pathname.startsWith('/contacts'))}
          >
            <span className="flex items-center gap-2.5 whitespace-nowrap">
              <Inbox className="w-4 h-4 text-[#8a5a22]" />
              Contacts
            </span>
            {counts.newEnquiries > 0 && (
              <span className="text-xs font-mono tabular-nums px-1.5 py-0.5 rounded bg-[#8a5a22] text-white">
                {counts.newEnquiries}
              </span>
            )}
          </Link>
        )}
      </div>

      <div>
        <div className="px-3 mb-1.5 text-xs font-semibold text-[#6e645c]">Content</div>
        <div className="space-y-1">
          <Link
            href="/posts"
            onClick={() => setMobileMenuOpen(false)}
            className={navLinkClass(isPostsActive)}
          >
            <span className="flex items-center gap-2.5 whitespace-nowrap">
              <FileText className="w-4 h-4 text-[#8a5a22]" />
              Blog posts
            </span>
            {counts.postsToApprove > 0 && (
              <span className="text-xs font-mono tabular-nums px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300">
                {counts.postsToApprove}
              </span>
            )}
          </Link>

          <Link
            href="/pictures"
            onClick={() => setMobileMenuOpen(false)}
            className={navLinkClass(pathname.startsWith('/pictures'))}
          >
            <span className="flex items-center gap-2.5 whitespace-nowrap">
              <ImageIcon className="w-4 h-4 text-[#8a5a22]" />
              Pictures
            </span>
          </Link>
        </div>
      </div>

      <div>
        <div className="px-3 mb-1.5 text-xs font-semibold text-[#6e645c]">Settings</div>
        <div className="space-y-1">
          <Link
            href="/redirects"
            onClick={() => setMobileMenuOpen(false)}
            className={navLinkClass(pathname.startsWith('/redirects'))}
          >
            <span className="flex items-center gap-2.5 whitespace-nowrap">
              <ArrowLeftRight className="w-4 h-4 text-[#8a5a22]" />
              Redirects
            </span>
          </Link>

          {user.role === 'Admin' && (
            <Link
              href="/users"
              onClick={() => setMobileMenuOpen(false)}
              className={navLinkClass(pathname.startsWith('/users'))}
            >
              <span className="flex items-center gap-2.5 whitespace-nowrap">
                <Users className="w-4 h-4 text-[#8a5a22]" />
                Users
              </span>
            </Link>
          )}
        </div>
      </div>
    </nav>
  );

  return (
    <div className="min-h-screen bg-[#f1f1f1] text-[#181311] flex flex-col">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:top-2 focus:left-2 focus:bg-[#8a5a22] focus:text-white focus:px-3 focus:py-1.5 focus:rounded"
      >
        Skip to main content
      </a>

      {/* Near-black top bar (#181311) */}
      <header className="h-14 bg-[#181311] text-white px-4 lg:px-6 flex items-center justify-between gap-4 sticky top-0 z-30 border-b border-white/10">
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            className="lg:hidden p-1.5 rounded text-white/80 hover:text-white hover:bg-white/10"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
          <Link
            href="/"
            className="font-display font-semibold text-base tracking-tight text-white whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8a5a22] rounded"
          >
            Tranzesta CMS
          </Link>
        </div>

        {/* Post search */}
        <form onSubmit={handleSearchSubmit} className="flex-1 max-w-md hidden sm:block">
          <div className="relative">
            <Search className="w-4 h-4 text-[#9e948c] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={globalSearch}
              onChange={(e) => setGlobalSearch(e.target.value)}
              placeholder="Search blog posts by title, slug, or keyword..."
              aria-label="Search blog posts"
              className="w-full pl-9 pr-3 py-1.5 bg-white/10 hover:bg-white/15 focus:bg-white focus:text-[#181311] text-sm text-white placeholder-[#a89f97] rounded-lg border border-white/10 focus:outline-none focus:ring-2 focus:ring-[#8a5a22] transition-colors"
            />
          </div>
        </form>

        {/* View site, Sign out, User avatar */}
        <div className="flex items-center gap-4 shrink-0">
          <a
            href="https://tranzesta.com"
            target="_blank"
            rel="noopener noreferrer"
            className="hidden md:inline-flex items-center gap-1.5 text-xs font-medium text-[#d9d2cc] hover:text-white transition-colors whitespace-nowrap"
          >
            View site
            <ExternalLink className="w-3.5 h-3.5" />
          </a>

          <div className="flex items-center gap-2.5 pl-3 border-l border-white/15">
            <img
              src={avatarSrc}
              alt={user.name}
              referrerPolicy="no-referrer"
              className="w-8 h-8 rounded-full object-cover border border-white/20"
            />
            <div className="hidden sm:block text-left leading-tight">
              <div className="text-xs font-medium text-white whitespace-nowrap">{user.name}</div>
              <div className="text-[11px] text-[#b4aaa2] whitespace-nowrap">{user.role}</div>
            </div>
          </div>

          <button
            type="button"
            onClick={handleSignOut}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-[#e5dfd9] hover:text-white hover:bg-white/10 transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8a5a22]"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Sign out</span>
          </button>
        </div>
      </header>

      <div className="flex-1 flex relative">
        {/* Desktop Sidebar (#ebebeb) */}
        <aside className="hidden lg:block w-60 shrink-0 bg-[#ebebeb] border-r border-[#dad5d0]">
          <div className="sticky top-14">{sidebarContent}</div>
        </aside>

        {/* Mobile Sidebar Drawer */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-40 lg:hidden flex">
            <div className="w-64 bg-[#ebebeb] border-r border-[#dad5d0] h-full overflow-y-auto pt-2">
              {sidebarContent}
            </div>
            <button
              type="button"
              aria-label="Close overlay"
              className="flex-1 bg-black/40"
              onClick={() => setMobileMenuOpen(false)}
            />
          </div>
        )}

        {/* Main Content Viewport (#f1f1f1) */}
        <main id="main-content" className="flex-1 min-w-0 p-5 lg:p-8 max-w-[1280px]">
          {children}
        </main>
      </div>
    </div>
  );
}
