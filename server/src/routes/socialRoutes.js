const { Router } = require("express");
const crypto = require("crypto");
const { db } = require("../db/database");
const { authenticateToken, requireRole } = require("../middleware/auth");
const { deleteMedia } = require("../services/cloudinaryService");
const { emitPublicEvent } = require("../services/notificationService");

const router = Router();
const NO_CACHE = "no-store, no-cache, must-revalidate, proxy-revalidate";

// Simple per-IP rate limiter for comments & reports
const commentRateStore = new Map();
const COMMENT_WINDOW_MS = 10 * 60 * 1000;
const COMMENT_MAX_REQUESTS = 10;

function checkRateLimit(ip) {
  const now = Date.now();
  const key = ip || "unknown";
  const entries = (commentRateStore.get(key) || []).filter((ts) => now - ts < COMMENT_WINDOW_MS);
  if (entries.length >= COMMENT_MAX_REQUESTS) {
    commentRateStore.set(key, entries);
    return false;
  }
  entries.push(now);
  commentRateStore.set(key, entries);
  return true;
}

function sanitizeText(value, maxLen = 800) {
  if (typeof value !== "string") return "";
  return value.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim().slice(0, maxLen);
}

function validHttpUrl(url) {
  if (!url || typeof url !== "string") return false;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function hashGuestIdentifier(raw) {
  return crypto.createHash("sha256").update(String(raw || "anon")).digest("hex").slice(0, 32);
}

function optionalAuth(req, res, next) {
  if (req.headers.authorization) {
    return authenticateToken(req, res, (err) => {
      if (err) req.user = null;
      next();
    });
  }
  return next();
}

function parseEmbedInfo(platform, rawUrl) {
  if (!validHttpUrl(rawUrl)) return { error: "Enter a valid http:// or https:// URL." };
  const parsed = new URL(rawUrl.trim());
  const host = parsed.hostname.toLowerCase();

  if (platform === "youtube") {
    const allowed = ["youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be", "www.youtu.be"];
    if (!allowed.includes(host)) {
      return { error: "Enter a valid YouTube URL (youtube.com or youtu.be)." };
    }
    let videoId = null;
    if (host.includes("youtu.be")) {
      videoId = parsed.pathname.split("/").filter(Boolean)[0] || null;
    } else if (parsed.pathname.startsWith("/shorts/")) {
      videoId = parsed.pathname.split("/")[2] || null;
    } else if (parsed.pathname.startsWith("/embed/")) {
      videoId = parsed.pathname.split("/")[2] || null;
    } else {
      videoId = parsed.searchParams.get("v");
    }
    if (!videoId || !/^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) {
      return { error: "Could not extract a valid YouTube video ID from this URL." };
    }
    const isShort = parsed.pathname.startsWith("/shorts/");
    return {
      embed_type: isShort ? "short" : "video",
      embed_url: `https://www.youtube-nocookie.com/embed/${videoId}`,
      auto_thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    };
  }

  if (platform === "instagram") {
    const allowed = ["instagram.com", "www.instagram.com"];
    if (!allowed.includes(host)) {
      return { error: "Enter a valid public Instagram post or Reel URL (instagram.com)." };
    }
    const parts = parsed.pathname.split("/").filter(Boolean);
    const kind = parts[0];
    const code = parts[1];
    if (!["p", "reel", "reels", "tv"].includes(kind) || !code || !/^[a-zA-Z0-9_-]{4,40}$/.test(code)) {
      return { error: "Enter a valid Instagram post (/p/...) or Reel (/reel/...) URL." };
    }
    const normalizedKind = kind === "reels" ? "reel" : kind;
    return {
      embed_type: normalizedKind === "reel" ? "reel" : "post",
      embed_url: `https://www.instagram.com/${normalizedKind}/${code}/embed`,
      auto_thumbnail: null,
    };
  }

  if (platform === "facebook") {
    const allowed = ["facebook.com", "www.facebook.com", "m.facebook.com", "fb.watch"];
    if (!allowed.includes(host)) {
      return { error: "Enter a valid public Facebook video or post URL." };
    }
    const isVideo = parsed.pathname.includes("/videos/") || parsed.pathname.includes("/reel/") || host === "fb.watch";
    const encoded = encodeURIComponent(rawUrl.trim());
    return {
      embed_type: isVideo ? "video" : "post",
      embed_url: isVideo
        ? `https://www.facebook.com/plugins/video.php?href=${encoded}&show_text=false`
        : `https://www.facebook.com/plugins/post.php?href=${encoded}&show_text=true`,
      auto_thumbnail: null,
    };
  }

  return { error: "Platform must be instagram, youtube, or facebook." };
}

function enrichPost(row) {
  let embedInfo = { embed_url: null, auto_thumbnail: null };
  const parsed = parseEmbedInfo(row.platform, row.post_url);
  if (!parsed.error) embedInfo = parsed;
  return {
    ...row,
    embed_url: embedInfo.embed_url,
    thumbnail_url: row.thumbnail_url || embedInfo.auto_thumbnail || null,
  };
}

// ---------------- PUBLIC ENDPOINTS ----------------

// GET /api/social/links - Active footer social media links
router.get("/links", async (_req, res) => {
  res.set("Cache-Control", NO_CACHE);
  const allRows = await db.prepare(
    "SELECT id, platform, label, profile_url, is_active, display_order FROM social_media_links ORDER BY display_order ASC, id ASC"
  ).all();
  const links = allRows
    .filter((r) => Number(r.is_active) === 1)
    .map(({ id, platform, label, profile_url, display_order }) => ({
      id,
      platform,
      label,
      profile_url,
      display_order,
    }));
  const activePlatforms = new Set(links.map((l) => String(l.platform || "").toLowerCase()));
  const hiddenPlatforms = Array.from(
    new Set(
      allRows
        .filter((r) => Number(r.is_active) !== 1)
        .map((r) => String(r.platform || "").toLowerCase())
        .filter((p) => p && !activePlatforms.has(p))
    )
  );
  return res.json({ links, hiddenPlatforms });
});

// GET /api/social/posts - Published Social Footprints feed with like & comment counts
router.get("/posts", optionalAuth, async (req, res) => {
  res.set("Cache-Control", NO_CACHE);
  const { platform } = req.query;
  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 24));
  const page = Math.max(1, Number(req.query.page) || 1);
  const offset = (page - 1) * limit;

  let where = "WHERE status = 'published'";
  const params = [];
  if (platform && ["instagram", "youtube", "facebook"].includes(String(platform).toLowerCase())) {
    where += " AND platform = ?";
    params.push(String(platform).toLowerCase());
  }

  const posts = await db.prepare(
    `SELECT id, platform, post_url, embed_type, caption, description, thumbnail_url, status, is_featured, comments_enabled, display_order, published_at, created_at
     FROM social_posts ${where}
     ORDER BY is_featured DESC, display_order ASC, id DESC
     LIMIT ? OFFSET ?`
  ).all(...params, limit, offset);

  if (!posts.length) return res.json({ posts: [], page, limit });

  const guestKey = req.get("X-Guest-Id") ? hashGuestIdentifier(req.get("X-Guest-Id")) : null;
  const userId = req.user?.id || null;

  const enriched = [];
  for (const post of posts) {
    const likeRow = await db.prepare("SELECT COUNT(*) AS count FROM social_post_likes WHERE post_id = ?").get(post.id);
    const commentCountRow = await db.prepare("SELECT COUNT(*) AS count FROM social_post_comments WHERE post_id = ? AND status = 'approved'").get(post.id);
    const recentComments = await db.prepare(
      "SELECT id, post_id, guest_name, comment_text, created_at FROM social_post_comments WHERE post_id = ? AND status = 'approved' ORDER BY id DESC LIMIT 3"
    ).all(post.id);

    let likedByMe = false;
    if (userId) {
      const found = await db.prepare("SELECT id FROM social_post_likes WHERE post_id = ? AND user_id = ?").get(post.id, userId);
      likedByMe = Boolean(found);
    } else if (guestKey) {
      const found = await db.prepare("SELECT id FROM social_post_likes WHERE post_id = ? AND guest_identifier = ?").get(post.id, guestKey);
      likedByMe = Boolean(found);
    }

    enriched.push({
      ...enrichPost(post),
      like_count: Number(likeRow?.count || 0),
      comment_count: Number(commentCountRow?.count || 0),
      liked_by_me: likedByMe,
      comments: recentComments,
    });
  }

  return res.json({ posts: enriched, page, limit });
});

