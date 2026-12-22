import fs from 'node:fs';
import path from 'node:path';
import { NextResponse } from 'next/server';
import { requireStaffApi } from '@/lib/supabase/server';

function readRepoFile(relPath: string): string {
  const full = path.join(/*turbopackIgnore: true*/ process.cwd(), relPath);
  if (!fs.existsSync(full)) return `${relPath} not found.`;
  return fs.readFileSync(full, 'utf8');
}

export async function GET() {
  const auth = await requireStaffApi();
  if (!auth.ok) return auth.response;

  return NextResponse.json({
    schemaSql: readRepoFile('supabase/schema.sql'),
    rlsSql: readRepoFile('supabase/rls.sql'),
    buildDiffs: readRepoFile('docs/BUILD_SCRIPTS_DIFF.md'),
    architecture: readRepoFile('docs/ARCHITECTURE_AND_TESTS.md'),
  });
}
