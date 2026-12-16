require('express-async-errors');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

process.env.JWT_SECRET = 'test-secret-with-more-than-32-bytes';

const state = {
  links: [],
  posts: [],
  likes: [],
  comments: [],
  nextId: 1,
};

const db = {
  transaction: async (fn) => fn(db),
  prepare: (sql) => ({
    get: async (...args) => {
      if (sql.includes('FROM users WHERE id = ?')) {
        const uid = Number(args[0]);
        return uid === 1
          ? { id: 1, full_name: 'Owner', role: 'owner', session_version: 0 }
          : { id: 2, full_name: 'Rohan Sharma', role: 'customer', session_version: 0 };
      }
      if (sql.includes('COALESCE(MAX(display_order), 0)')) {
        return { max_order: state.links.length + state.posts.length };
      }
      if (sql.includes('SELECT * FROM social_media_links WHERE id = ?')) {
        return state.links.find((l) => l.id === Number(args[0])) || null;
      }
      if (sql.includes("SELECT id FROM social_posts WHERE id = ? AND status = 'published'")) {
        const p = state.posts.find((x) => x.id === Number(args[0]) && x.status === 'published');
        return p ? { id: p.id } : null;
      }
      if (sql.includes("SELECT id, comments_enabled FROM social_posts WHERE id = ? AND status = 'published'")) {
        const p = state.posts.find((x) => x.id === Number(args[0]) && x.status === 'published');
        return p ? { id: p.id, comments_enabled: p.comments_enabled } : null;
      }
      if (sql.includes('SELECT * FROM social_posts WHERE id = ?')) {
        return state.posts.find((p) => p.id === Number(args[0])) || null;
      }
      if (sql.includes('SELECT id FROM social_post_likes WHERE post_id = ? AND user_id = ?')) {
        return state.likes.find((l) => l.post_id === Number(args[0]) && l.user_id === Number(args[1])) || null;
      }
      if (sql.includes('SELECT id FROM social_post_likes WHERE post_id = ? AND guest_identifier = ?')) {
        return state.likes.find((l) => l.post_id === Number(args[0]) && l.guest_identifier === args[1]) || null;
      }
      if (sql.includes('SELECT COUNT(*) AS count FROM social_post_likes WHERE post_id = ?')) {
        return { count: state.likes.filter((l) => l.post_id === Number(args[0])).length };
      }
      if (sql.includes('SELECT COUNT(*) AS count FROM social_post_comments WHERE post_id = ?')) {
        return { count: state.comments.filter((c) => c.post_id === Number(args[0]) && c.status === 'approved').length };
      }
      if (sql.includes('SELECT id, post_id, guest_name, comment_text, created_at FROM social_post_comments WHERE id = ?')) {
        return state.comments.find((c) => c.id === Number(args[0])) || null;
      }
      if (sql.includes("SELECT COUNT(*) AS c FROM social_posts WHERE status = 'published'")) {
        return { c: state.posts.filter((p) => p.status === 'published').length };
      }
      if (sql.includes('SELECT COUNT(*) AS c FROM social_post_likes')) {
        return { c: state.likes.length };
      }
      if (sql.includes("SELECT COUNT(*) AS c FROM social_post_comments WHERE status = 'approved'")) {
        return { c: state.comments.filter((c) => c.status === 'approved').length };
      }
      if (sql.includes("platform = 'instagram'")) {
        return { c: state.posts.filter((p) => p.platform === 'instagram' && p.status === 'published').length };
      }
      if (sql.includes("platform = 'youtube'")) {
        return { c: state.posts.filter((p) => p.platform === 'youtube' && p.status === 'published').length };
      }
      if (sql.includes("platform = 'facebook'")) {
        return { c: state.posts.filter((p) => p.platform === 'facebook' && p.status === 'published').length };
      }
      if (sql.includes('AS like_count')) {
        return state.posts[0] ? { id: state.posts[0].id, caption: state.posts[0].caption, platform: state.posts[0].platform, like_count: state.likes.length } : null;
      }
      if (sql.includes('AS comment_count')) {
        return state.posts[0] ? { id: state.posts[0].id, caption: state.posts[0].caption, platform: state.posts[0].platform, comment_count: state.comments.length } : null;
      }
      return null;
    },
    all: async (...args) => {
      if (sql.includes('FROM social_media_links WHERE is_active = 1')) {
        return state.links.filter((l) => l.is_active === 1);
      }
      if (sql.includes('FROM social_media_links ORDER BY')) {
        return state.links;
      }
      if (sql.includes("FROM social_posts WHERE status = 'published'")) {
        return state.posts.filter((p) => p.status === 'published');
      }
      if (sql.includes('FROM social_posts ORDER BY')) {
        return state.posts;
      }
      if (sql.includes('FROM social_post_comments WHERE post_id = ?')) {
        return state.comments.filter((c) => c.post_id === Number(args[0]) && c.status === 'approved');
      }
      return [];
    },
    run: async (...args) => {
      if (sql.includes('INSERT INTO social_media_links')) {
        const id = state.nextId++;
        state.links.push({ id, platform: args[0], label: args[1], profile_url: args[2], is_active: args[3], display_order: args[4] });
        return { lastInsertRowid: id };
      }
      if (sql.includes('UPDATE social_media_links')) {
        const l = state.links.find((x) => x.id === Number(args[5]));
        if (l) Object.assign(l, { platform: args[0], label: args[1], profile_url: args[2], is_active: args[3], display_order: args[4] });
        return { changes: 1 };
      }
      if (sql.includes('DELETE FROM social_media_links WHERE id = ?')) {
        state.links = state.links.filter((l) => l.id !== Number(args[0]));
        return { changes: 1 };
      }
      if (sql.includes('INSERT INTO social_posts')) {
        const id = state.nextId++;
        state.posts.push({
          id, platform: args[0], post_url: args[1], embed_type: args[2], caption: args[3], description: args[4],
          thumbnail_url: args[5], thumbnail_public_id: args[6], status: args[7], is_featured: args[8],
          comments_enabled: args[9], display_order: args[10], published_at: args[11],
        });
        return { lastInsertRowid: id };
      }
      if (sql.includes('UPDATE social_posts SET') && args.length >= 13) {
        const p = state.posts.find((x) => x.id === Number(args[12]));
        if (p) Object.assign(p, { platform: args[0], post_url: args[1], embed_type: args[2], caption: args[3], status: args[7], comments_enabled: args[9] });
        return { changes: 1 };
      }
      if (sql.includes('DELETE FROM social_posts WHERE id = ?')) {
        state.posts = state.posts.filter((p) => p.id !== Number(args[0]));
        return { changes: 1 };
      }
      if (sql.includes('INSERT INTO social_post_likes (post_id, user_id, guest_identifier) VALUES (?, ?, NULL)')) {
        const id = state.nextId++;
        state.likes.push({ id, post_id: Number(args[0]), user_id: Number(args[1]), guest_identifier: null });
        return { lastInsertRowid: id };
      }
      if (sql.includes('INSERT INTO social_post_likes (post_id, user_id, guest_identifier) VALUES (?, NULL, ?)')) {
        const id = state.nextId++;
        state.likes.push({ id, post_id: Number(args[0]), user_id: null, guest_identifier: args[1] });
        return { lastInsertRowid: id };
      }
      if (sql.includes('DELETE FROM social_post_likes WHERE id = ?')) {
        state.likes = state.likes.filter((l) => l.id !== Number(args[0]));
        return { changes: 1 };
      }
      if (sql.includes('INSERT INTO social_post_comments')) {
        const id = state.nextId++;
        state.comments.push({ id, post_id: Number(args[0]), user_id: args[1], guest_name: args[2], comment_text: args[3], status: 'approved', created_at: '2026-12-16' });
        return { lastInsertRowid: id };
      }
      if (sql.includes('DELETE FROM social_post_comments WHERE id = ?')) {
        state.comments = state.comments.filter((c) => c.id !== Number(args[0]));
        return { changes: 1 };
      }
      return { changes: 1 };
    },
  }),
};