// GET /api/social/posts/:id - Single published post details
router.get("/posts/:id", optionalAuth, async (req, res) => {
  res.set("Cache-Control", NO_CACHE);
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: "Invalid post ID." });
  const post = await db.prepare(
    "SELECT id, platform, post_url, embed_type, caption, description, thumbnail_url, status, is_featured, comments_enabled, display_order, published_at, created_at FROM social_posts WHERE id = ? AND status = 'published'"
  ).get(id);
  if (!post) return res.status(404).json({ error: "Post not found." });

  const likeRow = await db.prepare("SELECT COUNT(*) AS count FROM social_post_likes WHERE post_id = ?").get(id);
  const comments = await db.prepare(
    "SELECT id, post_id, guest_name, comment_text, created_at FROM social_post_comments WHERE post_id = ? AND status = 'approved' ORDER BY id DESC LIMIT 20"
  ).all(id);

  return res.json({
    post: {
      ...enrichPost(post),
      like_count: Number(likeRow?.count || 0),
      comment_count: comments.length,
      comments,
    },
  });
});

// POST /api/social/posts/:id/like - Toggle like for logged-in user or guest
router.post("/posts/:id/like", optionalAuth, async (req, res) => {
  const postId = Number(req.params.id);
  if (!Number.isInteger(postId) || postId < 1) return res.status(400).json({ error: "Invalid post ID." });
  const post = await db.prepare("SELECT id FROM social_posts WHERE id = ? AND status = 'published'").get(postId);
  if (!post) return res.status(404).json({ error: "Post not found." });

  const userId = req.user?.id || null;
  const rawGuest = req.get("X-Guest-Id") || req.body?.guest_id || req.ip || "anon";
  const guestIdentifier = userId ? null : hashGuestIdentifier(rawGuest);

  let liked = false;
  if (userId) {
    const existing = await db.prepare("SELECT id FROM social_post_likes WHERE post_id = ? AND user_id = ?").get(postId, userId);
    if (existing) {
      await db.prepare("DELETE FROM social_post_likes WHERE id = ?").run(existing.id);
      liked = false;
    } else {
      await db.prepare("INSERT INTO social_post_likes (post_id, user_id, guest_identifier) VALUES (?, ?, NULL)").run(postId, userId);
      liked = true;
    }
  } else {
    const existing = await db.prepare("SELECT id FROM social_post_likes WHERE post_id = ? AND guest_identifier = ?").get(postId, guestIdentifier);
    if (existing) {
      await db.prepare("DELETE FROM social_post_likes WHERE id = ?").run(existing.id);
      liked = false;
    } else {
      await db.prepare("INSERT INTO social_post_likes (post_id, user_id, guest_identifier) VALUES (?, NULL, ?)").run(postId, guestIdentifier);
      liked = true;
    }
  }

  const countRow = await db.prepare("SELECT COUNT(*) AS count FROM social_post_likes WHERE post_id = ?").get(postId);
  const like_count = Number(countRow?.count || 0);
  emitPublicEvent("social:updated", { type: "like", postId, like_count, ts: Date.now() });
  return res.json({ liked, like_count });
});

