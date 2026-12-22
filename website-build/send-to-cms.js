// Sends one automated post to the CMS as "Awaiting approval".
// Usage: node --env-file=.env.cms build/send-to-cms.js <slug>
// Needs Node 20.6+. Reads content/posts-new/<slug>/{post-body.html,meta.json}
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const { CMS_URL, AUTOMATION_API_KEY } = process.env;
const slug = process.argv[2];

function stop(message) {
  console.error(message);
  process.exit(1);
}

// Removes the invisible BOM that Windows editors add
const read = file => fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "").trim();

async function main() {
  if (!slug || !/^[a-z0-9-]+$/.test(slug)) stop("Give a valid slug.");
  if (!CMS_URL || !AUTOMATION_API_KEY) stop("CMS_URL or AUTOMATION_API_KEY is missing.");
  // The API key must never travel over plain HTTP (localhost is allowed for testing)
  if (!/^(https:\/\/|http:\/\/localhost)/.test(CMS_URL)) stop("CMS_URL must use https.");

  const dir = path.join(ROOT, "content/posts-new", slug);
  const meta = JSON.parse(read(path.join(dir, "meta.json")));
  const ext = [".png", ".jpg"].find(e => fs.existsSync(path.join(ROOT, "assets/blog", slug + e)));

  const post = {
    external_id: slug,
    slug,
    h1_title: meta.title,
    seo_title: meta.title,
    meta_description: meta.metadesc || meta.excerpt || "",
    excerpt: meta.excerpt || meta.metadesc || "",
    content_html: read(path.join(dir, "post-body.html")),
    categories: [meta.cat || "US Expat Tax"],
    featured_image_url: ext ? `/assets/blog/${slug}${ext}` : "",
    featured_image_alt: meta.imgalt || "",
    featured_image_caption: meta.imgcaption || "",
  };

  const form = new FormData();
  const hash = require("crypto").createHash("sha256");
  if (ext) {
    const image = fs.readFileSync(path.join(ROOT, "assets/blog", slug + ext));
    hash.update(image);
    post.featured_image_url = "";
    const type = ext === ".png" ? "image/png" : "image/jpeg";
    form.append("image", new Blob([image], { type }), slug + ext);
  }
  form.append("post", JSON.stringify(post));
  // Same content = same key (no duplicate); changed content = update
  const key = `${slug}-${hash.update(JSON.stringify(post)).digest("hex").slice(0, 16)}`;

  const res = await fetch(new URL("/api/automation/posts", CMS_URL), {
    method: "POST",
    redirect: "error",
    headers: { Authorization: `Bearer ${AUTOMATION_API_KEY}`, "Idempotency-Key": key },
    body: form,
    signal: AbortSignal.timeout(30000),
  });

  const out = await res.json().catch(() => ({}));
  if (!res.ok) stop(`Failed (${res.status}): ${out.error || "Unknown error"}`);
  console.log(out.deduplicated ? "Already in CMS:" : "Sent for approval:", slug);
}

main().catch(error => stop(error.message));