require.cache[require.resolve('../src/db/database')] = { exports: { db } };
require.cache[require.resolve('../src/services/cloudinaryService')] = { exports: { deleteMedia: async () => true } };

const { generateToken } = require('../src/middleware/auth');
const app = express();
app.use(express.json());
app.use('/social', require('../src/routes/socialRoutes'));

async function withServer(fn) {
  const server = await new Promise((resolve) => {
    const inst = app.listen(0, '127.0.0.1', () => resolve(inst));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    await fn(base);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('social media footer links CRUD and public active filtering', async () => {
  const adminToken = generateToken({ id: 1, session_version: 0 });
  await withServer(async (base) => {
    const add = await fetch(`${base}/social/admin/links`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ platform: 'instagram', profile_url: 'https://instagram.com/anmolstudio', is_active: 1 }),
    });
    assert.equal(add.status, 201);
    const { id } = await add.json();

    let pub = await (await fetch(`${base}/social/links`)).json();
    assert.equal(pub.links.length, 1);
    assert.equal(pub.links[0].profile_url, 'https://instagram.com/anmolstudio');

    await fetch(`${base}/social/admin/links/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ profile_url: 'https://instagram.com/anmol_updated', is_active: 0 }),
    });
    pub = await (await fetch(`${base}/social/links`)).json();
    assert.equal(pub.links.length, 0);

    await fetch(`${base}/social/admin/links/${id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
  });
});

test('social footprints posts, guest/client likes, comments, moderation, and analytics', async () => {
  const adminToken = generateToken({ id: 1, session_version: 0 });
  const userToken = generateToken({ id: 2, session_version: 0 });
  await withServer(async (base) => {
    // Invalid URL rejected
    const badUrl = await fetch(`${base}/social/admin/posts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ platform: 'youtube', post_url: 'javascript:alert(1)', caption: 'Test' }),
    });
    assert.equal(badUrl.status, 400);

    // Publish YouTube video & Draft Instagram reel
    const ytRes = await fetch(`${base}/social/admin/posts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ platform: 'youtube', post_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', caption: 'Royal Film', status: 'published' }),
    });
    assert.equal(ytRes.status, 201);
    const ytId = (await ytRes.json()).id;

    await fetch(`${base}/social/admin/posts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ platform: 'instagram', post_url: 'https://www.instagram.com/reel/ABC123xyz/', caption: 'Draft Reel', status: 'draft' }),
    });

    // Public feed sees only published post
    const pubFeed = await (await fetch(`${base}/social/posts`)).json();
    assert.equal(pubFeed.posts.length, 1);
    assert.match(pubFeed.posts[0].embed_url, /youtube-nocookie\.com\/embed\/dQw4w9WgXcQ/);

    // Guest like + toggle unlike
    const gLike1 = await (await fetch(`${base}/social/posts/${ytId}/like`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Guest-Id': 'guest-123' },
      body: JSON.stringify({}),
    })).json();
    assert.equal(gLike1.liked, true);
    assert.equal(gLike1.like_count, 1);

    // Logged-in customer like
    const uLike = await (await fetch(`${base}/social/posts/${ytId}/like`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userToken}` },
      body: JSON.stringify({}),
    })).json();
    assert.equal(uLike.liked, true);
    assert.equal(uLike.like_count, 2);

    // Guest comment (HTML stripped)
    const gComment = await fetch(`${base}/social/posts/${ytId}/comments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ guest_name: 'Priya', comment_text: '<b>Amazing</b> work!' }),
    });
    assert.equal(gComment.status, 201);
    const cData = await gComment.json();
    assert.equal(cData.comment.comment_text, 'Amazing work!');

    // Analytics check
    const analytics = await (await fetch(`${base}/social/admin/analytics`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    })).json();
    assert.equal(analytics.analytics.total_published, 1);
    assert.equal(analytics.analytics.total_likes, 2);
    assert.equal(analytics.analytics.total_comments, 1);

    // Admin deletes comment
    const delComment = await fetch(`${base}/social/admin/comments/${cData.comment.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(delComment.status, 200);
  });
});