// GET /api/social/posts/:id/comments - Paginated approved comments
router.get("/posts/:id/comments", async (req, res) => {
  res.set("Cache-Control", NO_CACHE);
  const postId = Number(req.params.id);
  if (!Number.isInteger(postId) || postId < 1) return res.status(400).json({ error: "Invalid post ID." });
  const post = await db.prepare("SELECT id FROM social_posts WHERE id = ? AND status = 'published'").get(postId);
  if (!post) return res.status(404).json({ error: "Post not found." });

  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 10));
  const offset = Math.max(0, Number(req.query.offset) || 0);
  const comments = await db.prepare(
    "SELECT id, post_id, guest_name, comment_text, created_at FROM social_post_comments WHERE post_id = ? AND status = 'approved' ORDER BY id DESC LIMIT ? OFFSET ?"
  ).all(postId, limit, offset);
  const totalRow = await db.prepare(
    "SELECT COUNT(*) AS count FROM social_post_comments WHERE post_id = ? AND status = 'approved'"
  ).get(postId);

  return res.json({ comments, total: Number(totalRow?.count || 0) });
});

// POST /api/social/posts/:id/comments - Submit comment (guest or logged-in user)
router.post("/posts/:id/comments", optionalAuth, async (req, res) => {
  if (!checkRateLimit(req.ip)) {
    return res.status(429).json({ error: "Too many comments. Please wait a few minutes and try again." });
  }
  const postId = Number(req.params.id);
  if (!Number.isInteger(postId) || postId < 1) return res.status(400).json({ error: "Invalid post ID." });

  const post = await db.prepare("SELECT id, comments_enabled FROM social_posts WHERE id = ? AND status = 'published'").get(postId);
  if (!post) return res.status(404).json({ error: "Post not found." });
  if (post.comments_enabled === 0) {
    return res.status(403).json({ error: "Comments are disabled for this post." });
  }

  const { guest_name, comment_text, website } = req.body || {};
  if (website && String(website).trim() !== "") {
    return res.status(400).json({ error: "Invalid submission." });
  }

  const resolvedName = req.user?.full_name && req.user.full_name !== "Customer"
    ? sanitizeText(req.user.full_name, 60)
    : sanitizeText(guest_name, 60);
  const cleanComment = sanitizeText(comment_text, 800);

  if (resolvedName.length < 2) {
    return res.status(400).json({ error: "Please enter your name (at least 2 characters)." });
  }
  if (cleanComment.length < 2) {
    return res.status(400).json({ error: "Please enter a comment." });
  }

  const result = await db.prepare(`
    INSERT INTO social_post_comments (post_id, user_id, guest_name, comment_text, status)
    VALUES (?, ?, ?, ?, 'approved')
  `).run(postId, req.user?.id || null, resolvedName, cleanComment);

  const inserted = await db.prepare(
    "SELECT id, post_id, guest_name, comment_text, created_at FROM social_post_comments WHERE id = ?"
  ).get(Number(result.lastInsertRowid));
  const countRow = await db.prepare(
    "SELECT COUNT(*) AS count FROM social_post_comments WHERE post_id = ? AND status = 'approved'"
  ).get(postId);

  emitPublicEvent("social:updated", { type: "comment", postId, ts: Date.now() });
  return res.status(201).json({
    comment: inserted,
    comment_count: Number(countRow?.count || 0),
    message: "Comment posted!",
  });
});

