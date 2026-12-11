import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { languages } from '../content/ui.mjs';
import { articles } from '../content/editorial.mjs';
import { blogArticles } from '../content/blog.mjs';
const readPage = path => readFile(new URL(`../public${path}index.html`, import.meta.url), 'utf8');

test('all six supplied articles have five complete, linked, illustrated publication versions', async () => {
  assert.equal(blogArticles.length, 6);
  for (const article of blogArticles) assert.ok(!article.photoSource.includes('/15年/'), 'Archived photos must not be used');
  const sitemap = await readFile(new URL('../public/sitemap.xml', import.meta.url), 'utf8');
  for (const language of languages) {
    const index = await readPage(`${language.path}knowledge/`);
    const alias = await readPage(`${language.path}blog/`);
    assert.ok(alias.includes('noindex,follow'));
    const knowledge = await readPage(`${language.path}knowledge/`);
    for (const previous of articles) {
      const originalPath = `${language.path}knowledge/${previous.slug}/`;
      assert.ok(index.includes(`href="${originalPath}"`), `Missing original article: ${originalPath}`);
      const original = await readPage(originalPath);
      assert.ok(original.includes(previous.translations[language.code].title));
    }
    assert.equal((index.match(/class="article-card"/g) || []).length, 9);
    assert.ok(index.includes('data-discussion="knowledge"'));
    assert.ok(!index.includes(`href="${language.path}blog/`));
    assert.ok(!sitemap.includes(`https://changbaishanginseng.com${language.path}blog/`));
    const home = await readPage(language.path);
    assert.match(home, new RegExp(`href="${language.path}knowledge/"`));
    for (const article of blogArticles) {
      const path = `${language.path}knowledge/${article.slug}/`;
      const html = await readPage(path);
      assert.ok(index.includes(`href="${path}"`));
      assert.ok(knowledge.includes(`href="${path}"`));
      assert.ok(sitemap.includes(`<loc>https://changbaishanginseng.com${path}</loc>`));
      assert.ok(html.includes(`data-discussion="${article.slug}"`));
      assert.ok(html.includes(`<html lang="${language.code}">`));
      assert.ok(html.includes(`rel="canonical" href="https://changbaishanginseng.com${path}"`));
      assert.equal((html.match(/<h1>/g) || []).length, 1);
      assert.ok((html.match(/<blockquote>/g) || []).length >= 1);
      assert.equal((html.match(/<blockquote>/g) || []).length, (html.match(/<\/blockquote>/g) || []).length);
      assert.ok(html.indexOf('<blockquote>') < html.indexOf('<figure class="blog-figure">'));
      assert.doesNotMatch(html, /内部备注|Primary keyword|URL slug|BV1[a-zA-Z0-9]+|\[object Object\]|undefined/);
      for (const other of languages) assert.ok(html.includes(`hreflang="${other.code}" href="https://changbaishanginseng.com${other.path}knowledge/${article.slug}/"`));
      for (const match of html.matchAll(/href="(\/(?:[^"#?]*))(?:#[^"]*)?"/g)) {
        const target = match[1];
        if (target.startsWith('/account')) continue;
        if (target.endsWith('/')) await stat(new URL(`../public${target}index.html`, import.meta.url));
      }
      assert.ok((await stat(new URL(`../public${article.image}`, import.meta.url))).size > 10000);
      const structured = JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)[1]);
      assert.ok(structured.some(item => item['@type'] === 'Article' && item.datePublished === '2026-12-11' && item.inLanguage === language.code));
      if (language.code === 'en') {
        assert.ok((html.match(/<table>/g) || []).length >= 1);
        const faq = structured.find(item => item['@type'] === 'FAQPage');
        assert.ok(faq?.mainEntity.length >= 4);
        for (const question of faq.mainEntity) assert.ok(html.includes(question.name.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll("'", '&#39;')));
      }
    }
  }
});
