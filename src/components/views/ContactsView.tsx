'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Download, Search, X, Trash2, Send, CheckCircle2, AlertCircle } from 'lucide-react';
import { apiRequest } from '@/lib/api';
import type { ContactEnquiry, UserRecord } from '@/types/cms';

export function ContactsView({
  user,
  initialContacts,
}: {
  user: UserRecord;
  initialContacts: ContactEnquiry[];
}) {
  const router = useRouter();
  const [contacts, setContacts] = useState<ContactEnquiry[]>(initialContacts);
  const [tab, setTab] = useState<'new' | 'handled' | 'all'>('new');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<ContactEnquiry | null>(null);
  const [notesDraft, setNotesDraft] = useState('');
  const [saving, setSaving] = useState(false);

  // Public contact form tester modal
  const [testModalOpen, setTestModalOpen] = useState(false);
  const [testForm, setTestForm] = useState({
    name: '',
    email: '',
    topic: 'US-UK Cross-Border Tax Planning',
    lives_in: 'UK' as 'US' | 'UK' | 'UAE' | 'Other',
    message: '',
  });
  const [testFeedback, setTestFeedback] = useState<{ ok: boolean; msg: string } | null>(null);
  const [formOpenedAt, setFormOpenedAt] = useState(Date.now());

  useEffect(() => {
    setContacts(initialContacts);
  }, [initialContacts]);

  async function loadContacts() {
    const res = await apiRequest<{ contacts: ContactEnquiry[] }>('/api/contacts');
    setContacts(res.contacts);
    router.refresh();
  }

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return contacts.filter((c) => {
      if (tab !== 'all' && c.status !== tab) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q) ||
        c.topic.toLowerCase().includes(q) ||
        c.message.toLowerCase().includes(q)
      );
    });
  }, [contacts, tab, query]);

  async function updateContact(
    id: string,
    patch: { status?: 'new' | 'handled'; internal_notes?: string }
  ) {
    setSaving(true);
    try {
      const res = await apiRequest<{ contact: ContactEnquiry }>(`/api/contacts/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      setContacts((prev) => prev.map((c) => (c.id === id ? res.contact : c)));
      setSelected(res.contact);
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  async function deleteContact(id: string) {
    setSaving(true);
    try {
      await apiRequest(`/api/contacts/${id}`, { method: 'DELETE' });
      setContacts((prev) => prev.filter((c) => c.id !== id));
      setSelected(null);
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  async function submitTestEnquiry(e: FormEvent) {
    e.preventDefault();
    setTestFeedback(null);
    try {
      const res = await fetch('/api/public/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...testForm,
          source_page: '/contact',
          website_url: '',
          elapsed_ms: Date.now() - formOpenedAt,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setTestFeedback({ ok: false, msg: json.error || 'Submission rejected.' });
        return;
      }
      setTestFeedback({ ok: true, msg: `Enquiry stored (${json.id}).` });
      setTestForm({
        name: '',
        email: '',
        topic: 'US-UK Cross-Border Tax Planning',
        lives_in: 'UK',
        message: '',
      });
      await loadContacts();
    } catch (err) {
      setTestFeedback({ ok: false, msg: err instanceof Error ? err.message : 'Network error.' });
    }
  }

  const newCount = contacts.filter((c) => c.status === 'new').length;
  const handledCount = contacts.filter((c) => c.status === 'handled').length;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-[#181311]">Contacts</h1>
          <p className="text-xs text-[#5c534c] mt-0.5">
            Website enquiries are automatically deleted 12 months after arrival. CSV exports neutralize spreadsheet formulas.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              setFormOpenedAt(Date.now());
              setTestFeedback(null);
              setTestModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white border border-[#dad5d0] hover:bg-[#faf8f6] text-[#181311] rounded-lg transition-colors whitespace-nowrap"
          >
            <Send className="w-3.5 h-3.5 text-[#8a5a22]" />
            Test public form
          </button>

          <a
            href={`/api/contacts/export.csv?status=${tab}`}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#8a5a22] hover:bg-[#73491a] text-white rounded-lg transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </a>
        </div>
      </div>

      {/* Tabs + Search */}
      <div className="bg-white rounded-xl border border-[#e2dfdc] p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-[#f1f1f1] rounded-lg w-fit">
          {(
            [
              ['new', `New (${newCount})`],
              ['handled', `Handled (${handledCount})`],
              ['all', `All (${contacts.length})`],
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

        <div className="relative w-full sm:w-80">
          <Search className="w-4 h-4 text-[#7c726a] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by name, email, topic, or message..."
            className="w-full pl-9 pr-3 py-1.5 text-sm border border-[#d6d0ca] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#8a5a22]/30 focus:border-[#8a5a22]"
          />
        </div>
      </div>

      {/* Table */}
      <div className="bg-white rounded-xl border border-[#e2dfdc] overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-8 text-sm text-[#6d625a]">No enquiries match the selected filter.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#faf8f6] border-b border-[#e5e0db] text-xs font-semibold text-[#5c534c]">
                  <th className="py-3 px-4">From</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Topic</th>
                  <th className="py-3 px-4">Lives in</th>
                  <th className="py-3 px-4 text-right">Received</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#efece8] text-sm">
                {filtered.map((c) => (
                  <tr
                    key={c.id}
                    onClick={() => {
                      setSelected(c);
                      setNotesDraft(c.internal_notes);
                    }}
                    className="hover:bg-[#faf8f6] cursor-pointer transition-colors"
                  >
                    <td className="py-3 px-4">
                      <div className="font-medium text-[#181311]">{c.name}</div>
                      <div className="text-xs text-[#6d625a]">{c.email}</div>
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 text-xs font-medium rounded ${
                          c.status === 'new'
                            ? 'bg-amber-50 text-amber-900 border border-amber-200'
                            : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                        }`}
                      >
                        {c.status === 'new' ? 'New' : 'Handled'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-[#3b332d]">{c.topic}</td>
                    <td className="py-3 px-4 text-xs font-medium text-[#5c534c]">{c.lives_in}</td>
                    <td className="py-3 px-4 text-right text-xs text-[#6d625a] tabular-nums whitespace-nowrap">
                      {new Date(c.received_at).toLocaleString('en-GB', { timeZone: 'Europe/London' })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Contact Detail Modal */}
      {selected && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-[#e2dfdc] w-full max-w-xl overflow-hidden shadow-xl">
            <div className="px-5 py-3.5 bg-[#181311] text-white flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold">{selected.name}</h2>
                <div className="text-xs text-[#c7bdb6]">
                  {selected.email} · Lives in {selected.lives_in}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="p-1 rounded hover:bg-white/10"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#5c534c]">
                <span>
                  Topic: <strong className="text-[#181311]">{selected.topic}</strong>
                </span>
                <span className="tabular-nums">
                  Source: {selected.source_page} ·{' '}
                  {new Date(selected.received_at).toLocaleString('en-GB', { timeZone: 'Europe/London' })}
                </span>
              </div>

              <div className="bg-[#f8f7f5] border border-[#e5e0db] rounded-lg p-3.5 text-sm text-[#181311] leading-relaxed">
                {selected.message}
              </div>

              <div>
                <label className="block text-xs font-medium text-[#3b332d] mb-1">
                  Internal team notes
                </label>
                <textarea
                  rows={3}
                  value={notesDraft}
                  onChange={(e) => setNotesDraft(e.target.value)}
                  placeholder="Add consultation notes or partner assignment..."
                  className="w-full px-3 py-2 text-sm border border-[#d6d0ca] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#8a5a22]/30 focus:border-[#8a5a22]"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#ece8e4]">
                <div className="flex items-center gap-2">
                  {user.role === 'Admin' && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => deleteContact(selected.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 border border-red-200 rounded-lg"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Delete
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() =>
                      updateContact(selected.id, {
                        internal_notes: notesDraft,
                        status: selected.status === 'new' ? 'handled' : 'new',
                      })
                    }
                    className="px-3.5 py-2 text-xs font-medium bg-[#8a5a22] hover:bg-[#73491a] text-white rounded-lg"
                  >
                    {selected.status === 'new' ? 'Save & Mark Handled' : 'Reopen as New'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Test Public Contact Form Modal */}
      {testModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-[#e2dfdc] w-full max-w-md overflow-hidden shadow-xl">
            <div className="px-5 py-3.5 bg-[#181311] text-white flex items-center justify-between">
              <h2 className="text-sm font-semibold">Simulate Public Website Contact Form</h2>
              <button
                type="button"
                onClick={() => setTestModalOpen(false)}
                className="p-1 rounded hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={submitTestEnquiry} className="p-5 space-y-3">
              <div>
                <label className="block text-xs font-medium text-[#3b332d] mb-1">Your name</label>
                <input
                  required
                  value={testForm.name}
                  onChange={(e) => setTestForm({ ...testForm, name: e.target.value })}
                  className="w-full px-3 py-1.5 text-sm border border-[#d6d0ca] rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#3b332d] mb-1">Email</label>
                <input
                  type="email"
                  required
                  value={testForm.email}
                  onChange={(e) => setTestForm({ ...testForm, email: e.target.value })}
                  className="w-full px-3 py-1.5 text-sm border border-[#d6d0ca] rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#3b332d] mb-1">Lives in</label>
                  <select
                    value={testForm.lives_in}
                    onChange={(e) =>
                      setTestForm({
                        ...testForm,
                        lives_in: e.target.value as 'US' | 'UK' | 'UAE' | 'Other',
                      })
                    }
                    className="w-full px-3 py-1.5 text-sm border border-[#d6d0ca] rounded-lg"
                  >
                    <option value="UK">UK</option>
                    <option value="US">US</option>
                    <option value="UAE">UAE</option>
                    <option value="Other">Other</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#3b332d] mb-1">Topic</label>
                  <input
                    required
                    value={testForm.topic}
                    onChange={(e) => setTestForm({ ...testForm, topic: e.target.value })}
                    className="w-full px-3 py-1.5 text-sm border border-[#d6d0ca] rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#3b332d] mb-1">
                  Message (min 10 chars)
                </label>
                <textarea
                  required
                  minLength={10}
                  rows={3}
                  value={testForm.message}
                  onChange={(e) => setTestForm({ ...testForm, message: e.target.value })}
                  className="w-full px-3 py-1.5 text-sm border border-[#d6d0ca] rounded-lg"
                />
              </div>

              {testFeedback && (
                <div
                  className={`flex items-center gap-2 text-xs p-2.5 rounded-lg ${
                    testFeedback.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-700'
                  }`}
                >
                  {testFeedback.ok ? (
                    <CheckCircle2 className="w-4 h-4" />
                  ) : (
                    <AlertCircle className="w-4 h-4" />
                  )}
                  <span>{testFeedback.msg}</span>
                </div>
              )}

              <button
                type="submit"
                className="w-full py-2 bg-[#8a5a22] hover:bg-[#73491a] text-white text-xs font-medium rounded-lg"
              >
                Submit to /api/public/contact
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