// POST /api/social/comments/:commentId/report - Flag inappropriate comment
router.post("/comments/:commentId/report", async (req, res) => {
  if (!checkRateLimit(req.ip)) {
    return res.status(429).json({ error: "Too many requests. Please wait a moment." });
  }
  const commentId = Number(req.params.commentId);
  if (!Number.isInteger(commentId) || commentId < 1) return res.status(400).json({ error: "Invalid comment ID." });
  const existing = await db.prepare("SELECT id, status FROM social_post_comments WHERE id = ?").get(commentId);
  if (!existing) return res.status(404).json({ error: "Comment not found." });
  if (existing.status === "approved") {
    await db.prepare("UPDATE social_post_comments SET status = 'reported', updated_at = to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS') WHERE id = ?").run(commentId);
    emitPublicEvent("social:updated", { type: "comment_reported", commentId, ts: Date.now() });
  }
  return res.json({ message: "Comment reported for studio review." });
});

// ---------------- ADMIN ENDPOINTS ----------------

// Social Media Profile Links
router.get("/admin/links", authenticateToken, requireRole(["owner", "manager"]), async (_req, res) => {
  res.set("Cache-Control", NO_CACHE);
  const links = await db.prepare("SELECT * FROM social_media_links ORDER BY display_order ASC, id ASC").all();
  return res.json({ links });
});

router.post("/admin/links", authenticateToken, requireRole(["owner", "manager"]), async (req, res) => {
  const { platform, label, profile_url, is_active = 1, display_order } = req.body || {};
  const cleanPlatform = typeof platform === "string" ? platform.trim().toLowerCase() : "";
  if (!/^[a-z0-9_-]{2,24}$/.test(cleanPlatform)) {
    return res.status(400).json({ error: "Select a valid social media platform." });
  }
  if (!validHttpUrl(profile_url)) {
    return res.status(400).json({ error: "Profile URL must start with http:// or https://." });
  }
  let orderVal = Number(display_order);
  if (!Number.isInteger(orderVal)) {
    const maxRow = await db.prepare("SELECT COALESCE(MAX(display_order), 0) AS max_order FROM social_media_links").get();
    orderVal = Number(maxRow?.max_order || 0) + 1;
  }
  const result = await db.prepare(`
    INSERT INTO social_media_links (platform, label, profile_url, is_active, display_order)
    VALUES (?, ?, ?, ?, ?)
  `).run(
    cleanPlatform,
    label ? sanitizeText(label, 80) : null,
    profile_url.trim(),
    is_active === 0 || is_active === false ? 0 : 1,
    orderVal
  );
  emitPublicEvent("social:updated", { type: "links", ts: Date.now() });
  return res.status(201).json({ id: Number(result.lastInsertRowid), message: "Social profile link added." });
});

router.patch("/admin/links/reorder", authenticateToken, requireRole(["owner", "manager"]), async (req, res) => {
  const { ids } = req.body || {};
  if (!Array.isArray(ids) || !ids.length || !ids.every((id) => Number.isInteger(Number(id)) && Number(id) > 0)) {
    return res.status(400).json({ error: "Valid ordered link IDs are required." });
  }
  await db.transaction(async (tx) => {
    for (let i = 0; i < ids.length; i++) {
      await tx.prepare("UPDATE social_media_links SET display_order = ? WHERE id = ?").run(i + 1, Number(ids[i]));
    }
  });
  emitPublicEvent("social:updated", { type: "links", ts: Date.now() });
  return res.json({ message: "Social links reordered." });
});

router.patch("/admin/links/:id", authenticateToken, requireRole(["owner", "manager"]), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: "Invalid link ID." });
  const existing = await db.prepare("SELECT * FROM social_media_links WHERE id = ?").get(id);
  if (!existing) return res.status(404).json({ error: "Social profile not found." });

  const { platform, label, profile_url, is_active, display_order } = req.body || {};
  const nextPlatform = platform !== undefined ? String(platform).trim().toLowerCase() : existing.platform;
  if (!/^[a-z0-9_-]{2,24}$/.test(nextPlatform)) {
    return res.status(400).json({ error: "Invalid social media platform." });
  }
  const nextUrl = profile_url !== undefined ? String(profile_url).trim() : existing.profile_url;
  if (!validHttpUrl(nextUrl)) {
    return res.status(400).json({ error: "Profile URL must start with http:// or https://." });
  }

  await db.prepare(`
    UPDATE social_media_links
    SET platform = ?, label = ?, profile_url = ?, is_active = ?, display_order = ?,
        updated_at = to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS')
    WHERE id = ?
  `).run(
    nextPlatform,
    label !== undefined ? (label ? sanitizeText(label, 80) : null) : existing.label,
    nextUrl,
    is_active !== undefined ? (is_active === 0 || is_active === false ? 0 : 1) : existing.is_active,
    display_order !== undefined && Number.isInteger(Number(display_order)) ? Number(display_order) : existing.display_order,
    id
  );
  emitPublicEvent("social:updated", { type: "links", ts: Date.now() });
  return res.json({ message: "Social profile updated." });
});

router.delete("/admin/links/:id", authenticateToken, requireRole(["owner", "manager"]), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: "Invalid link ID." });
  await db.prepare("DELETE FROM social_media_links WHERE id = ?").run(id);
  emitPublicEvent("social:updated", { type: "links", ts: Date.now() });
  return res.json({ message: "Social profile deleted." });
});

// Social Footprints Posts & Analytics
router.get("/admin/analytics", authenticateToken, requireRole(["owner", "manager"]), async (_req, res) => {
  res.set("Cache-Control", NO_CACHE);
  const totalPublished = Number((await db.prepare("SELECT COUNT(*) AS c FROM social_posts WHERE status = 'published'").get())?.c || 0);
  const totalLikes = Number((await db.prepare("SELECT COUNT(*) AS c FROM social_post_likes").get())?.c || 0);
  const totalComments = Number((await db.prepare("SELECT COUNT(*) AS c FROM social_post_comments WHERE status = 'approved'").get())?.c || 0);
  const instagramCount = Number((await db.prepare("SELECT COUNT(*) AS c FROM social_posts WHERE platform = 'instagram' AND status = 'published'").get())?.c || 0);
  const youtubeCount = Number((await db.prepare("SELECT COUNT(*) AS c FROM social_posts WHERE platform = 'youtube' AND status = 'published'").get())?.c || 0);
  const facebookCount = Number((await db.prepare("SELECT COUNT(*) AS c FROM social_posts WHERE platform = 'facebook' AND status = 'published'").get())?.c || 0);

  const mostLiked = await db.prepare(`
    SELECT sp.id, sp.caption, sp.platform, COUNT(spl.id) AS like_count
    FROM social_posts sp
    LEFT JOIN social_post_likes spl ON spl.post_id = sp.id
    GROUP BY sp.id, sp.caption, sp.platform
    ORDER BY like_count DESC, sp.id DESC
    LIMIT 1
  `).get();

  const mostCommented = await db.prepare(`
    SELECT sp.id, sp.caption, sp.platform, COUNT(spc.id) AS comment_count
    FROM social_posts sp
    LEFT JOIN social_post_comments spc ON spc.post_id = sp.id AND spc.status = 'approved'
    GROUP BY sp.id, sp.caption, sp.platform
    ORDER BY comment_count DESC, sp.id DESC
    LIMIT 1
  `).get();

  return res.json({
    analytics: {
      total_published: totalPublished,
      total_likes: totalLikes,
      total_comments: totalComments,
      instagram_count: instagramCount,
      youtube_count: youtubeCount,
      facebook_count: facebookCount,
      most_liked_post: mostLiked && Number(mostLiked.like_count) > 0 ? mostLiked : null,
      most_commented_post: mostCommented && Number(mostCommented.comment_count) > 0 ? mostCommented : null,
    },
  });
});

router.get("/admin/posts", authenticateToken, requireRole(["owner", "manager"]), async (_req, res) => {
  res.set("Cache-Control", NO_CACHE);
  const posts = await db.prepare("SELECT * FROM social_posts ORDER BY display_order ASC, id DESC").all();
  const enriched = [];
  for (const p of posts) {
    const likeRow = await db.prepare("SELECT COUNT(*) AS c FROM social_post_likes WHERE post_id = ?").get(p.id);
    const commentRow = await db.prepare("SELECT COUNT(*) AS c FROM social_post_comments WHERE post_id = ?").get(p.id);
    enriched.push({
      ...enrichPost(p),
      like_count: Number(likeRow?.c || 0),
      comment_count: Number(commentRow?.c || 0),
    });
  }
  return res.json({ posts: enriched });
});

router.post("/admin/posts", authenticateToken, requireRole(["owner", "manager"]), async (req, res) => {
  const { platform, post_url, caption, description, thumbnail_url, thumbnail_public_id, status = "published", is_featured = 0, comments_enabled = 1, published_at, display_order } = req.body || {};
  const cleanPlatform = typeof platform === "string" ? platform.trim().toLowerCase() : "";
  if (!["instagram", "youtube", "facebook"].includes(cleanPlatform)) {
    return res.status(400).json({ error: "Platform must be instagram, youtube, or facebook." });
  }
  const embedCheck = parseEmbedInfo(cleanPlatform, post_url);
  if (embedCheck.error) return res.status(400).json({ error: embedCheck.error });

  const cleanCaption = sanitizeText(caption, 400);
  if (cleanCaption.length < 2) {
    return res.status(400).json({ error: "Please enter a caption." });
  }
  if (!["draft", "published", "unpublished"].includes(status)) {
    return res.status(400).json({ error: "Invalid status." });
  }
  if (thumbnail_url && !validHttpUrl(thumbnail_url)) {
    return res.status(400).json({ error: "Thumbnail URL must be a valid http(s) URL." });
  }

  let orderVal = Number(display_order);
  if (!Number.isInteger(orderVal)) {
    const maxRow = await db.prepare("SELECT COALESCE(MAX(display_order), 0) AS max_order FROM social_posts").get();
    orderVal = Number(maxRow?.max_order || 0) + 1;
  }

  const pubDate = published_at ? String(published_at).trim().slice(0, 20) : new Date().toISOString().slice(0, 10);
  const result = await db.prepare(`
    INSERT INTO social_posts (
      platform, post_url, embed_type, caption, description, thumbnail_url, thumbnail_public_id,
      status, is_featured, comments_enabled, display_order, published_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    cleanPlatform,
    post_url.trim(),
    embedCheck.embed_type,
    cleanCaption,
    description ? sanitizeText(description, 1000) : "",
    thumbnail_url ? thumbnail_url.trim() : null,
    thumbnail_public_id || null,
    status,
    is_featured ? 1 : 0,
    comments_enabled === 0 || comments_enabled === false ? 0 : 1,
    orderVal,
    pubDate
  );

  emitPublicEvent("social:updated", { type: "posts", ts: Date.now() });
  return res.status(201).json({ id: Number(result.lastInsertRowid), message: "Social post saved!" });
});

router.patch("/admin/posts/reorder", authenticateToken, requireRole(["owner", "manager"]), async (req, res) => {
  const { ids } = req.body || {};
  if (!Array.isArray(ids) || !ids.length || !ids.every((id) => Number.isInteger(Number(id)) && Number(id) > 0)) {
    return res.status(400).json({ error: "Valid ordered post IDs are required." });
  }
  await db.transaction(async (tx) => {
    for (let i = 0; i < ids.length; i++) {
      await tx.prepare("UPDATE social_posts SET display_order = ? WHERE id = ?").run(i + 1, Number(ids[i]));
    }
  });
  emitPublicEvent("social:updated", { type: "posts", ts: Date.now() });
  return res.json({ message: "Posts reordered." });
});

router.patch("/admin/posts/:id", authenticateToken, requireRole(["owner", "manager"]), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: "Invalid post ID." });
  const existing = await db.prepare("SELECT * FROM social_posts WHERE id = ?").get(id);
  if (!existing) return res.status(404).json({ error: "Social post not found." });

  const { platform, post_url, caption, description, thumbnail_url, thumbnail_public_id, status, is_featured, comments_enabled, published_at, display_order } = req.body || {};
  const nextPlatform = platform !== undefined ? String(platform).trim().toLowerCase() : existing.platform;
  const nextUrl = post_url !== undefined ? String(post_url).trim() : existing.post_url;
  const embedCheck = parseEmbedInfo(nextPlatform, nextUrl);
  if (embedCheck.error) return res.status(400).json({ error: embedCheck.error });

  if (status !== undefined && !["draft", "published", "unpublished"].includes(status)) {
    return res.status(400).json({ error: "Invalid post status." });
  }
  if (thumbnail_url && !validHttpUrl(thumbnail_url)) {
    return res.status(400).json({ error: "Invalid thumbnail URL." });
  }
  if (thumbnail_public_id && existing.thumbnail_public_id && thumbnail_public_id !== existing.thumbnail_public_id) {
    await deleteMedia(existing.thumbnail_public_id, "image").catch(() => {});
  }

  await db.prepare(`
    UPDATE social_posts
    SET platform = ?, post_url = ?, embed_type = ?, caption = ?, description = ?,
        thumbnail_url = ?, thumbnail_public_id = ?, status = ?, is_featured = ?,
        comments_enabled = ?, display_order = ?, published_at = ?,
        updated_at = to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS')
    WHERE id = ?
  `).run(
    nextPlatform,
    nextUrl,
    embedCheck.embed_type,
    caption !== undefined ? sanitizeText(caption, 400) || existing.caption : existing.caption,
    description !== undefined ? sanitizeText(description || "", 1000) : existing.description,
    thumbnail_url !== undefined ? (thumbnail_url || null) : existing.thumbnail_url,
    thumbnail_public_id !== undefined ? (thumbnail_public_id || null) : existing.thumbnail_public_id,
    status !== undefined ? status : existing.status,
    is_featured !== undefined ? (is_featured ? 1 : 0) : existing.is_featured,
    comments_enabled !== undefined ? (comments_enabled ? 1 : 0) : existing.comments_enabled,
    display_order !== undefined && Number.isInteger(Number(display_order)) ? Number(display_order) : existing.display_order,
    published_at !== undefined ? (published_at ? String(published_at).slice(0, 20) : existing.published_at) : existing.published_at,
    id
  );

  emitPublicEvent("social:updated", { type: "posts", ts: Date.now() });
  return res.json({ message: "Social post updated." });
});

router.delete("/admin/posts/:id", authenticateToken, requireRole(["owner", "manager"]), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: "Invalid post ID." });
  const existing = await db.prepare("SELECT * FROM social_posts WHERE id = ?").get(id);
  if (!existing) return res.status(404).json({ error: "Social post not found." });

  if (existing.thumbnail_public_id) {
    await deleteMedia(existing.thumbnail_public_id, "image").catch(() => {});
  }
  await db.prepare("DELETE FROM social_posts WHERE id = ?").run(id);
  emitPublicEvent("social:updated", { type: "posts", ts: Date.now() });
  return res.json({ message: "Social post deleted." });
});

// Admin Comment Moderation
router.get("/admin/comments", authenticateToken, requireRole(["owner", "manager"]), async (req, res) => {
  res.set("Cache-Control", NO_CACHE);
  const { status } = req.query;
  let sql = `
    SELECT spc.*, sp.caption AS post_caption, sp.platform AS post_platform
    FROM social_post_comments spc
    JOIN social_posts sp ON sp.id = spc.post_id
  `;
  const params = [];
  if (status && ["approved", "reported", "hidden"].includes(status)) {
    sql += " WHERE spc.status = ?";
    params.push(status);
  }
  sql += " ORDER BY spc.id DESC LIMIT 100";
  const comments = await db.prepare(sql).all(...params);
  return res.json({ comments });
});

router.patch("/admin/comments/:commentId", authenticateToken, requireRole(["owner", "manager"]), async (req, res) => {
  const commentId = Number(req.params.commentId);
  if (!Number.isInteger(commentId) || commentId < 1) return res.status(400).json({ error: "Invalid comment ID." });
  const { status } = req.body || {};
  if (!["approved", "hidden"].includes(status)) {
    return res.status(400).json({ error: "Status must be approved or hidden." });
  }
  await db.prepare(
    "UPDATE social_post_comments SET status = ?, updated_at = to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS') WHERE id = ?"
  ).run(status, commentId);
  emitPublicEvent("social:updated", { type: "comments", ts: Date.now() });
  return res.json({ message: "Comment updated." });
});

router.delete("/admin/comments/:commentId", authenticateToken, requireRole(["owner", "manager"]), async (req, res) => {
  const commentId = Number(req.params.commentId);
  if (!Number.isInteger(commentId) || commentId < 1) return res.status(400).json({ error: "Invalid comment ID." });
  await db.prepare("DELETE FROM social_post_comments WHERE id = ?").run(commentId);
  emitPublicEvent("social:updated", { type: "comments", ts: Date.now() });
  return res.json({ message: "Comment deleted." });
});

module.exports = router;
